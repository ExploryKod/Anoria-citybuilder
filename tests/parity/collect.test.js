import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { CollectResourceToHub } from '../../src/contexts/supply/application/commands/surplus/CollectResourceToHub.js';
import { HubServing } from '../../src/contexts/supply/application/services/HubServing.js';
import { hubLinesOf } from '../../src/contexts/supply/domain/policies/HubStorageOrdersPolicy.js';
import { buildingCatalog } from '../../src/shared/building-catalog/buildingCatalog.js';
import { getResourceRoles } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { MONTH_IDS } from '../../src/shared/time/TimeCalendar.js';

/**
 * Some years of collection played by the JS for every hub of the catalog, with drawn stocks, money and storage orders, for the Rust core to play again
 * (`anoria-rs/anoria-core/tests/collect.rs`). COLLECT_OUT=<file> writes it.
 */
const file = process.env.COLLECT_OUT;

const TURNS = 48;
const SEASONS = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

const typesWith = (role) => Object.keys(buildingCatalog).filter((type) => getResourceRoles(type).some((entry) => entry.role === role));
const goodsOf = (type, role) => getResourceRoles(type).filter((entry) => entry.role === role).flatMap((entry) => entry.categories);

function seeded(seed) {
  let state = seed;
  return (count) => {
    state = (state * 48271) % 2147483647;
    return state % count;
  };
}

(file ? describe : describe.skip)('what the hubs collect', () => {
  test('writes what drawn collections do', async () => {
    const below = seeded(11);
    const rows = new Map();
    // Building ids have the game's shape (UUID), or the collection passes them over.
    const place = (type, rest) => {
      const id = `00000000-0000-4000-8000-${String(rows.size + 1).padStart(12, '0')}`;
      rows.set(id, { id, type, x: below(12), y: below(12), roadCount: below(8) === 0 ? 0 : 1, worker: below(10) === 0 ? 0 : 2, workerNeed: 2, stocks: {}, ...rest });
      return id;
    };
    const hubs = typesWith('collector').flatMap((type) => [1, 2, 3].map(() => {
      const orders = {};
      for (const good of goodsOf(type, 'hub')) {
        if (below(3) === 0) orders[good] = { mode: ['accept', 'refuse', 'fetch', 'empty'][below(4)], maxPercent: 10 * (1 + below(10)) };
      }
      const priority = below(2) === 0 ? [] : hubLinesOf(type).map((line) => line.id).filter(() => below(4) === 0).reverse();
      return place(type, { maxStock: 40 + below(200), hubStorageOrders: orders, hubStoragePriority: priority });
    }));
    const sources = typesWith('producer').flatMap((type) => [1, 2].map(() => place(type, {})));
    const start = structuredClone([...rows.values()]);
    const repository = {
      findById: async (id) => rows.get(id),
      listAllBuildingRows: async () => [...rows.values()],
      // As the game saves: the fields written, the others kept.
      saveStocks: async (id, stocks) => rows.set(id, { ...rows.get(id), stocks: { ...rows.get(id).stocks, ...stocks } }),
      updateBuildingFields: async (id, fields) => rows.set(id, { ...rows.get(id), ...fields }),
    };
    let prices = {};
    let budget = 0;
    const priceBook = { ensure: async () => {}, sellingPrice: (source, category) => (prices[`${category} ${source.id}`] ??= below(6) * 35) / 100 };
    const command = new CollectResourceToHub(repository, new HubServing(repository), { priceBook, purchasingPower: async () => budget / 100 });

    const passes = [];
    const reasons = new Set();
    for (let turn = 0; turn < TURNS; turn += 1) {
      const period = { turn, year: Math.floor(turn / 12) + 1, monthIndex: turn % 12, month: MONTH_IDS[turn % 12], season: SEASONS[turn % 12] };
      // Producers make, and hubs are drawn down by clients this harness does not play.
      const changed = [];
      for (const id of sources) {
        if (below(2) !== 0) continue;
        const row = rows.get(id);
        const stocks = { ...row.stocks };
        for (const good of goodsOf(row.type, 'producer')) stocks[good] = (stocks[good] ?? 0) + below(30);
        changed.push({ id, stocks });
      }
      for (const id of hubs) {
        if (below(4) !== 0) continue;
        const row = rows.get(id);
        changed.push({ id, stocks: Object.fromEntries(Object.entries(row.stocks).map(([key]) => [key, 0])) });
      }
      for (const { id, stocks } of changed) await repository.saveStocks(id, stocks);
      for (const hubId of hubs) {
        prices = {};
        budget = below(4) === 0 ? below(2000) : 1000000;
        const sourceRefs = sources.filter(() => below(5) !== 0).map((instanceId) => ({ instanceId }));
        const outcome = await command.execute({ hubId, sourceRefs, period });
        reasons.add(outcome.reason ?? 'collected');
        for (const limits of Object.values(outcome.refusals ?? {})) Object.keys(limits.limits).forEach((reason) => reasons.add(reason));
        passes.push({
          period, hubId, budget, prices, changed: changed.splice(0), sourceIds: sourceRefs.map((ref) => ref.instanceId),
          outcome: { reason: outcome.reason ?? null, transfers: outcome.transfers, refusals: outcome.refusals ?? {} },
          after: structuredClone([hubId, ...sourceRefs.map((ref) => ref.instanceId)].map((id) => rows.get(id))),
        });
      }
    }
    expect([...reasons]).toEqual(expect.arrayContaining(['collected', 'hub_full', 'storage_order', 'no_budget', 'source_no_road', 'source_sale_window']));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ start, passes }));
  });
});
