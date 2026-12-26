/**
 * Behavior tests — Supply: windmill collects from all farms (UUID)
 */

import { describe, test, expect, beforeEach } from '@jest/globals';
import { createSupplyBuildingSnapshot } from '../../../src/contexts/supply/domain/SupplyBuildingSnapshot.js';
import { createSupplyStock } from '../../../src/contexts/supply/domain/value-objects/SupplyStock.js';
import { matchesSchedule } from '../../../src/contexts/supply/domain/policies/ResourceSchedulePolicy.js';
import { getCollectionSchedule, harvestSaleScheduleOf } from '../../../src/contexts/supply/domain/policies/ResourceRolePolicy.js';
import { CollectResourceToHub } from '../../../src/contexts/supply/application/commands/surplus/CollectResourceToHub.js';
import { toSupplyMonth } from '../../../src/composition/supplyOps.js';
import { createBuildingInstanceId } from '../../../src/shared/building-identity/index.js';
import { referencePriceBook } from '../../helpers/referencePriceBook.js';

class InMemorySupplyBuildingRepository {
  constructor(buildings = []) {
    this.raw = new Map(buildings.map((b) => [b.id, { ...b, stocks: { ...b.stocks } }]));
  }

  async findById(id) {
    const b = this.raw.get(id);
    return b ? { ...b, stocks: createSupplyStock(b.stocks) } : null;
  }

  async saveStocks(id, stocks) {
    const b = this.raw.get(id);
    if (b) b.stocks = { ...createSupplyStock(stocks) };
  }

  async saveSupplyFlags() {}

  async updateBuildingFields(id, fields) {
    const b = this.raw.get(id);
    if (b) Object.assign(b, fields);
  }
}

function windmill(id, stocks, extras = {}) {
  return createSupplyBuildingSnapshot({
    id,
    type: 'Windmill-001',
    roadCount: 1,
    worker: 1,
    workerNeed: 1,
    stocks,
    maxStock: 1000,
    ...extras,
  });
}

function farm(id, type, stocks, roadCount = 1) {
  return createSupplyBuildingSnapshot({
    id,
    type,
    roadCount,
    stocks,
    maxStock: 100,
  });
}

