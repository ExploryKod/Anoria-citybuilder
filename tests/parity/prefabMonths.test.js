import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import db from '../../src/core/persistence/dexie/db.js';
import { getOrCreateAccountingContext } from '../../src/composition/createAccountingContext.js';
import { getOrCreateSupplyContext } from '../../src/composition/createSupplyContext.js';
import { ClimateRepository } from '../../src/contexts/supply/infrastructure/dexie/ClimateRepository.js';
import { WorldMarketRepository } from '../../src/contexts/geography/infrastructure/dexie/WorldMarketRepository.js';
import { listTradedGoodIds } from '../../src/shared/trade-catalog/TradeCatalog.js';
import { getOrCreateTradeContext } from '../../src/composition/createTradeContext.js';
import { useGameTurnForTests } from '../../src/composition/sessionRuntime.js';
import { TimeManager } from '../../src/shared/time/TimeManager.js';
import { startPrefabBench } from '../helpers/prefabBench.js';
import { readChoices, readConditions, readSettings, readTrade } from '../helpers/rustRecording.js';

/** The turns played: from November, across the year's end (turn 120), until January too is settled. */
const LAST_TURN = 125;

/**
 * Several turns of the starter city played by the whole game, what each one writes and leaves behind, for the Rust server to play again
 * turn by turn (`anoria-rs/anoria-core/tests/prefab_months.rs`). PREFAB_MONTHS_OUT=<file> writes it.
 */
const file = process.env.PREFAB_MONTHS_OUT;

/**
 * PREFAB_MONTHS_SCENARIO=trade starts the same turns on a made-up trade, for the cases the starter city never meets: our embargoes and
 * a partner's answer to them, an embargo already on us, a broken relation, the law's volume limits, a customs duty tolerated again and
 * embargoes a partner decrees of its own accord.
 */
const provoked = process.env.PREFAB_MONTHS_SCENARIO === 'trade';

/** The draws of the month's trade, fixed and low enough that partners decree embargoes of their own. */
const PROVOKED_DRAWS = [0.001, 0.6, 0.3, 0.9, 0.004];

async function provokeTrade(context) {
  const event = async (turn, cityId, kind, good, flow, weight, cause) => {
    const { year, monthIndex } = TimeManager.getTimeInfo(turn);
    await db.relationEvents.add({ cityId, kind, good, flow, weight, cause, turn, year, monthIndex });
  };
  await event(100, 'maris', 'embargo_decreed', 'gold', 'export', -12);
  await event(100, 'silvania', 'embargo_decreed', 'exoticWood', 'import', -12);
  await event(105, 'olivea', 'partner_embargo_started', 'wood', 'export', -10, { untilTurn: 200, reason: 'spontaneous' });
  await event(100, 'olivea', 'customs_hostile', 'iron', 'export', -15, { dutyRate: 0.5, tolerance: 0.35 });
  await event(100, 'sablia', 'embargo_decreed', 'wheat', 'export', -100);
  await context.setVolumeLimit('export', 'rock', 1);
  await context.setVolumeLimit('export', 'wheat', 3);
  await context.setVolumeLimit('import', 'coal', 5);
  // A duty on what is sold abroad, above what some partners tolerate.
  await getOrCreateAccountingContext().setCustomsDuty('export', 'carrotCake', 0.25);
}

(file ? describe : describe.skip)('two months of the starter city', () => {
  test('writes what each turn does', async () => {
    const bench = await startPrefabBench('anoria-tour-107');
    const save = WorldMarketRepository.prototype.save;
    const saveClimate = ClimateRepository.prototype.save;
    try {
      // The draws of the month's trade (a partner's embargo, where a sale falls in its range), in order.
      const tradeDraws = [];
      const context = getOrCreateTradeContext();
      const runCycle = context.runMonthlyCityTradeCycle.bind(context);
      context.runMonthlyCityTradeCycle = async (timeInfo) => {
        const before = bench.tape().length;
        const random = Math.random;
        let drawn = 0;
        if (provoked) {
          Math.random = () => {
            const value = PROVOKED_DRAWS[drawn++ % PROVOKED_DRAWS.length];
            tradeDraws.push(value);
            return value;
          };
        }
        const announcements = await runCycle(timeInfo);
        Math.random = random;
        if (!provoked) tradeDraws.push(...bench.tape().slice(before));
        return announcements;
      };
      if (provoked) await provokeTrade(context);
      const first = bench.prefab.turn + 1;
      useGameTurnForTests(first);
      const conditions = await readConditions(first);
      const settings = await readSettings();
      const choices = await readChoices(first);
      const trade = await readTrade();
      // The draws of the world market: three a good, drawn in one go just before it is saved.
      const worldDraws = [];
      WorldMarketRepository.prototype.save = async function saveAndKeep(state) {
        worldDraws.push(...bench.tape().slice(-3 * listTradedGoodIds().length));
        return save.call(this, state);
      };

      // The draws of a new year's climate, the city's and the world's: a phase and a swing each, drawn just before they are saved.
      const climateDraws = [];
      const worldClimateDraws = [];
      ClimateRepository.prototype.save = async function saveAndKeep(years) {
        (this.settingName === 'worldClimate' ? worldClimateDraws : climateDraws).push(...bench.tape().slice(-2));
        return saveClimate.call(this, years);
      };

      const turns = [];
      let written = 0;
      for (let turn = first; turn <= LAST_TURN; turn += 1) {
        await bench.playDay(turn);
        const lines = await bench.journalWritten();
        turns.push({
          turn,
          trade: await readTrade(),
          lines: lines.slice(written).map((line) => ({ ...line, description: '' })),
          buildings: await getOrCreateSupplyContext().supplyBuildingRepository.listAllBuildingRows(),
          citizens: await db.citizens.toArray(),
        });
        written = lines.length;
      }

      expect(bench.errors()).toEqual([]);
      expect(turns.filter((day) => TimeManager.getTimeInfo(day.turn).dayInMonth === 1)).toHaveLength(4);
      expect([climateDraws.length, worldClimateDraws.length]).toEqual([2, 2]);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ conditions, choices, worldDraws, climateDraws, worldClimateDraws, tradeDraws, trade, turns, ...settings }));
    } finally {
      WorldMarketRepository.prototype.save = save;
      ClimateRepository.prototype.save = saveClimate;
      bench.stop();
    }
  }, 900000);
});
