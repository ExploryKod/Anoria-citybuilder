import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ProduceResource } from '../../src/contexts/supply/application/commands/harvest/ProduceResource.js';
import { HubServing } from '../../src/contexts/supply/application/services/HubServing.js';
import { buildingCatalog } from '../../src/shared/building-catalog/buildingCatalog.js';
import { BUILDING_KIND_HOUSE, resolveBuildingKind } from '../../src/shared/building-identity/BuildingKind.js';
import { getResourceRoles } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { useDaysPerMonthForTests } from '../../src/config/events.js';
import { MONTH_IDS } from '../../src/shared/time/TimeCalendar.js';

/**
 * Some months of production played by the JS over every producer of the catalog, for the Rust core to play again (`anoria-rs/anoria-core/tests/harvest.rs`):
 * staffing, roads, deposits that run out, reservoirs that fill, recipes fed by a hub. HARVEST_OUT=<file> writes it, in about a second.
 */
const file = process.env.HARVEST_OUT;

const MONTHS = 30;
const DAYS = 5;
const SEASONS = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

const producers = () => Object.keys(buildingCatalog).filter((type) => getResourceRoles(type).some((role) => role.role === 'producer'));

/** The hubs, the deposits and every producer twice: one fully staffed, one short-handed or unroaded. */
function world() {
  const buildings = [];
  const place = (id, type, x, y, rest = {}) => buildings.push({ id, type, x, y, roadCount: 1, worker: 3, workerNeed: 3, firstHarvestYear: null, harvestWork: null, stocks: {}, ...rest });
  const inputs = [...new Set(producers().flatMap((type) => getResourceRoles(type)
    .flatMap((role) => [...(role.inputs ?? []), ...(role.cycle ?? []).flatMap((step) => step.inputs ?? [])]).map((input) => input.category)))];
  Object.keys(buildingCatalog).filter((type) => getResourceRoles(type).some((role) => role.role === 'hub')).forEach((type, index) => {
    // Part of the stock is told to come from the full producers, so their priorities share it; the rest is nobody's.
    const lots = Object.fromEntries(inputs.map((category) => [category, Object.fromEntries(
      producers().filter((maker) => getResourceRoles(maker).some((role) => role.role === 'producer' && role.categories.includes(category)))
        .map((maker, rank) => [`full-${maker}`, 4 + 3 * rank]),
    )]));
    place(`hub-${type}`, type, index, 2, { stocks: Object.fromEntries(inputs.map((category) => [category, 23])), lots });
  });
  Object.entries(buildingCatalog).filter(([, definition]) => definition.naturalResource || definition.deposits).forEach(([type, definition], index) => {
    for (let copy = 0; copy < 3; copy += 1) {
      place(`deposit-${type}-${copy}`, type, index, copy, { stocks: Object.fromEntries((definition.deposits ?? []).map((kind) => [kind, 25])) });
    }
  });
  producers().forEach((type, index) => {
    const isHouse = resolveBuildingKind(type) === BUILDING_KIND_HOUSE;
    place(`full-${type}`, type, index % 6, 4, isHouse ? { level: 1, pop: 6 } : {});
    place(`short-${type}`, type, index % 6, 5, { worker: index % 3, workerNeed: 3, roadCount: index % 4 === 0 ? 0 : 1, ...(isHouse ? { level: 1, pop: 6 } : {}) });
    // Nobody runs a business under a tent, nor in a house nobody lives in.
    if (isHouse) place(`short-tent-${type}`, type, index % 6, 6, { level: 0, pop: 6 });
    if (isHouse) place(`short-empty-${type}`, type, index % 6, 7, { level: 1, pop: 0 });
  });
  return buildings;
}

(file ? describe : describe.skip)('the harvest of the catalog', () => {
  test('writes what some months of production do', async () => {
    const rows = new Map(world().map((row) => [row.id, row]));
    const start = structuredClone([...rows.values()]);
    const purchases = [];
    const repository = {
      findById: async (id) => rows.get(id),
      findByResourceRole: async (role, category) => [...rows.values()].filter((row) => getResourceRoles(row.type).some((entry) => entry.role === role && entry.categories.includes(category))),
      listNaturalResources: async () => [...rows.values()],
      listAllBuildingRows: async () => [...rows.values()],
      saveStocks: async (id, stocks) => rows.set(id, { ...rows.get(id), stocks }),
      updateBuildingFields: async (id, fields) => rows.set(id, { ...rows.get(id), ...fields }),
    };
    // The hubs serve as in the game; only the price of a lot is made up.
    const hubServing = new HubServing(repository, { lotUnitPrice: async ({ lotKey }) => lotKey.length % 3 });
    const deals = new Set();
    const yields = { climate: 0.8137 };
    const command = new ProduceResource(repository, {
      removeBuilding: async ({ instanceId }) => rows.delete(instanceId),
      hubServing,
      dealGate: { isOpen: async (category) => deals.has(category) },
      recordInputPurchase: async ({ buyerId, hubId, category, quantity }) => purchases.push({ buyerId, hubId, category, quantity }),
      yieldFactors: { climate: async () => yields.climate },
    });
    for (const type of producers()) {
      for (const role of getResourceRoles(type)) if (role.requiresOpenDeal) for (const category of role.categories) deals.add(category);
    }

    const ids = [...rows.keys()].filter((id) => id.startsWith('full-') || id.startsWith('short-'));
    const months = [];
    useDaysPerMonthForTests(DAYS);
    // Every day of the months: a harvest counts the hands of each.
    for (let turn = 0; turn < MONTHS * DAYS; turn += 1) {
      const month = Math.floor(turn / DAYS);
      const calendar = { turn, year: Math.floor(month / 12) + 1, monthIndex: month % 12, month: MONTH_IDS[month % 12], season: SEASONS[month % 12] };
      hubServing.invalidateCache();
      for (const buildingId of ids) await command.execute({ buildingId, period: calendar });
      months.push({ calendar, rows: structuredClone([...rows.values()]), purchases: purchases.splice(0) });
    }
    expect(months.some((month) => month.purchases.length > 0)).toBe(true);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ start, daysPerMonth: DAYS, order: ids, deals: [...deals], yields, months }));
  });
});
