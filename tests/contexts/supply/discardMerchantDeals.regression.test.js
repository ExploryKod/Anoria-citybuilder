import { describe, test, expect } from '@jest/globals';
import { DiscardMerchantDeals } from '../../../src/contexts/supply/application/commands/surplus/DiscardMerchantDeals.js';
import { reconcileLots } from '../../../src/contexts/supply/domain/policies/HubLotsPolicy.js';

// Regression: the deals of a demolished merchant house stayed in the warehouse under its name, and the trade cycle then failed on a house that was gone.
describe('a demolished merchant house takes its waiting deals with it', () => {
  test('its deals leave the warehouse; the deals of others and the goods it merely delivered stay', async () => {
    const hub = {
      id: 'warehouse',
      type: 'TradeWarehouse',
      stocks: { dealWood: 8, goods: 8 },
      lots: { dealWood: { gone: 5, other: 3 } },
    };
    const writes = [];
    const command = new DiscardMerchantDeals({
      supplyBuildingRepository: { findByResourceRole: async () => [hub], updateBuildingFields: async (id, fields) => writes.push({ id, ...fields }) },
      hubServing: { lotsOf: (building, category) => reconcileLots(building.lots?.[category], building.stocks?.[category] ?? 0) },
      dealCategories: new Set(['dealWood']),
    });
    expect(await command.count({ houseId: 'gone' })).toBe(5);
    await command.execute({ houseId: 'gone' });
    expect(writes).toHaveLength(1);
    expect(writes[0].stocks.dealWood).toBe(3);
    expect(writes[0].lots.dealWood).toEqual({ other: 3 });
  });
});
