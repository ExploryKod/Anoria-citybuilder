import { describe, test, expect } from '@jest/globals';
import { createSupplyBuildingSnapshot } from '../../../src/contexts/supply/domain/SupplyBuildingSnapshot.js';
import { createSupplyStock } from '../../../src/contexts/supply/domain/value-objects/SupplyStock.js';
import { getAmountForRole } from '../../../src/contexts/supply/domain/policies/ResourceRolePolicy.js';
import { ConsumeResource } from '../../../src/contexts/supply/application/commands/consumption/ConsumeResource.js';

// What a house uses up once a month (its goods); its food is eaten a meal a day (HouseMealPolicy.js).
class Repository {
  constructor(row) { this.row = { id: 'h1', type: 'House-Blue', roadCount: 1, level: 2, ...row }; }
  async findById() { return createSupplyBuildingSnapshot({ ...this.row, stocks: createSupplyStock(this.row.stocks) }); }
  async saveStocks(_id, stocks) { this.row.stocks = { ...this.row.stocks, ...stocks }; }
  async updateBuildingFields(_id, fields) { Object.assign(this.row, fields); }
}

const POP = 8;
const need = POP * getAmountForRole('House-Blue', 'consumer', 'pot');
const consume = (repository, monthIndex, category = 'pot') => new ConsumeResource(repository).execute({ buildingId: 'h1', period: { year: 0, monthIndex }, category });

describe('the goods a house uses up', () => {
  test('once a month, from whichever good there is, and each kind is recorded', async () => {
    const repository = new Repository({ pop: POP, stocks: { pot: 1, plate: 1, goods: 2 } });
    expect(await consume(repository, 5)).toMatchObject({ consumed: true, demand: need, taken: need, totalUnfed: 0 });
    expect(repository.row.stocks.goods).toBe(2 - need);
    expect(repository.row.lastGoodsConsumption.categoriesTaken.sort()).toEqual(['plate', 'pot']);
    expect(await consume(repository, 5)).toMatchObject({ consumed: false, reason: 'already_consumed_this_period' });
  });

  test('a short stock is told, an empty house uses nothing', async () => {
    expect(await consume(new Repository({ pop: POP, stocks: { pot: 1, goods: 1 } }), 1)).toMatchObject({ taken: 1, totalUnfed: need - 1 });
    expect(await consume(new Repository({ pop: 0, stocks: { pot: 1, goods: 1 } }), 1)).toMatchObject({ consumed: false, reason: 'no_population' });
  });

  test('the food is left to the daily meal', async () => {
    expect(await consume(new Repository({ pop: POP, stocks: { wheat: 9, food: 9 } }), 1, 'wheat')).toMatchObject({ consumed: false, reason: 'eaten_meal_by_meal' });
  });
});
