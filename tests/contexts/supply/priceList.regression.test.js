import { describe, test, expect } from '@jest/globals';
import { getOrCreateSupplyContext } from '../../../src/composition/createSupplyContext.js';
import { getResourceRoles } from '../../../src/shared/building-catalog/resourceRoleQueries.js';
import { getResourceBaseValue } from '../../../src/shared/resource-catalog/ResourceCategoryCatalog.js';
import { startPrefabBench } from '../../helpers/prefabBench.js';
import { TimeManager } from '../../../src/shared/time/TimeManager.js';

describe('the price list', () => {
  test('holds every good of a seller that holds a role several times (a market: food, then pottery...)', async () => {
    const bench = await startPrefabBench('anoria-tour-107');
    try {
      const prices = await getOrCreateSupplyContext().listSellingPrices(TimeManager.getTimeInfo(bench.prefab.turn));
      const distributors = prices.filter((row) => row.stage === 'distributor');
      const listed = new Set(distributors.map((row) => `${row.buildingId}:${row.category}`));
      const sellers = new Set(distributors.map((row) => row.buildingId));
      const market = bench.prefab.city.buildings.find(
        (row) => sellers.has(row.instanceId) && getResourceRoles(row.type).filter((entry) => entry.role === 'distributor').length > 1
      );
      const goods = getResourceRoles(market.type)
        .filter((entry) => entry.role === 'distributor')
        .flatMap((entry) => entry.categories)
        .filter((category) => getResourceBaseValue(category) > 0);
      expect(goods.filter((category) => !listed.has(`${market.instanceId}:${category}`))).toEqual([]);
    } finally {
      bench.stop();
    }
    // It loads the whole starter city: a few seconds alone, more when the whole suite runs beside it.
  }, 20000);
});
