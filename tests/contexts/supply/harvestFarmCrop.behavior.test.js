/**
 * Behavior tests — Supply: farm annual harvest
 */

import { describe, test, expect, beforeEach } from '@jest/globals';
import { createSupplyBuildingSnapshot } from '../../../src/contexts/supply/domain/SupplyBuildingSnapshot.js';
import { createSupplyStock } from '../../../src/contexts/supply/domain/value-objects/SupplyStock.js';
import { matchesSchedule } from '../../../src/contexts/supply/domain/policies/ResourceSchedulePolicy.js';
import { getAmountForRole, getScheduleForRole, hasResourceRole } from '../../../src/contexts/supply/domain/policies/ResourceRolePolicy.js';
import { isOperational } from '../../../src/contexts/supply/domain/policies/OperationalGatePolicy.js';
import { ProduceResource } from '../../../src/contexts/supply/application/commands/harvest/ProduceResource.js';
import { getDaysPerMonth, useDaysPerMonthForTests } from '../../../src/config/events.js';
import { RunResourceCommandForRole } from '../../../src/contexts/supply/application/commands/RunResourceCommandForRole.js';

/** The catalog's annual yield of a farm — never a literal here, so retuning the catalog leaves the tests alone. */
const YIELD = getAmountForRole('Farm-Wheat', 'producer');

class InMemorySupplyBuildingRepository {
  constructor(buildings = []) {
    this.raw = new Map(
      buildings.map((b) => [
        b.id,
        {
          ...b,
          stocks: { ...b.stocks },
          lastProductionYear: b.lastProductionYear ?? null,
        },
      ])
    );
  }

  async findById(id) {
    const b = this.raw.get(id);
    if (!b) return null;
    return createSupplyBuildingSnapshot({
      ...b,
      stocks: createSupplyStock(b.stocks),
    });
  }

  async saveStocks(id, stocks) {
    const b = this.raw.get(id);
    if (b) b.stocks = { ...createSupplyStock(stocks) };
  }

  async updateBuildingFields(id, fields) {
    const b = this.raw.get(id);
    if (!b) return;
    for (const key of Object.keys(fields)) {
      if (fields[key] !== undefined) b[key] = fields[key];
    }
  }

  async findByResourceRole(role, categories) {
    return [...this.raw.values()]
      .filter((b) => hasResourceRole(b.type, role, categories))
      .map((b) =>
        createSupplyBuildingSnapshot({
          ...b,
          stocks: createSupplyStock(b.stocks),
        })
      );
  }
}

function farm(id, type, extras = {}) {
  return createSupplyBuildingSnapshot({
    id,
    type,
    roadCount: 1,
    worker: 3,
    workerNeed: 3,
    firstHarvestYear: 0,
    stocks: { wheat: 0, carrot: 0, cabbage: 0, food: 0 },
    maxStock: 100,
    ...extras,
  });
}

const july = (year, day = 0) => ({ season: 'summer', month: 'july', monthIndex: 6, year, turn: year * 12 * getDaysPerMonth() + 6 * getDaysPerMonth() + day });

