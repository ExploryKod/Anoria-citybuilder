import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DistributeResourceToConsumers } from '../../src/contexts/supply/application/commands/distribution/DistributeResourceToConsumers.js';
import { ConsumeResource } from '../../src/contexts/supply/application/commands/consumption/ConsumeResource.js';
import { buildingCatalog } from '../../src/shared/building-catalog/buildingCatalog.js';
import { getResourceRoles } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { MONTH_IDS } from '../../src/shared/time/TimeCalendar.js';
import { TimeManager } from '../../src/shared/time/TimeManager.js';

/**
 * Some years of distribution and consumption played by the JS for every distributor of the catalog over every kind of house, with drawn stocks, money,
 * cut-offs and service queues, for the Rust core to play again (`anoria-rs/anoria-core/tests/distribute.rs`). DISTRIBUTE_OUT=<file> writes it.
 */
const file = process.env.DISTRIBUTE_OUT;

const TURNS = 60;
const SEASONS = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

const typesWith = (role) => Object.keys(buildingCatalog).filter((type) => getResourceRoles(type).some((entry) => entry.role === role));
const rolesOf = (type, role) => getResourceRoles(type).filter((entry) => entry.role === role);

function seeded(seed) {
  let state = seed;
  return (count) => {
    state = (state * 48271) % 2147483647;
    return state % count;
  };
}

(file ? describe : describe.skip)('what the distributors hand out and the houses use', () => {
  test('writes what drawn passes do', async () => {
    const below = seeded(23);
    const rows = new Map();
    const place = (type, rest) => {
      const id = `00000000-0000-4000-8000-${String(rows.size + 1).padStart(12, '0')}`;
      rows.set(id, { id, type, x: 0, y: 0, roadCount: below(8) === 0 ? 0 : 1, worker: below(10) === 0 ? 0 : 1 + below(3), workerNeed: 2, stocks: {}, ...rest });
      return id;
    };
    const distributors = typesWith('distributor').flatMap((type) => [1, 2].map(() => place(type, {})));
    const houses = typesWith('consumer').flatMap((type) => [1, 2, 3, 4].map(() => place(type, { pop: below(9) })));
    const start = structuredClone([...rows.values()]);

    const repository = {
      findById: async (id) => rows.get(id),
      saveStocks: async (id, stocks) => rows.set(id, { ...rows.get(id), stocks: { ...rows.get(id).stocks, ...stocks } }),
      updateBuildingFields: async (id, fields) => rows.set(id, { ...rows.get(id), ...fields }),
    };
    let drawn = { prices: {}, funds: {}, cutOff: {}, order: {} };
    const draw = (table, key, make) => (key in drawn[table] ? drawn[table][key] : (drawn[table][key] = make()));
    const money = {
      fundsOf: async (id) => draw('funds', id, () => (below(3) === 0 ? below(400) : 100000)) / 100,
      isServiceCutOff: async ({ houseId, service }) => draw('cutOff', `${service} ${houseId}`, () => below(6) === 0),
    };
    const priceBook = { ensure: async () => {}, sellingPrice: (source, category) => draw('prices', `${category} ${source.id}`, () => 1 + below(90)) / 100 };
    const serviceQueue = {
      order: async (rule, asked) => {
        const ordered = [...asked].sort((a, b) => b.pop - a.pop || (a.id < b.id ? -1 : 1));
        drawn.order[rule] = ordered.map((house) => house.id);
        return ordered;
      },
    };
    const distribute = new DistributeResourceToConsumers(repository, money, priceBook, serviceQueue);
    const consume = new ConsumeResource(repository);

    const steps = [];
    const seen = new Set();
    for (let turn = 1; turn <= TURNS; turn += 1) {
      // Two passes a day, so that a day's shortfall is replaced; months of five days.
      const day = Math.ceil(turn / 2);
      const month = Math.floor((day - 1) / 5);
      const period = { turn: day, year: Math.floor(month / 12) + 1, monthIndex: month % 12, month: MONTH_IDS[month % 12], season: SEASONS[month % 12] };
      for (const id of distributors) {
        const row = rows.get(id);
        const changed = [];
        if (below(3) === 0) {
          const goods = [...new Set(rolesOf(row.type, 'distributor').filter((entry) => entry.consumption !== 'flag').flatMap((entry) => entry.categories))];
          const stocks = Object.fromEntries(goods.map((good) => [good, below(25)]));
          for (const entry of rolesOf(row.type, 'distributor')) if (entry.totalKey) stocks[entry.totalKey] = entry.categories.reduce((sum, good) => sum + (stocks[good] ?? 0), 0);
          // Some of it was already there for a while.
          const stockAges = Object.fromEntries(goods.map((good) => [good, [[Math.max(0, day - below(80)), below(10)]]]));
          rows.set(id, { ...row, stocks: { ...row.stocks, ...stocks }, stockAges });
          changed.push({ id, stocks, stockAges });
        }
        for (const entry of rolesOf(row.type, 'distributor')) {
          drawn = { prices: {}, funds: {}, cutOff: {}, order: {} };
          const consumerIds = houses.filter(() => below(3) !== 0);
          const category = entry.categories[0];
          const outcome = await distribute.execute({ sourceId: id, consumerRefs: consumerIds.map((instanceId) => ({ instanceId })), period, category });
          seen.add(outcome.reason ?? 'distributed');
          steps.push({
            kind: 'distribute', period, sourceId: id, category, consumerIds, changed: changed.splice(0), ...drawn,
            outcome: { reason: outcome.reason ?? null, transfers: outcome.transfers },
            after: structuredClone([id, ...consumerIds].map((each) => rows.get(each))),
          });
        }
      }
      for (const id of houses) {
        for (const entry of rolesOf(rows.get(id).type, 'consumer').filter((role) => role.consumption !== 'flag')) {
          if (below(3) !== 0) continue;
          const category = entry.categories[0];
          const outcome = await consume.execute({ buildingId: id, period, category });
          seen.add(outcome.reason ?? 'consumed');
          steps.push({ kind: 'consume', period, buildingId: id, category, outcome: { reason: outcome.reason ?? null }, after: [structuredClone(rows.get(id))] });
        }
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(['distributed', 'consumed', 'source_empty', 'nothing_distributed', 'already_consumed_this_period', 'no_population']));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ start, daysPerMonth: TimeManager.DAYS_PER_MONTH, steps }));
  });
});
