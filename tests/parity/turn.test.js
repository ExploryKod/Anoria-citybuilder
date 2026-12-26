import { describe, test, expect, jest } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createSupplyContext } from './turnCycle.js';
import { hubLinesOf } from '../../src/contexts/supply/domain/policies/HubStorageOrdersPolicy.js';
import { buildingCatalog } from '../../src/shared/building-catalog/buildingCatalog.js';
import { getResourceRoles, getSuppliedCategories, listQuantityConsumerNeeds } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { depositKindsOf } from '../../src/shared/building-catalog/depositQueries.js';
import { getMaxStockForBuilding } from '../../src/contexts/supply/domain/policies/ResourceRolePolicy.js';
import { TRADE_CATALOG } from '../../src/shared/trade-catalog/TradeCatalog.js';
import { MONTH_IDS } from '../../src/shared/time/TimeCalendar.js';
import { BUILDING_KIND_HOUSE, resolveBuildingKind } from '../../src/shared/building-identity/BuildingKind.js';
import { useDaysPerMonthForTests } from '../../src/config/events.js';

/**
 * Whole supply turns of a drawn city played by the JS, with buildings demolished and placed between them, for the Rust core to play again
 * (`anoria-rs/anoria-core/tests/turn.rs`). TURN_OUT=<file> writes it. What the rest of the game tells (prices, money, climate, open deals) is
 * drawn from a hash both sides compute.
 */
const file = process.env.TURN_OUT;

const TURNS = 300;
const DAYS = 5;
const SEASONS = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

const types = Object.keys(buildingCatalog);
const has = (type, role) => getResourceRoles(type).some((entry) => entry.role === role);

function seeded(seed) {
  let state = seed;
  return (count) => {
    state = (state * 48271) % 2147483647;
    return state % count;
  };
}

const hash = (text) => [...text].reduce((value, char) => (value * 31 + char.charCodeAt(0)) % 1000003, 0);

