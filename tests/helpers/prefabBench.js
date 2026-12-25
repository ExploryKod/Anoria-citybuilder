import { RandomEventsSimulationService } from '../../src/contexts/gameplay/application/services/RandomEventsSimulationService.js';
import db from '../../src/core/persistence/dexie/db.js';
import { loadPrefab } from '../../src/shared/prefabs/prefabCatalog.js';
import { importPrefab } from '../../src/core/persistence/prefab/importPrefab.js';
import { ensureHamletCatalog, listHamlets } from '../../src/core/persistence/hamlet/hamletSession.js';
import { writeGameClock } from '../../src/core/persistence/game-clock/gameClock.js';
import { writeGameDifficulty } from '../../src/core/persistence/game-city/gameDifficulty.js';
import { GUIDED_DIFFICULTY } from '../../src/shared/gameplay/difficulty.js';
import { initGameCalendar } from '../../src/config/events.js';
import { useLoseModeForTests } from '../../src/config/loseMode.js';
import { getSharedEventBus } from '../../src/composition/sharedEventBus.js';
import { bootGameContexts } from '../../src/composition/bootGameContexts.js';
import { processGameTurnBudget } from '../../src/composition/runGameTurnEconomy.js';
import { bindSessionRuntime, useGameTurnForTests } from '../../src/composition/sessionRuntime.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The reference bench (docs/perf.language.plan.md, P1): the starter prefab, loaded the way the game's boot does it (GameSessionBootstrap), played day by day by the REAL
 * simulation with no screen. What it writes in the journal is the reference the Rust core has to reproduce.
 *
 * A day is what `runGameTick` does without the scene, the HUD and the notifications: the clock moves, the ECS simulation runs, then the turn's budget (which closes the month).
 * @param {string} prefabId
 * @returns {Promise<{ prefab: object, playDay: (turn: number) => Promise<void> }>}
 */
