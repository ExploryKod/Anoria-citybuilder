import { describe, test, expect } from '@jest/globals';
import { housingTaxBreakdownOf, housingTaxByHouse } from '../../../src/contexts/accounting/domain/policies/HousingTaxPolicy.js';
import { rentalValueOf } from '../../../src/shared/population/rentalValue.js';

// Each house lived in owes its rental value times the city's rate, whatever the number of its residents (docs/gameplay/RENTAL_VALUE_AND_HOUSING_TAX.md).
describe('the housing tax', () => {
  const houses = [
    { id: 'half', type: 'House-Blue', pop: 3, level: 2 },
    { id: 'full', type: 'House-Blue', pop: 12, level: 2 },
    { id: 'higher', type: 'House-Red', pop: 4, level: 3 },
    { id: 'village', type: 'House-Purple', pop: 5, level: 1 },
    { id: 'empty', type: 'House-Red', pop: 0, level: 2 },
    { id: 'farm', type: 'Farm-Wheat', pop: 10, level: 2 },
  ];

  test('follows the level of the house, not its residents; the first level and the empty houses owe nothing', () => {
    const owed = housingTaxByHouse(houses, 0.1);
    const [level2, level3] = [rentalValueOf('House-Blue', 2) * 0.1, rentalValueOf('House-Red', 3) * 0.1];
    expect(owed.map(({ houseId, amount }) => [houseId, amount])).toEqual([['half', level2], ['full', level2], ['higher', level3]]);
    expect(level3).toBeGreaterThan(level2);
    expect(housingTaxBreakdownOf(owed)).toMatchObject({ 'House-Blue': 2 * level2, 'House-Red': level3, 'House-Purple': 0, total: 2 * level2 + level3, houses: 3 });
  });

  test('a house without a level, or without an id, is refused', () => {
    expect(() => housingTaxByHouse([{ id: 'x', type: 'House-Purple', pop: 6 }], 0.1)).toThrow(/has no valid level/);
    expect(() => housingTaxByHouse([{ type: 'House-Blue', pop: 3, level: 2 }], 0.1)).toThrow(/has no id/);
    expect(() => rentalValueOf('House-Blue', 9)).toThrow('rental value');
  });
});