(file ? describe : describe.skip)('a whole turn of supply', () => {
  test('writes what drawn turns do', async () => {
    useDaysPerMonthForTests(DAYS);
    const warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const failed = jest.spyOn(console, 'error');
    const below = seeded(4);
    const rows = new Map();
    const taken = new Set();
    let next = 0;
    const place = (type, rest = {}) => {
      next += 1;
      const id = `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`;
      let x;
      let y;
      do {
        x = below(18);
        y = below(18);
      } while (taken.has(`${x} ${y}`));
      taken.add(`${x} ${y}`);
      const row = { id, type, x, y, roadCount: below(12) === 0 ? 0 : 1, worker: below(12) === 0 ? 0 : 1 + below(2), workerNeed: 2, firstHarvestYear: null, harvestWork: null, stocks: {}, pop: below(9), ...(resolveBuildingKind(type) === BUILDING_KIND_HOUSE ? { level: x % 9 === 4 ? 0 : 1 } : {}), ...rest };
      const max = getMaxStockForBuilding(type);
      if (Number.isFinite(max) && max > 0) row.maxStock = max;
      const goods = getResourceRoles(type).filter((entry) => entry.role === 'hub').flatMap((entry) => entry.categories);
      const orders = {};
      for (const good of goods) {
        if (below(4) === 0) orders[good] = { mode: ['accept', 'refuse', 'fetch', 'empty'][below(4)], maxPercent: 10 * (1 + below(10)) };
      }
      if (goods.length > 0) {
        row.hubStorageOrders = orders;
        row.hubStoragePriority = below(2) === 0 ? [] : hubLinesOf(type).map((line) => line.id).filter(() => below(4) === 0).reverse();
      }
      for (const kind of depositKindsOf(type)) row.stocks[kind] = 1 + below(60);
      rows.set(id, row);
      return id;
    };
    const nature = types.filter((type) => depositKindsOf(type).length > 0);
    for (let each = 0; each < 90; each += 1) place(nature[each % nature.length]);
    for (const type of types) {
      if (nature.includes(type)) continue;
      const copies = has(type, 'hub') ? 2 : has(type, 'consumer') && !has(type, 'distributor') ? 3 : getResourceRoles(type).length > 0 ? 2 : 0;
      for (let each = 0; each < copies; each += 1) place(type);
    }

    let now = 0;
    const price = (category, id) => (1 + (hash(`p ${category} ${id} ${now}`) % 90)) / 100;
    const money = {
      fundsOf: async (id) => (hash(`f ${id} ${now}`) % 3 === 0 ? (hash(`m ${id} ${now}`) % 400) / 100 : 1000),
      isServiceCutOff: async ({ houseId, service }) => hash(`c ${service} ${houseId} ${now}`) % 6 === 0,
    };
    const priceBook = { ensure: async () => {}, sellingPrice: (source, category) => price(category, source.id) };
    const purchasingPower = async ({ buyerId }) => (hash(`b ${buyerId} ${now}`) % 4 === 0 ? (hash(`m ${buyerId} ${now}`) % 150) / 100 : 100000);
    const serviceQueue = { order: async (rule, asked) => [...asked].sort((a, b) => b.pop - a.pop || (a.id < b.id ? -1 : 1)) };
    let events = [];
    const centimes = (transfers) => transfers.map((t) => ({ ...t, unitPrice: t.unitPrice === undefined || t.unitPrice === null ? null : Math.round(t.unitPrice * 100) }));
    const needs = listQuantityConsumerNeeds();
    const supply = createSupplyContext({ rows, money, priceBook, purchasingPower, serviceQueue, hash, price, turn: () => now, events: () => events, centimes, needs });

    const snapshot = new Map();
    const changes = () => {
      const changed = [];
      for (const [id, row] of rows) {
        const text = JSON.stringify(row);
        if (snapshot.get(id) !== text) {
          snapshot.set(id, text);
          changed.push(JSON.parse(text));
        }
      }
      const removed = [...snapshot.keys()].filter((id) => !rows.has(id));
      for (const id of removed) snapshot.delete(id);
      return { changed, removed };
    };
    const start = changes().changed;
    const steps = [];
    const seen = new Set();
    const pick = (matching) => {
      const found = [...rows.values()].filter(matching);
      return found.length === 0 ? null : found[below(found.length)];
    };
    const dealGoods = new Set(TRADE_CATALOG.flatMap((entry) => [...entry.wants, ...entry.offers].map((line) => line.merchantGood).filter(Boolean)));

    for (let turn = 1; turn <= TURNS; turn += 1) {
      now = turn;
      if (turn % 4 === 0) {
        const kind = ['distributor', 'hub', 'merchant', 'order'][(turn / 4) % 4];
        if (kind === 'distributor') {
          const gone = pick((row) => has(row.type, 'distributor'));
          await supply.detachDistributorFromHub.execute({ distributorId: gone.id });
          rows.delete(gone.id);
          const id = place(gone.type);
          const row = structuredClone(rows.get(id));
          await supply.assignDistributorToHub.execute({ distributorId: id, distributorType: row.type, x: row.x, y: row.y });
          steps.push({ kind: 'distributor', gone: gone.id, placed: row, ...changes() });
        } else if (kind === 'hub') {
          const gone = pick((row) => (row.linkedDistributors?.length ?? 0) > 0) ?? pick((row) => has(row.type, 'hub'));
          const dependents = (await supply.cascadeDestroyHubDistributors.findDependents({ hubId: gone.id })).map((each) => each.distributorId);
          await supply.cascadeDestroyHubDistributors.execute({
            hubId: gone.id,
            city: null,
            bulldozeBuildingAtTile: async ({ x, y }) => [...rows.values()].filter((row) => row.x === x && row.y === y).forEach((row) => rows.delete(row.id)),
          });
          rows.delete(gone.id);
          const id = place(gone.type);
          const row = structuredClone(rows.get(id));
          await supply.assignDistributorToHub.linkWaitingDistributors({ hubId: id });
          if (dependents.length > 0) seen.add('cascade');
          steps.push({ kind: 'hub', gone: gone.id, dependents, placed: row, ...changes() });
        } else if (kind === 'merchant') {
          const houses = new Set([...rows.values()].flatMap((hub) => Object.entries(hub.lots ?? {}).filter(([good]) => dealGoods.has(good)).flatMap(([, lots]) => Object.keys(lots).map((key) => key.split('|')[0]))));
          const gone = pick((row) => houses.has(row.id));
          if (gone) {
            const count = await supply.discardMerchantDeals.count({ houseId: gone.id });
            await supply.discardMerchantDeals.execute({ houseId: gone.id });
            rows.delete(gone.id);
            const row = structuredClone(rows.get(place(gone.type)));
            if (count > 0) seen.add('deals');
            steps.push({ kind: 'merchant', gone: gone.id, count, dealGoods: [...dealGoods], placed: row, ...changes() });
          }
        } else {
          const hub = pick((row) => has(row.type, 'hub'));
          const goods = getResourceRoles(hub.type).filter((entry) => entry.role === 'hub').flatMap((entry) => entry.categories);
          const good = goods[below(goods.length)];
          hub.hubStorageOrders = { ...hub.hubStorageOrders, [good]: { mode: 'empty', maxPercent: 30 } };
          const others = [...rows.values()].filter((row) => row.type === hub.type && row.id !== hub.id);
          const held = goods.filter((one) => (hub.stocks[one] ?? 0) > 0);
          hub.hubTransfers = held.flatMap((one) => others.map((other) => ({ good: one, toId: other.id, units: 1 + below(50), state: 'moving' })));
          steps.push({ kind: 'order', hubId: hub.id, good, transfers: hub.hubTransfers, ...changes() });
        }
      }

      const month = Math.floor(turn / DAYS);
      const period = { turn, year: Math.floor(month / 12) + 1, monthIndex: month % 12, dayInMonth: (turn % DAYS) + 1, month: MONTH_IDS[month % 12], season: SEASONS[month % 12] };
      events = [];
      await supply.run(period);
      events.forEach((event) => seen.add(event.type));
      for (const row of rows.values()) {
        if (row.transferRefusal) seen.add('refusal');
        if (row.lastFailedSale) seen.add('failedSale');
        for (const { state } of row.hubTransfers ?? []) if (state !== 'moving') seen.add(state === 'blocked' ? 'transferBlocked' : 'transferUnpaid');
        Object.values(row.hubEmptying ?? {}).forEach((state) => seen.add(state));
      }
      steps.push({ kind: 'turn', period, events, ...changes() });
    }
    expect(failed).not.toHaveBeenCalled();
    const awaited = ['spoiled', 'input', 'collected', 'restocked', 'delivered', 'consumed', 'refusal', 'failedSale', 'moving', 'transferBlocked', 'transferUnpaid', 'hubSale', 'cascade', 'deals'];
    expect(awaited.filter((what) => !seen.has(what))).toEqual([]);
    warned.mockRestore();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        start,
        daysPerMonth: DAYS,
        reachCategories: getSuppliedCategories(),
        needs: needs.map((need) => need.categories),
        externalClients: Object.fromEntries(
          [...dealGoods].map((good) => [good, TRADE_CATALOG.filter((entry) => entry.wants.some((want) => want.merchantGood === good)).map((entry) => `city:${entry.cityId}`)]),
        ),
        steps,
      }),
    );
  }, 120000);
});
