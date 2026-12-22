import db from '../../src/core/persistence/dexie/db.js';
import { createSupplyContext, resetSupplyContextForTests } from '../../src/composition/createSupplyContext.js';
import { TimeManager } from '../../src/shared/time/TimeManager.js';
import { toSupplySeason, toSupplyMonth } from '../../src/composition/supplyOps.js';
import { turnsPerYear } from '../../src/shared/time/TimeCalendar.js';
import { createBuildingInstanceId, makeHouseRecord } from '../fixtures/buildingRecord.js';
import { clearBuildingsTable, seedBuilding } from './buildingDb.js';
import { unlimitedConsumerMoney } from './unlimitedConsumerMoney.js';

/**
 * Parity probe for the cadence of the supply cycle (docs/perf.gameplay.plan.md, L2): plays the same small city through a year, running the REAL supply cycle on the days
 * a schedule names, and reduces what happened to figures per month that do not depend on which days the cycle ran: what each kind of transfer moved and was worth, and where
 * every building stands at the end.
 *
 * The schedule is the only thing that varies between two runs, so two schedules that give the same digest are interchangeable for the player's totals.
 */

/** Days per month the probe plays on (the suite's default month is 1 day, which makes every cadence the same). */
export const PROBE_DAYS_PER_MONTH = 5;

const staffed = (need) => ({ worker: need, worker_need: need });

/** A farm, the windmill that buys its harvest, a market stall and three houses, all road-connected and staffed. */
async function seedCity() {
  const row = (type, x, extra) => makeHouseRecord({ instanceId: createBuildingInstanceId(), type, x, y: 1, extra: { roads: 1, ...extra } });
  const buildings = {
    farm: row('Farm-Wheat', 2, { employees: staffed(3) }),
    hub: row('Windmill-001', 5, { employees: staffed(4) }),
    market: row('Market-Stall-Red', 3, { employees: staffed(2) }),
    houseA: row('House-Red', 1, { pop: 10 }),
    houseB: row('House-Red', 4, { pop: 8 }),
    houseC: row('House-Red', 6, { pop: 6 }),
  };
  for (const record of Object.values(buildings)) await seedBuilding(record);
  return Object.fromEntries(Object.entries(buildings).map(([name, record]) => [name, record.instanceId]));
}

const round = (value) => Math.round(value * 1000) / 1000;

/** What a transaction row says that does not depend on the day it was written: its kind, month, good, and the quantity and amount it moved. */
function monthlyFlows(rows) {
  const flows = {};
  for (const row of rows) {
    if (!['source_to_hub', 'source_to_distributor', 'hub_to_distributor', 'distributor_to_consumer', 'house_consumption', 'hub_to_building'].includes(row.transactionType)) continue;
    const key = `y${row.year}-m${row.month}|${row.transactionType}|${row.foodType}`;
    const flow = (flows[key] ??= { quantity: 0, amount: 0 });
    flow.quantity = round(flow.quantity + (row.quantity ?? 0));
    flow.amount = round(flow.amount + (row.totalPrice ?? 0));
  }
  return flows;
}

/** Where a building stands: its stocks by good, and the ledger of what its inhabitants last ate. */
function standing(row) {
  // Only what is held: a catalog of sixty goods at zero says nothing
  const stocks = Object.fromEntries(
    Object.entries(row.stocks ?? {})
      .filter(([, quantity]) => quantity > 0)
      .map(([good, quantity]) => [good, round(quantity)])
  );
  return { stocks, unfed: row.lastConsumption?.totalUnfed ?? null };
}

/**
 * @param {{ runsOn: (day: number, info: object) => boolean }} schedule whether the cycle runs on a day (`info`: the day's time info)
 * @returns {Promise<{ flows: Record<string, { quantity: number, amount: number }>, standing: Record<string, object>, runs: number }>}
 */
export async function playCityYear({ runsOn, years = 1 }) {
  resetSupplyContextForTests();
  await clearBuildingsTable();
  await db.supplyTraceability.clear();
  const supply = createSupplyContext({ consumerMoney: unlimitedConsumerMoney });
  const ids = await seedCity();

  let runs = 0;
  const days = turnsPerYear(PROBE_DAYS_PER_MONTH) * years;
  for (let day = 0; day < days; day += 1) {
    const timeInfo = TimeManager.getTimeInfo(day);
    if (!runsOn(day, timeInfo)) continue;
    runs += 1;
    await supply.runMonthlyResourceCycle({ season: toSupplySeason(timeInfo.season), month: toSupplyMonth(timeInfo.month), timeInfo });
  }

  const flows = monthlyFlows(await supply.getAllSupplyTraceabilityTransactions());
  const rows = Object.fromEntries((await db.houses.toArray()).map((row) => [row.instanceId, row]));
  const finalState = Object.fromEntries(Object.entries(ids).map(([name, id]) => [name, standing(rows[id])]));
  resetSupplyContextForTests();
  return { flows, standing: finalState, runs };
}

/** The lines on which two digests differ, readable: `where: before → after`. */
export function describeDifferences(before, after) {
  const lines = [];
  const keys = new Set([...Object.keys(before.flows), ...Object.keys(after.flows)]);
  for (const key of [...keys].sort()) {
    const a = JSON.stringify(before.flows[key] ?? null);
    const b = JSON.stringify(after.flows[key] ?? null);
    if (a !== b) lines.push(`flow ${key}: ${a} → ${b}`);
  }
  for (const name of Object.keys(before.standing)) {
    const a = JSON.stringify(before.standing[name]);
    const b = JSON.stringify(after.standing[name]);
    if (a !== b) lines.push(`standing ${name}: ${a} → ${b}`);
  }
  return lines;
}
