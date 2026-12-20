/** Writes a day the Rust server played into the game's database (`anoria-server/src/export.rs`): all of it, or nothing. */
import db from '../core/persistence/dexie/db.js';
import sessionJournalStore from '../contexts/accounting/infrastructure/session/SessionJournalStore.js';
import { sessionLedgerBuffer } from '../contexts/accounting/infrastructure/session/SessionLedgerBuffer.js';
import { journalCodeOf } from '../shared/accounting-catalog/PcgJournalCatalog.js';
import { drawCitizenFirstName } from '../shared/population/CitizenNameCatalog.js';
import { requireActiveHamletId } from '../core/persistence/hamlet/hamletSession.js';
import { getOrCreateAccountingContext } from './createAccountingContext.js';
import { recordDeaths } from './gameplayMortalityState.js';
import { listResidentialTypes } from '../shared/building-identity/index.js';
import { getOrCreateSupplyContext } from './createSupplyContext.js';
import { TimeManager } from '../shared/time/TimeManager.js';

/** The yearly citizen tax's line says its year and what each kind of house paid (`RecordCitizenTaxIncome.js`). */
async function withTaxDetail(lines) {
  if (!lines.some((line) => line.type === 'citizen_tax')) return lines;
  const houses = new Map((await db.houses.toArray()).map((row) => [row.instanceId, row]));
  const breakdown = { ...Object.fromEntries(listResidentialTypes().map((type) => [type, 0])), total: 0, population: 0 };
  for (const paid of lines.filter((line) => line.type === 'citizen_tax_paid')) {
    const house = houses.get(paid.accountBuildingId);
    if (!house) throw new Error(`[server] a house that paid the tax is not in the game: ${paid.accountBuildingId}`);
    breakdown[house.type] += paid.amount;
    breakdown.total += paid.amount;
    breakdown.population += house.pop;
  }
  return lines.map((line) => (line.type === 'citizen_tax' ? { ...line, taxYear: line.year, taxBreakdown: breakdown } : line));
}

async function writeBuildings(day) {
  await db.houses.bulkDelete(day.removed);
  for (const [id, patch] of Object.entries(day.buildings)) {
    const stored = await db.houses.get(id);
    if (!stored) throw new Error(`[server] the server changed a building the game does not have: ${id}`);
    // A house's residents are counted from the citizens, never stored.
    const { pop: _counted, ...row } = stored;
    const next = { ...row, ...patch };
    if (patch.employees) next.employees = { ...row.employees, ...patch.employees };
    await db.houses.put(next);
  }
}

async function writeCitizens(day, hamletId) {
  for (const [houseId, residents] of Object.entries(day.citizens)) {
    const known = new Map((await db.citizens.where('houseId').equals(houseId).toArray()).map((citizen) => [citizen.id, citizen]));
    const staying = new Set(residents.map((resident) => resident.id));
    await db.citizens.bulkDelete([...known.keys()].filter((id) => !staying.has(id)));
    await db.citizens.bulkPut(residents.map((resident) => {
      const before = known.get(resident.id);
      // The server draws who arrives; the game names them.
      const firstName = before ? before.firstName : drawCitizenFirstName(Math.random);
      return { ...before, ...resident, firstName, houseId, hamletId };
    }));
  }
}

async function writeDeliveries(day, hamletId) {
  if (day.deliveries.length === 0) return;
  const buildings = new Map((await db.houses.toArray()).map((row) => [row.instanceId, row]));
  const end = (side, id) => {
    const row = buildings.get(id);
    return { [`${side}Id`]: id ?? null, [`${side}Coords`]: row ? `${row.x},${row.y}` : null, [`${side}Type`]: row ? row.type : null };
  };
  await db.supplyTraceability.bulkAdd(day.deliveries.map((delivery) => {
    const exchange = delivery.transactionType !== 'game_event';
    const price = exchange ? delivery.price : 0;
    return {
      ...delivery,
      ...end('from', delivery.fromId),
      ...end('to', delivery.toId),
      hamletId,
      turn: day.turn,
      foodType: exchange ? delivery.foodType : null,
      price,
      totalPrice: delivery.quantity * price,
    };
  }));
}

async function writeTrade(day) {
  if (day.relations) await db.cityRelations.bulkPut(day.relations);
  if (day.relationEvents?.length) await db.relationEvents.bulkAdd(day.relationEvents);
}

async function writeDrawn(day, hamletId, time) {
  const { year, monthIndex } = TimeManager.getTimeInfo(time);
  if (day.wages.length) {
    await db.wageRates.bulkAdd(day.wages.map((wage) => ({ ...wage, hamletId, turn: time, year, month: monthIndex + 1 })));
  }
  if (!day.drawn) return;
  await db.gameSettings.put({ name: 'worldMarket', ...day.drawn.worldMarket });
  for (const name of ['climate', 'worldClimate']) {
    const { year: drawnYear, phase, harvestFactor } = day.drawn[name];
    // No factor: that climate was not drawn anew.
    if (harvestFactor === null) continue;
    const row = await db.gameSettings.get(name);
    await db.gameSettings.put({ name, years: { ...row?.years, [drawnYear]: { phase, harvestFactor } } });
  }
}

/** @param {object} day the server's `day` message */
export async function applyServerDay(day) {
  const hamletId = requireActiveHamletId();
  // The journal's memory must hold the disk's lines before it is given new ones.
  await sessionJournalStore.ensureHydrated();
  const written = [];
  const tables = [db.houses, db.citizens, db.journal, db.supplyTraceability, db.cityRelations, db.relationEvents, db.wageRates, db.gameSettings];
  await db.transaction('rw', tables, async () => {
    await writeBuildings(day);
    await writeCitizens(day, hamletId);
    for (const line of await withTaxDetail(day.lines)) {
      const row = line.legs ? { ...line, journal: journalCodeOf(line.type) } : line;
      written.push({ row, id: await db.journal.add(row) });
    }
    await writeDeliveries(day, hamletId);
    await writeTrade(day);
    await writeDrawn(day, hamletId, day.turn);
  });
  // Only after the commit: the memory never holds a line the disk refused.
  for (const { row, id } of written) sessionLedgerBuffer.appendPersisted(row, id);

  const { famine, health, suicide } = day.deaths;
  if (famine > 0) {
    recordDeaths(famine, 'famine');
    await getOrCreateSupplyContext().recordFamineDeaths(TimeManager.getTimeInfo(day.turn), famine);
  }
  if (health > 0) recordDeaths(health, 'health');
  if (suicide > 0) recordDeaths(suicide, 'suicide');
}

/** Before the server settles a month: the companies created since the last one receive their founding capital. */
export async function fundCompaniesBeforeMonth(turn) {
  return getOrCreateAccountingContext().fundNewCompanies({ time: turn });
}