export async function startPrefabBench(prefabId, { replay = null, disasters = false } = {}) {
  // The random disasters are off in the reference (docs/perf.language.plan.md): they are a scenario of their own.
  // The system itself is stood down: the game's switch (`setEventsEnabled`) lives in localStorage, which Jest's node environment has not (the switch throws there).
  const simulateDisasters = RandomEventsSimulationService.prototype.simulate;
  if (!disasters) RandomEventsSimulationService.prototype.simulate = async () => {};
  // The tape: every draw of the game's randomness, in order. Contexts keep the `Math.random` they are built with, so it is replaced before they boot.
  // With `replay`, the draws are read from a tape recorded before (and a game that draws more, or fewer, than the tape says is a defect, named).
  const tape = [];
  const drawn = Math.random;
  Math.random = () => {
    if (replay && tape.length >= replay.length) throw new Error(`[bench] the game drew ${tape.length + 1} times, the tape holds ${replay.length}`);
    const value = replay ? replay[tape.length] : drawn();
    tape.push(value);
    return value;
  };
  // The game catches the errors of a building or a system, logs them and goes on: a reference played through one is not a reference. They are kept, and the bench says so.
  const errors = [];
  const logged = console.error;
  console.error = (...args) => {
    errors.push(args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' '));
    logged(...args);
  };
  const prefab = await loadPrefab(prefabId);
  await db.open();
  await importPrefab(prefab);
  await initGameCalendar();
  useLoseModeForTests(true);
  await ensureHamletCatalog({ requestedId: prefab.hamletId });
  const { runtime, accounting, employment, housing } = bootGameContexts();
  await employment.loadStaffingPlan(prefab.hamletId);
  // The starter city is a guided game, as at boot.
  await writeGameDifficulty(GUIDED_DIFFICULTY);
  await accounting.ensureCustomsDuties();
  await accounting.ensureFederalMonetaryPolicy();
  for (const hamlet of await listHamlets()) await accounting.ensureHamletFiscalRates(hamlet.id);
  // The city grid the game keeps in memory: what stands on each tile (its type, its instance). A demolition (a collapse, a disaster) finds the building by it. It is rebuilt from the
  // rows each day, since a house changes type as it evolves.
  const city = { size: prefab.citySize, tiles: [], update() {} };
  bindSessionRuntime({ city });
  // The buildings that left the city since the last look, and when: whoever stops the bench on a building that is "not in the game" needs to know what removed it.
  const standing = new Map();
  const gone = [];
  const refreshGrid = async (turn) => {
    city.tiles = Array.from({ length: city.size }, () => Array.from({ length: city.size }, () => ({})));
    const rows = await db.houses.toArray();
    const now = new Map(rows.map((row) => [row.instanceId, `${row.type} (${row.x ?? row.anchorX}, ${row.y ?? row.anchorY})`]));
    for (const [id, what] of standing) if (!now.has(id)) gone.push({ afterTurn: turn - 1, instanceId: id, what });
    standing.clear();
    for (const [id, what] of now) standing.set(id, what);
    for (const row of rows) {
      const x = row.x ?? row.anchorX;
      const y = row.y ?? row.anchorY;
      if (city.tiles[x]?.[y]) city.tiles[x][y] = { buildingId: row.type, instanceId: row.instanceId };
    }
  };
  await refreshGrid(prefab.turn);

  const firstNewLine = await db.journal.count();
  useGameTurnForTests(prefab.turn);

  return {
    prefab,
    /** The buildings that left the city (`afterTurn`: the turn that removed them), seen at the start of each day, with the game's announcements that name them (why they left). */
    gone: () => gone.map((g) => ({
      ...g,
      announced: getSharedEventBus().getHistory().filter((event) => event.instanceId === g.instanceId || event.houseId === g.instanceId).map((event) => event.type),
    })),
    /** What the game logged as an error since the start (it catches and goes on). */
    errors: () => [...errors],
    /** The draws of the randomness so far, in order (docs/perf.language.plan.md §7: the Rust core replays them). */
    tape: () => [...tape],
    /** Gives back the real `Math.random` and `console.error`. */
    stop() {
      RandomEventsSimulationService.prototype.simulate = simulateDisasters;
      Math.random = drawn;
      console.error = logged;
    },
    /**
     * The lines the days wrote, in the order they were written, reduced to what the parity compares: the date, the kind, the keys and the legs in centimes (not the id, nor the
     * wording).
     * @returns {Promise<object[]>}
     */
    async journalWritten() {
      const lines = (await db.journal.toArray()).sort((a, b) => a.id - b.id).slice(firstNewLine);
      // A link made of a random identifier alone (a deposit's two lines) is not reproducible: it is named by the order the links appear in, which keeps what it says (which lines go together).
      const links = new Map();
      const linkOf = (transactionId) => {
        if (typeof transactionId !== 'string' || !UUID.test(transactionId)) return transactionId;
        if (!links.has(transactionId)) links.set(transactionId, `link#${links.size + 1}`);
        return links.get(transactionId);
      };
      return lines.map(({ turn, year, month, type, journal, hamletId, accountBuildingId, accountKind, businessKey, buildingInstanceId, counterpartyBuildingId, transactionId, amount, legs, closing }) => ({
        turn, year, month, type, journal, hamletId, accountBuildingId, accountKind, businessKey, buildingInstanceId, counterpartyBuildingId, transactionId: linkOf(transactionId), amount, legs, closing,
      }));
    },
    async playDay(turn) {
      // The clock the accounting reads live (`getSessionGameTime`) and the saved one: the game moves both at each turn.
      useGameTurnForTests(turn);
      await writeGameClock(turn);
      await refreshGrid(turn);
      await runtime.runSimulation({ city, time: turn });
      const { totalPop = 0 } = await housing.getCityPopulationSummary();
      await processGameTurnBudget({ city, buildings: [], time: turn, totalPop });
    },
  };
}
