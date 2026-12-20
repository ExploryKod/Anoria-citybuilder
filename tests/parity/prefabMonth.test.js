import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import db from '../../src/core/persistence/dexie/db.js';
import { getOrCreateAccountingContext } from '../../src/composition/createAccountingContext.js';
import { getOrCreateSupplyContext } from '../../src/composition/createSupplyContext.js';
import { getServiceCategories } from '../../src/shared/resource-catalog/ResourceCategoryCatalog.js';
import { salesNatureOf } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { TimeManager } from '../../src/shared/time/TimeManager.js';
import { startPrefabBench } from '../helpers/prefabBench.js';
import { readChoices, readConditions, readSettings, readTrade } from '../helpers/rustRecording.js';

/**
 * The first month the starter city opens, played by the whole game: the journal as the month's accounts find it and what they write, in
 * order, for the Rust core to write again step by step (`anoria-rs/anoria-core/tests/prefab_month.rs`). PREFAB_MONTH_OUT=<file> writes it.
 */
const file = process.env.PREFAB_MONTH_OUT;

(file ? describe : describe.skip)('the first month the starter city opens', () => {
  test('writes what its accounts find and write', async () => {
    const bench = await startPrefabBench('anoria-tour-107');
    try {
      const accounting = getOrCreateAccountingContext();
      const settle = accounting.processTurnBudget.bind(accounting);
      const rows = () => db.journal.orderBy(':id').toArray();
      let month = null;
      // The trade as the city starts, for the server to play it from there.
      const trade = await readTrade();
      accounting.processTurnBudget = async (params) => {
        const info = TimeManager.getTimeInfo(params.time);
        if (info.dayInMonth !== 1) return settle(params);
        const before = await rows();
        const buildings = await db.houses.toArray();
        const citizens = await db.citizens.toArray();
        const settings = await readSettings();
        // Read before the month is settled, which keeps one row per transfer of the month it closes.
        const delivered = TimeManager.getTimeInfo(params.time - 1);
        const deliveries = (await db.supplyTraceability.orderBy(':id').toArray()).filter((row) => row.year === delivered.year && row.month === delivered.monthIndex);
        // The price book's part of the month: what each service and each spoiled good sold for, what each building's stock is worth at cost.
        const supply = getOrCreateSupplyContext();
        const period = { year: delivered.year, monthIndex: delivered.monthIndex };
        const servicePrices = {};
        const spoilagePrices = {};
        const price = async (prices, buildingId, good) => {
          const key = `${buildingId}:${good}`;
          const seller = buildings.find((building) => building.id === buildingId);
          if (seller && !(key in prices)) prices[key] = await supply.sellingPriceOf(seller, good, delivered);
        };
        for (const row of deliveries) {
          if (row.transactionType === 'distributor_to_consumer' && getServiceCategories().includes(row.foodType)) await price(servicePrices, row.fromId, row.foodType);
          if (row.transactionType === 'game_event' && row.event === 'goods_spoiled') await price(spoilagePrices, row.fromId, row.details.good);
        }
        const stockValues = {};
        for (const building of buildings) {
          if (building.kind === 'nature' || salesNatureOf(building.type) === null) continue;
          const items = await supply.valueStockOf(building.id, period);
          stockValues[building.id] = items.reduce((sum, item) => sum + Math.round(item.value * 100), 0);
        }
        // What the month that opens is played under, and what the player has chosen.
        const conditions = await readConditions(params.time);
        const choices = await readChoices(params.time);
        const result = await settle(params);
        // The wages the labour market moved at the month's close.
        const wageRatesAfter = Object.fromEntries((await db.wageRates.orderBy('id').toArray()).map((row) => [`${row.skill}:${row.level}`, row.amount]));
        month = {
          ...settings, trade, conditions, choices, wageRatesAfter, spoilagePrices, stockValues, servicePrices, deliveries,
          deliveredLabel: `${delivered.month} ${delivered.year}`,
          turn: params.time, year: info.year, monthIndex: info.monthIndex, monthName: info.month,
          before, buildings, citizens, lines: (await rows()).slice(before.length),
        };
        return result;
      };

      for (let turn = bench.prefab.turn + 1; !month; turn += 1) await bench.playDay(turn);

      expect(bench.errors()).toEqual([]);
      expect(month.lines.length).toBeGreaterThan(0);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ daysPerMonth: TimeManager.DAYS_PER_MONTH, ...month }));
    } finally {
      bench.stop();
    }
  }, 240000);
});
