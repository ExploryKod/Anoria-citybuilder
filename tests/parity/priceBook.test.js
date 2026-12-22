import { describe, test } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { freshUnitPricer } from '../../src/contexts/supply/application/services/FreshUnitPricer.js';
import { PriceBook } from '../../src/contexts/supply/application/services/PriceBook.js';
import { expireAges, reconcileAges, takeOldestAges } from '../../src/contexts/supply/domain/policies/StockAgingPolicy.js';
import { scarcityFactorOf } from '../../src/contexts/supply/domain/policies/ScarcityPolicy.js';
import { buildingCatalog } from '../../src/shared/building-catalog/buildingCatalog.js';
import { getResourceRoles } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { TimeManager } from '../../src/shared/time/TimeManager.js';

/**
 * The price book, the freshness of a unit, the ages of a stock and the scarcity, computed by the JS for the Rust core to find again
 * (`anoria-rs/anoria-core/tests/book.rs`): every seller of the catalog and every good it handles. BOOK_OUT=<file> writes them, in under a second.
 */
const file = process.env.BOOK_OUT;

const STAGES = ['producer', 'hub', 'distributor'];
const sellers = () => Object.keys(buildingCatalog)
  .map((type) => ({ type, categories: [...new Set(getResourceRoles(type).filter((role) => STAGES.includes(role.role)).flatMap((role) => role.categories))] }))
  .filter((seller) => seller.categories.length > 0);

/** A refusal is part of the answer: the Rust must refuse the same question. */
const answer = (ask) => {
  try {
    return { price: ask() };
  } catch {
    return { refused: true };
  }
};

(file ? describe : describe.skip)('the price book of the catalog', () => {
  test('writes the prices, the ages and the scarcity', async () => {
    const all = sellers();
    const categories = [...new Set(all.flatMap((seller) => seller.categories))];
    const skills = [...new Set(Object.values(buildingCatalog).map((definition) => definition.employment?.requiredSkill).filter(Boolean))];
    const costing = {
      wageBySkill: Object.fromEntries(skills.map((skill, index) => [skill, 8.13 + index * 0.77])),
      maintenanceByType: Object.fromEntries(all.map((seller, index) => [seller.type, 3 + (index % 7) * 1.07])),
      employerContributionRate: 0.2137,
    };
    const scarcity = Object.fromEntries(categories.map((category, index) => [category, [1, 0.5, 1.337, 3][index % 4]]));
    // Half the sellers have deliveries to average, the others value their stock at the opening cost.
    const inflows = all.filter((_, index) => index % 2 === 0).flatMap((seller, index) => seller.categories.map((category) => ({
      buyerId: seller.type, category, stage: index % 3 === 0 ? 'hub' : 'distributor', quantity: 3 + (index % 5), amount: 7.91 + index,
    })));
    const book = new PriceBook({
      sumInflowCosts: async () => inflows,
      loadProducerCosting: async () => ({
        wageRateOf: (skill) => costing.wageBySkill[skill],
        maintenanceCostOf: (type) => costing.maintenanceByType[type],
        employerContributionRate: costing.employerContributionRate,
      }),
      loadScarcity: async () => new Map(Object.entries(scarcity)),
    });
    const period = { year: 3, monthIndex: 4 };
    await book.ensure(period);

    const turn = 200;
    const ages = [[turn - 90, 2], [turn - 31, 3], [turn - 12, 1], [turn - 2, 4]];
    const cases = all.flatMap((seller) => seller.categories.map((category) => {
      const building = { id: seller.type, type: seller.type, stockAges: { [category]: ages } };
      const selling = answer(() => book.sellingPrice(building, category, period));
      const fresh = selling.refused ? [] : [0, 2, 5, 9].map((nth) => answer(() => freshUnitPricer({
        seller: building, stock: { [category]: 10 }, priceBook: book, period: { ...period, turn },
      })(category, nth)));
      return { type: seller.type, category, selling, stock: answer(() => book.stockUnitCost(building, category, period)), fresh };
    }));

    const agesCases = [0, 1, 4, 10, 13].map((amount) => ({
      amount,
      reconciled: reconcileAges(ages, amount, turn),
      taken: takeOldestAges(ages, amount),
      expired: expireAges(ages, turn, amount * 8),
    }));
    const scarcityCases = [-20, -7.5, -1, 0, 1, 5.25, 40].map((gap) => ({ gap, factor: scarcityFactorOf(gap) }));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ period, turn, ages, daysPerMonth: TimeManager.DAYS_PER_MONTH, costing, scarcity, inflows, cases, agesCases, scarcityCases }));
  });
});