describe('Supply — farm harvest', () => {
  describe('domain policies', () => {
    test('a field is harvested in one month of the year', () => {
      const schedule = getScheduleForRole('Farm-Wheat', 'producer');
      expect(matchesSchedule(schedule, { month: 'july' })).toBe(true);
      expect(matchesSchedule(schedule, { month: 'june' })).toBe(false);
    });

    test('annual yield is what its citizens eat over a year, one unit each per month', () => {
      const yieldPerFarm = getAmountForRole('Farm-Wheat', 'producer');
      const perCitizenPerMonth = getAmountForRole('House-Blue', 'consumer', undefined, 'quantity');
      expect(yieldPerFarm % (12 * perCitizenPerMonth)).toBe(0);
    });
  });

  describe('ProduceResource (farm harvest circuit)', () => {
    let repo;
    let useCase;

    beforeEach(() => {
      repo = new InMemorySupplyBuildingRepository([
        farm('Farm-Wheat-2-3', 'Farm-Wheat'),
        farm('Farm-Wheat-4-5', 'Farm-Wheat'),
      ]);
      useCase = new ProduceResource(repo, { yieldFactors: { climate: async () => 1 } });
    });

    test('adds the annual yield of crop in its month once per year', async () => {
      const outcome = await useCase.execute({
        buildingId: 'Farm-Wheat-2-3',
        period: july(3),
      });

      expect(outcome).toEqual({
        produced: true,
        buildingId: 'Farm-Wheat-2-3',
        category: 'wheat',
        amount: YIELD,
      });

      const updated = await repo.findById('Farm-Wheat-2-3');
      expect(updated.stocks.wheat).toBe(YIELD);
      expect(updated.stocks.food).toBe(YIELD);
      expect(updated.lastProductionYear).toBe(3);
    });

    test('refuses second harvest in same year', async () => {
      await useCase.execute({
        buildingId: 'Farm-Wheat-2-3',
        period: july(3),
      });

      const second = await useCase.execute({
        buildingId: 'Farm-Wheat-2-3',
        period: july(3),
      });

      expect(second.produced).toBe(false);
      expect(second.reason).toBe('already_produced_this_period');
      expect((await repo.findById('Farm-Wheat-2-3')).stocks.wheat).toBe(YIELD);
    });

    // What the harvest of a year leaves unsold does not pile up for ever: it goes bad when its shelf life is over (StockAgingPolicy.js).
    test('allows harvest again next year', async () => {
      await useCase.execute({
        buildingId: 'Farm-Wheat-2-3',
        period: july(3),
      });
      const second = await useCase.execute({
        buildingId: 'Farm-Wheat-2-3',
        period: july(4),
      });

      expect(second.produced).toBe(true);
    });

    test('refuses outside its month', async () => {
      const outcome = await useCase.execute({
        buildingId: 'Farm-Wheat-2-3',
        period: { ...july(3), month: 'june', monthIndex: 5 },
      });
      expect(outcome.produced).toBe(false);
      expect(outcome.reason).toBe('not_production_period');
    });

    test('a farm needs its workers, not a road (the catalog says fields need none)', async () => {
      repo = new InMemorySupplyBuildingRepository([
        farm('Farm-Wheat-2-3', 'Farm-Wheat', { roadCount: 0 }),
        farm('Farm-Wheat-4-5', 'Farm-Wheat', { worker: 0 }),
      ]);
      useCase = new ProduceResource(repo, { yieldFactors: { climate: async () => 1 } });

      const roadless = await useCase.execute({
        buildingId: 'Farm-Wheat-2-3',
        period: july(1),
      });
      expect(roadless.produced).toBe(true);

      const unstaffed = await useCase.execute({
        buildingId: 'Farm-Wheat-4-5',
        period: july(1),
      });
      expect(unstaffed.reason).toBe('not_operational');
    });

    test('the hands of each day of the month count, and the harvest is in on the last one', async () => {
      useDaysPerMonthForTests(5);
      const worked = [3, 3, 0, 1, 0];
      for (const [day, worker] of worked.entries()) {
        await repo.updateBuildingFields('Farm-Wheat-2-3', { worker });
        const outcome = await useCase.execute({ buildingId: 'Farm-Wheat-2-3', period: july(3, day) });
        expect(outcome.produced).toBe(day === 4);
      }
      // 7 days of work out of 3 posts over 5 days.
      expect((await repo.findById('Farm-Wheat-2-3')).stocks.wheat).toBe(Math.round((YIELD * 7) / 15));
    });

    test('a field first seen less than three months before its harvest waits for the next one', async () => {
      await repo.updateBuildingFields('Farm-Wheat-2-3', { firstHarvestYear: null });
      expect((await useCase.execute({ buildingId: 'Farm-Wheat-2-3', period: july(3) })).reason).toBe('not_production_period');
      expect((await useCase.execute({ buildingId: 'Farm-Wheat-2-3', period: july(4) })).produced).toBe(true);
    });

    test('the road need is the catalog\'s call, whatever the building', () => {
      expect(isOperational({ type: 'Farm-Wheat', roadCount: 0, worker: 3, workerNeed: 3 })).toBe(true);
      expect(isOperational({ type: 'Farm-Wheat', roadCount: 0, worker: 0, workerNeed: 3 })).toBe(false);
      expect(isOperational({ type: 'Market-Stall-Red', roadCount: 0, worker: 2, workerNeed: 2 })).toBe(false);
      expect(isOperational({ type: 'Market-Stall-Red', roadCount: 1, worker: 2, workerNeed: 2 })).toBe(true);
    });
  });

  describe('RunResourceCommandForRole (producer)', () => {
    test('harvests every farm with hands in its month', async () => {
      const repo = new InMemorySupplyBuildingRepository([
        farm('Farm-Wheat-2-3', 'Farm-Wheat'),
        farm('Farm-Wheat-4-5', 'Farm-Wheat'),
        farm('Farm-Wheat-6-7', 'Farm-Wheat', { worker: 0 }),
      ]);
      const produceResource = new ProduceResource(repo, { yieldFactors: { climate: async () => 1 } });
      const runProducerCommand = new RunResourceCommandForRole(repo, produceResource);

      const { count, results } = await runProducerCommand.execute({
        role: 'producer',
        buildParams: (farm) => ({
          buildingId: farm.id,
          period: july(2),
        }),
        successKey: 'produced',
      });
      const harvests = results.map((r) => ({ ...r, farmId: r.buildingId, crop: r.category }));

      expect(count).toBe(2);
      expect(harvests).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ farmId: 'Farm-Wheat-2-3', crop: 'wheat', amount: YIELD }),
          expect.objectContaining({ farmId: 'Farm-Wheat-4-5', crop: 'wheat', amount: YIELD }),
        ])
      );
    });
  });
});
