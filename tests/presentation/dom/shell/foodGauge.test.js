/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { foodGauge } from '../../../../src/presentation/dom/shell/foodGauge.js';
import { listQuantityConsumerNeeds } from '../../../../src/shared/building-catalog/resourceRoleQueries.js';

// The detail is wired by hand to the catalog's text and to the real button of the yearly balance: nothing else opens it in a test.
test('the "?" of the food bar opens where the food is, stocks included', () => {
  document.body.innerHTML = '<button id="supply-balance-btn" title="Approvisionnement"><svg></svg></button>';
  const { categories } = listQuantityConsumerNeeds().find((need) => need.mealByMeal);
  const gauge = foodGauge({ categories, toFeed: 72, inHouses: 330.5, inMarkets: 30, inHubs: 210, atProducers: 8640, gathered: 0, missing: 0, held: 570.5, days: 7, status: 'safe' });
  gauge.querySelector('.help-btn').click();
  const words = document.querySelector('.confirm-modal').textContent;
  for (const figure of [330, 30, 210]) expect(words).toContain(`${figure} repas`);
  expect(words).toMatch(/8\s640 repas/);
  expect(document.querySelector('.confirm-modal .interface-path').textContent).toBe('Approvisionnement');
});