describe('Supply — windmill collection', () => {
  describe('domain policies', () => {
    test('the granary collects all year (the animals give every month), and its harvests come in the month each crop is sold in', () => {
      expect(getCollectionSchedule('Windmill-001')).toEqual({ unit: 'always' });
      const schedule = harvestSaleScheduleOf('Windmill-001');
      // Declared once, on each farm's sale window: the granary only follows them.
      expect(schedule).toEqual({ unit: 'month', values: ['january', 'june', 'august', 'september', 'october', 'november'] });
      expect(matchesSchedule(schedule, { month: 'august' })).toBe(true);
      expect(matchesSchedule(schedule, { month: 'march' })).toBe(false);
      expect(toSupplyMonth('Décembre')).toBe('december');
      expect(toSupplyMonth('Octobre')).toBe('october');
    });
  });

  describe('CollectResourceToHub (windmill collect circuit)', () => {
    let repo;
    let useCase;
    let windmillId;
    let wheatFarmId;
    let carrotFarmId;
    let cabbageFarmId;

    beforeEach(() => {
      windmillId = createBuildingInstanceId();
      wheatFarmId = createBuildingInstanceId();
      carrotFarmId = createBuildingInstanceId();
      cabbageFarmId = createBuildingInstanceId();
      repo = new InMemorySupplyBuildingRepository([
        windmill(windmillId, { wheat: 0, carrot: 0, cabbage: 0, food: 0 }),
        farm(wheatFarmId, 'Farm-Wheat', { wheat: 10, food: 10 }),
        farm(carrotFarmId, 'Farm-Carrot', { carrot: 5, food: 5 }),
        farm(cabbageFarmId, 'Farm-Cabbage', { cabbage: 3, food: 3 }),
      ]);
      useCase = new CollectResourceToHub(repo, null, { priceBook: referencePriceBook, purchasingPower: async () => Infinity });
    });

    test.each([['august', 'wheat', 10], ['october', 'carrot', 5], ['january', 'cabbage', 3]])('in %s it collects the %s alone: each crop is sold the month after its harvest', async (month, crop, units) => {
      const farms = { wheat: wheatFarmId, carrot: carrotFarmId, cabbage: cabbageFarmId };
      const before = { wheat: 10, carrot: 5, cabbage: 3 };
      const outcome = await useCase.execute({
        hubId: windmillId,
        period: { month, turn: 1 },
        sourceRefs: Object.values(farms).map((instanceId) => ({ instanceId })),
      });

      expect([outcome.collected, outcome.totalUnits, outcome.transfers.length]).toEqual([true, units, 1]);
      const mill = await repo.findById(windmillId);
      expect([mill.stocks[crop], mill.stocks.food]).toEqual([units, units]);
      for (const [good, id] of Object.entries(farms)) expect((await repo.findById(id)).stocks[good]).toBe(good === crop ? 0 : before[good]);
    });

    test('takes no crop outside the month it is sold in', async () => {
      const outcome = await useCase.execute({
        hubId: windmillId,
        period: { month: 'march' },
        sourceRefs: [{ instanceId: wheatFarmId }],
      });

      expect(outcome.collected).toBe(false);
      expect(outcome.reason).toBe('nothing_to_collect');
      expect((await repo.findById(wheatFarmId)).stocks.wheat).toBe(10);
    });

    test('collects from a farm without road access (the catalog says fields need none)', async () => {
      repo = new InMemorySupplyBuildingRepository([
        windmill(windmillId, { food: 0 }),
        farm(wheatFarmId, 'Farm-Wheat', { wheat: 10, food: 10 }, 0),
      ]);
      useCase = new CollectResourceToHub(repo, null, { priceBook: referencePriceBook, purchasingPower: async () => Infinity });

      const outcome = await useCase.execute({
        hubId: windmillId,
        period: { month: 'august', turn: 1 },
        sourceRefs: [{ instanceId: wheatFarmId }],
      });

      expect(outcome.collected).toBe(true);
      expect(outcome.totalUnits).toBe(10);
      expect((await repo.findById(wheatFarmId)).stocks.wheat).toBe(0);
    });

    test('refuses when windmill has no road access', async () => {
      repo = new InMemorySupplyBuildingRepository([
        windmill(windmillId, { food: 0 }, { roadCount: 0 }),
        farm(wheatFarmId, 'Farm-Wheat', { wheat: 10, food: 10 }),
      ]);
      useCase = new CollectResourceToHub(repo, null, { priceBook: referencePriceBook, purchasingPower: async () => Infinity });

      const outcome = await useCase.execute({
        hubId: windmillId,
        period: { month: 'august', turn: 1 },
        sourceRefs: [{ instanceId: wheatFarmId }],
      });

      expect(outcome.collected).toBe(false);
      expect(outcome.reason).toBe('hub_not_operational');
    });

    test('respects windmill capacity', async () => {
      repo = new InMemorySupplyBuildingRepository([
        windmill(windmillId, { wheat: 0, food: 0 }, { maxStock: 4, hubStorageOrders: { wheat: { mode: 'accept', maxPercent: 100 } } }),
        farm(wheatFarmId, 'Farm-Wheat', { wheat: 10, food: 10 }),
        farm(carrotFarmId, 'Farm-Wheat', { wheat: 5, food: 5 }),
      ]);
      useCase = new CollectResourceToHub(repo, null, { priceBook: referencePriceBook, purchasingPower: async () => Infinity });

      const outcome = await useCase.execute({
        hubId: windmillId,
        period: { month: 'august', turn: 1 },
        sourceRefs: [{ instanceId: wheatFarmId }, { instanceId: carrotFarmId }],
      });

      expect(outcome.collected).toBe(true);
      expect(outcome.totalUnits).toBe(4);
      expect((await repo.findById(windmillId)).stocks.food).toBe(4);
      expect((await repo.findById(wheatFarmId)).stocks.wheat).toBe(6);
      expect((await repo.findById(carrotFarmId)).stocks.wheat).toBe(5);
    });
  });
});
