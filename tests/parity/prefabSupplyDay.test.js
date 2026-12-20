import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import db from '../../src/core/persistence/dexie/db.js';
import { getOrCreateSupplyContext } from '../../src/composition/createSupplyContext.js';
import { getOrCreateTradeContext } from '../../src/composition/createTradeContext.js';
import { getOrCreateAccountingContext } from '../../src/composition/createAccountingContext.js';
import { supplyTimeContextAhead } from '../../src/composition/supplyTimeLabels.js';
import { useGameTurnForTests } from '../../src/composition/sessionRuntime.js';
import { TimeManager } from '../../src/shared/time/TimeManager.js';
import { createEmptyStocks, getSuppliedCategories, listQuantityConsumerNeeds } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { getGoodCategories } from '../../src/shared/resource-catalog/ResourceCategoryCatalog.js';
import { isClimateCrop, cropHarvestFactor } from '../../src/shared/climate/ClimatePolicy.js';
import { TRADE_CATALOG } from '../../src/shared/trade-catalog/TradeCatalog.js';
import { getOrCreateEmploymentContext } from '../../src/composition/createEmploymentContext.js';
import { orderSkillsByPriority } from '../../src/contexts/employment/domain/policies/WorkerAllocationPolicy.js';
import { allWorkplaceEmploymentSkills } from '../../src/contexts/employment/domain/policies/WorkplaceSkillRequirementPolicy.js';
import { startPrefabBench } from '../helpers/prefabBench.js';
import { getOrCreateHousingContext } from '../../src/composition/createHousingContext.js';
import { readDealVolumes } from '../helpers/rustRecording.js';
import { isLoseMode } from '../../src/config/loseMode.js';

/**
 * The days left in the starter city's month (supply, housing, health, sharing of the workers; no month's accounts), for the Rust core to play again (`anoria-rs/anoria-core/tests/prefab_day.rs`). PREFAB_DAY_OUT=<file> writes it.
 */
const file = process.env.PREFAB_DAY_OUT;

(file ? describe : describe.skip)('a day of supply of the starter city', () => {
  test('writes what the day does', async () => {
    const bench = await startPrefabBench('anoria-tour-107');
    try {
      const supply = getOrCreateSupplyContext();
      const accounting = getOrCreateAccountingContext();
      const turn = bench.prefab.turn + 1;
      useGameTurnForTests(turn);
      const timeInfo = TimeManager.getTimeInfo(turn);
      const { season, month } = supplyTimeContextAhead(turn, 0);
      // The month's price book is opened on the city as it stands before the day, as the Rust one is.
      await supply.listSellingPrices(timeInfo);

      // The rows as stored, which the Rust side reads with the same reader as the city's export.
      const buildings = () => supply.supplyBuildingRepository.listAllBuildingRows();
      const stored = await buildings();
      // The starter city's houses are full and would buy nothing: their larders are emptied, after the price book is open, so that the day has sales and money to move.
      for (const row of stored.filter((each) => each.kind === 'house')) {
        await supply.supplyBuildingRepository.updateBuildingFields(row.instanceId, { stocks: createEmptyStocks() });
      }
      const before = await buildings();
      const year = await supply.getClimateOfYear(timeInfo.year);
      const yieldFactors = Object.fromEntries(getGoodCategories().filter(isClimateCrop).map((category) => [category, cropHarvestFactor({ category, yearFactor: year.harvestFactor })]));
      const dealVolumes = await readDealVolumes();
      const vatRates = await accounting.getVatRates();
      const worldIndex = await getOrCreateTradeContext().getWorldPrices(timeInfo);
      const importDuty = {};
      for (const offer of TRADE_CATALOG.flatMap((entry) => entry.offers)) importDuty[offer.good] = await accounting.getCustomsDutyInForce('anoria', 'import', offer.good, turn);

      const traced = (await db.supplyTraceability.count());
      // Every day left in the month: the price book and the conditions read above hold until it ends.
      const days = [];
      for (let day = turn; TimeManager.getTimeInfo(day).monthIndex === timeInfo.monthIndex; day += 1) {
        useGameTurnForTests(day);
        const info = TimeManager.getTimeInfo(day);
        await supply.runMonthlyResourceCycle({ season, month, timeInfo: info });
        // As in a game's turn, once the supply is done: people arrive, houses change tier, on the month's last day health is judged,
        // then the workers are shared out.
        const housing = getOrCreateHousingContext();
        await housing.growAllHousePopulation({ monthIndex: info.monthIndex, applyFamineLimits: isLoseMode() });
        await housing.evolveAllHouseBuildings({ periodKey: info.monthIndex });
        if (info.dayInMonth === TimeManager.DAYS_PER_MONTH) {
          await housing.evolveHealthOfHouses({ monthKey: info.monthNumber, periodKey: info.monthIndex, deathsEnabled: isLoseMode() });
        }
        const employment = getOrCreateEmploymentContext();
        await employment.distributeCityWorkers({ skillPriorities: employment.getAllSkillPriorities() });
        days.push({ turn: day, dayInMonth: info.dayInMonth });
      }

      const after = await buildings();
      const moves = (await db.supplyTraceability.orderBy(':id').offset(traced).toArray())
        .filter((row) => ['source_to_hub', 'source_to_distributor', 'hub_to_building', 'distributor_to_consumer'].includes(row.transactionType))
        .map(({ transactionType, fromId, toId, foodType, quantity, price }) => ({ transactionType, fromId, toId, foodType, quantity, price }));
      const funds = {};
      for (const row of after.filter((each) => each.kind === 'house')) funds[row.instanceId] = await accounting.getBuildingAccountBalance(row.instanceId, 'particulier');

      expect(bench.errors()).toEqual([]);
      expect(moves.some((move) => move.transactionType === 'distributor_to_consumer')).toBe(true);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({
        days, season, month, year: timeInfo.year, monthIndex: timeInfo.monthIndex, daysPerMonth: TimeManager.DAYS_PER_MONTH,
        stored, before, after, moves, loseMode: isLoseMode(), citizens: await db.citizens.toArray(),
        // The journal lines the days wrote (their wording is not compared).
        lines: (await bench.journalWritten()).map((line) => ({ ...line, description: '' })), funds, yieldFactors, dealVolumes, vatRates, worldIndex, importDuty,
        reachCategories: getSuppliedCategories(), needs: listQuantityConsumerNeeds().map((need) => need.categories),
        skillOrder: orderSkillsByPriority(allWorkplaceEmploymentSkills(), getOrCreateEmploymentContext().getAllSkillPriorities()),
      }));
    } finally {
      bench.stop();
    }
  }, 240000);
});
