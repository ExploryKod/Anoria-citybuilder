import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { HubServing } from '../../src/contexts/supply/application/services/HubServing.js';
import { buildingCatalog } from '../../src/shared/building-catalog/buildingCatalog.js';
import { getResourceRoles } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { listClientTypes } from '../../src/shared/building-catalog/clientQueries.js';
import { TRADE_CATALOG } from '../../src/shared/trade-catalog/TradeCatalog.js';

/**
 * A few thousand drawn operations on hubs (deliveries, demands, takes, moves) played by the JS, for the Rust core to play again
 * (`anoria-rs/anoria-core/tests/serving.rs`). The draw is seeded: the same scenario every time. SERVING_OUT=<file> writes it.
 */
const file = process.env.SERVING_OUT;

const OPERATIONS = 6000;

function seeded(seed) {
  let state = seed;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return state;
  };
  const below = (count) => next() % count;
  return { below, pick: (list) => list[below(list.length)], some: (list) => list.filter(() => below(3) === 0) };
}

const typesWith = (role, category) => Object.keys(buildingCatalog)
  .filter((type) => getResourceRoles(type).some((entry) => entry.role === role && entry.categories.includes(category)));

const externalClients = (category) => TRADE_CATALOG.filter((entry) => entry.wants.some((want) => want.merchantGood === category))
  .map((entry) => ({ id: `city:${entry.cityId}`, type: 'TradeCity' }));

function scenario(random) {
  const goods = [...new Set(Object.keys(buildingCatalog).flatMap((type) => getResourceRoles(type).flatMap((entry) => entry.categories)))]
    .filter((good) => typesWith('hub', good).length > 0 && typesWith('producer', good).length > 0 && (listClientTypes([good]).length > 0 || externalClients(good).length > 0))
    .sort();
  const rows = new Map();
  const place = (type) => {
    for (const copy of [1, 2]) rows.set(`${type}#${copy}`, { id: `${type}#${copy}`, type, x: 0, y: 0, roadCount: 1, worker: 1, workerNeed: 1, stocks: {} });
    return [`${type}#1`, `${type}#2`];
  };
  const parts = goods.map((good) => ({
    good,
    hubs: typesWith('hub', good).flatMap(place),
    producers: typesWith('producer', good).flatMap(place),
    clients: [...listClientTypes([good]).flatMap(place), ...externalClients(good).map((client) => client.id)],
  }));
  for (const { good, producers, clients } of parts) {
    for (const id of producers) {
      if (random.below(4) === 0) continue;
      // A producer can be restricted only to a building type that buys the good.
      const only = [undefined, listClientTypes([good]).length > 0 ? true : undefined, false][random.below(3)];
      const saved = { order: [...random.some(clients).reverse(), 'gone'], disabled: random.some(clients) };
      if (only !== undefined) saved.clientsOnly = only;
      if (only === true) saved.onlyClientType = random.pick(listClientTypes([good]));
      const row = rows.get(id);
      row.clientPriorityByGood = { ...row.clientPriorityByGood, [good]: saved };
    }
  }
  return { rows, parts };
}

(file ? describe : describe.skip)('how the hubs serve', () => {
  test('writes what drawn operations do', async () => {
    const random = seeded(7);
    const { rows, parts } = scenario(random);
    const start = structuredClone([...rows.values()]);
    const prices = {};
    const hubServing = new HubServing({
      findById: async (id) => rows.get(id),
      listAllBuildingRows: async () => [...rows.values()],
      updateBuildingFields: async (id, fields) => rows.set(id, { ...rows.get(id), ...fields }),
    }, {
      listExternalClients: externalClients,
      // Few distinct prices, so that lots often cost the same; one in five cannot be told.
      lotUnitPrice: async ({ lotKey, category }) => {
        const key = `${category} ${lotKey}`;
        if (!(key in prices)) prices[key] = random.below(5) === 0 ? null : (1 + random.below(4)) / 4;
        return prices[key];
      },
    });
    const stock = (id, good) => rows.get(id).stocks[good] ?? 0;
    const setStock = (id, good, amount) => rows.set(id, { ...rows.get(id), stocks: { ...rows.get(id).stocks, [good]: amount } });

    const operations = [];
    let turn = 1;
    let served = 0;
    for (let index = 0; index < OPERATIONS; index += 1) {
      if (random.below(40) === 0) turn += 1 + (random.below(5) === 0 ? 1 : 0);
      const { good, hubs, producers, clients } = random.pick(parts);
      const hubId = random.pick(hubs);
      const operation = { kind: random.pick(['deposit', 'demand', 'take', 'take', 'take', 'available', 'move', 'spoil']), hubId, good, turn };
      if (operation.kind === 'deposit') {
        operation.other = random.pick(producers);
        operation.amount = 1 + random.below(30);
        setStock(hubId, good, stock(hubId, good) + operation.amount);
        await hubServing.deposit({ hubId, category: good, producerId: operation.other, amount: operation.amount, stockAfter: stock(hubId, good) });
      } else if (operation.kind === 'demand') {
        operation.other = random.pick(clients);
        operation.amount = random.below(20);
        operation.served = random.below(operation.amount + 1);
        await hubServing.recordDemand({ hubId, category: good, client: operation.other, turn, wanted: operation.amount, served: operation.served });
      } else if (operation.kind === 'take') {
        operation.other = random.pick(clients);
        operation.amount = random.below(25);
        operation.takes = await hubServing.take({ hubId, category: good, client: operation.other, amount: operation.amount, turn });
        const taken = operation.takes.reduce((sum, take) => sum + take.amount, 0);
        served += taken;
        setStock(hubId, good, stock(hubId, good) - taken);
      } else if (operation.kind === 'available') {
        operation.other = random.pick(clients);
        operation.amount = await hubServing.availableTo(rows.get(hubId), good, operation.other, turn);
      } else if (operation.kind === 'move') {
        operation.other = random.pick(hubs.filter((id) => id !== hubId));
        operation.amount = Math.min(random.below(25), stock(hubId, good));
        operation.takes = await hubServing.moveLots({ fromId: hubId, toId: operation.other, category: good, amount: operation.amount });
        const moved = operation.takes.reduce((sum, take) => sum + take.amount, 0);
        setStock(hubId, good, stock(hubId, good) - moved);
        setStock(operation.other, good, stock(operation.other, good) + moved);
      } else {
        // The stock changes without the lots being told (a cheat, rot).
        operation.amount = random.below(40);
        setStock(hubId, good, operation.amount);
      }
      operation.after = [hubId, operation.kind === 'move' ? operation.other : null].filter(Boolean).map((id) => structuredClone(rows.get(id)));
      operations.push(operation);
      hubServing.invalidateCache();
    }
    expect(served).toBeGreaterThan(0);
    mkdirSync(dirname(file), { recursive: true });
    const external = Object.fromEntries(parts.map(({ good }) => [good, externalClients(good).map((client) => client.id)]));
    writeFileSync(file, JSON.stringify({ start, prices, external, operations }));
  });
});
