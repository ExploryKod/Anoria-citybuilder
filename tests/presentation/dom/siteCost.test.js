import { afterEach, expect, test } from '@jest/globals';
import { capitalNote, freeWorkNote, priceLabelOf } from '../../../src/presentation/dom/construction/siteCost.js';
import { refreshSupplyPlacementIndex, resetSupplyPlacementIndexForTests } from '../../../src/contexts/supply/infrastructure/presentation/SupplyPlacementIndex.js';

afterEach(resetSupplyPlacementIndexForTests);

// Regression: a house the founders put up for nothing was announced at the price a company would ask.
test('what the founders build is free, a construction company that stands is a choice, and what they cannot build has a price', () => {
  expect(priceLabelOf('House-Red', 66)).toBe('Gratuit');
  expect(priceLabelOf('House-Blue', 54.8)).toMatch(/54,80/);
  refreshSupplyPlacementIndex([{ type: 'BuildersYard', instanceId: 'yard', x: 0, y: 0 }]);
  expect(priceLabelOf('House-Red', 66)).toBe('Gratuit');
  expect(freeWorkNote('House-Red', 66)).toMatch(/66,00/);
});

test('the capital told before building is the one the city pays: two months of the rent of the workshop', () => {
  expect(capitalNote('House-Red')).toMatch(/3,60/);
  expect(capitalNote('Farm-Wheat')).toBeNull();
});
