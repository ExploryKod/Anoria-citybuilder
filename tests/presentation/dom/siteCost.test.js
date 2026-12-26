import { afterEach, expect, test } from '@jest/globals';
import { capitalNote, freeWorkNote, priceLabelOf } from '../../../src/presentation/dom/construction/siteCost.js';
import { refreshSupplyPlacementIndex, resetSupplyPlacementIndexForTests } from '../../../src/contexts/supply/infrastructure/presentation/SupplyPlacementIndex.js';

afterEach(resetSupplyPlacementIndexForTests);

// Regression: what the founders put up for nothing was announced at the price a company would ask.
test('a tent is free, and what the founders cannot build has a price', () => {
  expect(priceLabelOf('tent', 0)).toBe('Gratuit');
  expect(priceLabelOf('house', 178.2)).toMatch(/178,20/);
  refreshSupplyPlacementIndex([{ type: 'BuildersYard', instanceId: 'yard', x: 0, y: 0 }]);
  expect(freeWorkNote('tent', 0)).toBe('Bâti sans salaire par vos fondateurs.');
  expect(freeWorkNote('house', 178.2)).toBeNull();
});

test('the capital told before building is the one the city pays: two months of the rent of the workshop', () => {
  expect(capitalNote('House-Red', 'house')).toMatch(/3,60/);
  expect(capitalNote('House-Red', 'tent')).toBeNull();
  expect(capitalNote('Farm-Wheat', 'house')).toBeNull();
});
