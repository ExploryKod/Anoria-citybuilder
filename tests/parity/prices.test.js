import { describe, test } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { priceImportDelivery } from '../../src/contexts/geography/domain/policies/ImportPricePolicy.js';
import { getGoodCategories, getServiceCategories } from '../../src/shared/resource-catalog/ResourceCategoryCatalog.js';
import { priceFromCost, unitPriceAtStage } from '../../src/shared/resource-catalog/ValueChainCatalog.js';
import { TRADE_CATALOG } from '../../src/shared/trade-catalog/TradeCatalog.js';

/**
 * Prices computed by the JS, for the Rust core to find again (`anoria-rs/anoria-core/tests/prices.rs`): every good at every stage, and imports from every
 * partner over several sizes, duties and world indexes. PRICES_OUT=<file> writes them, in under a second.
 */
const file = process.env.PRICES_OUT;

(file ? describe : describe.skip)('the prices of the catalog', () => {
  test('writes the chain and the imports', () => {
    const stages = ['producer', 'hub', 'distributor'];
    const chain = [...getGoodCategories(), ...getServiceCategories()].flatMap((category) => stages.map((stage) => {
      const price = unitPriceAtStage(stage, category);
      return { category, stage, price, fromCost: price > 0 ? priceFromCost(stage, price) : null };
    }));
    const imports = TRADE_CATALOG.flatMap((city) => city.offers.flatMap((offer) => [1, 10, 24.5, 40, 137].flatMap((quantity) => [0, 0.05, 0.175].flatMap((dutyRate) => [0.4, 1, 1.237, 3].map((worldIndex) => {
      const delivery = { cityId: city.cityId, good: offer.good, multiplier: offer.baseMultiplier, quantity, dutyRate, worldIndex, referencePrice: unitPriceAtStage('producer', offer.good) };
      const { foreign, transport, customsValue, duty, cost, margin, sale } = priceImportDelivery({ ...delivery, offer });
      return { ...delivery, expected: [foreign, transport, customsValue, duty, cost, margin, sale] };
    })))));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ chain, imports }));
  });
});
