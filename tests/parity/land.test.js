import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { RunMonthlyLandPurchases } from '../../src/contexts/supply/application/commands/RunMonthlyLandPurchases.js';
import { RunMonthlyForestGrowth } from '../../src/contexts/supply/application/commands/RunMonthlyForestGrowth.js';
import { getResourceRoles } from '../../src/contexts/supply/domain/policies/ResourceRolePolicy.js';
import { buildingCatalog } from '../../src/shared/building-catalog/buildingCatalog.js';
import { depositKindsOf } from '../../src/shared/building-catalog/depositQueries.js';
import { propRecordSpec, PLANTATION_PROP_IDS } from '../../src/shared/editor-catalog/naturePropCatalog.js';

/**
 * Some years of land purchases and forest growth played by the JS, the trees being gathered from between the months, for the Rust core to play
 * again (`anoria-rs/anoria-core/tests/land.rs`). LAND_OUT=<file> writes it.
 */
const file = process.env.LAND_OUT;

const MONTHS = 120;

function seeded(seed) {
  let state = seed;
  return (count) => {
    state = (state * 48271) % 2147483647;
    return state % count;
  };
}

(file ? describe : describe.skip)('the land of the month', () => {
  test('writes what drawn months do', async () => {
    const below = seeded(7);
    const rows = new Map();
    let next = 0;
    const newId = () => `00000000-0000-4000-8000-${String((next += 1)).padStart(12, '0')}`;
    const buyerTypes = Object.keys(buildingCatalog).filter((type) => buildingCatalog[type].landPurchase);
    for (const type of buyerTypes) {
      for (let each = 0; each < 3; each += 1) {
        const id = newId();
        rows.set(id, { id, type, x: 4 + below(16), y: 4 + below(16), roadCount: 1, stocks: {} });
      }
    }
    // A plot per tile of a patch of forest, some tiles left out.
    let plots = [];
    for (let x = 0; x < 24; x += 3) {
      for (let y = 0; y < 24; y += 2) {
        if (below(4) !== 0) plots.push({ x: x + 1, y, use: 'forest', owner: null, crop: null, groundY: below(3) / 4 });
      }
    }
    const taken = new Set([...rows.values()].map((row) => `${row.x} ${row.y}`));
    plots = plots.filter((plot) => !taken.has(`${plot.x} ${plot.y}`));
    const start = structuredClone({ rows: [...rows.values()], plots });

    let sales = {};
    let created = [];
    let pieces = [];
    const purchases = new RunMonthlyLandPurchases({
      // As createLandContext.js composes it
      listBuyers: async () => [...rows.values()]
        .filter((row) => buildingCatalog[row.type]?.landPurchase)
        .map((row) => {
          const { landPurchase, displayName } = buildingCatalog[row.type];
          const source = getResourceRoles(row.type).find((entry) => entry.role === 'producer' && entry.source?.resource === landPurchase.resource).source;
          return { id: row.id, type: row.type, x: row.x, y: row.y, name: displayName, landPurchase, resource: landPurchase.resource, range: source.range };
        }),
      listNaturalResources: async () => structuredClone([...rows.values()].filter((row) => depositKindsOf(row.type).length > 0)),
      listPlots: async () => structuredClone(plots),
      savePlots: async (saved) => { plots = structuredClone(saved); },
      priceOf: async () => 10,
      sellLand: async ({ buyerId }) => {
        sales[buyerId] = below(3) !== 0;
        return { sold: sales[buyerId] };
      },
      onPlotsChanged: () => {},
    });
    const growth = new RunMonthlyForestGrowth({
      listPlots: async () => structuredClone(plots),
      savePlots: async (saved) => { plots = structuredClone(saved); },
      findRecordAt: async (x, y) => structuredClone([...rows.values()].find((row) => row.planted && row.x === x && row.y === y) ?? null),
      createRecord: async ({ x, y, prop, stocks, groundY }) => {
        const id = newId();
        rows.set(id, { id, type: propRecordSpec(prop).type, x, y, roadCount: 0, stocks: { ...stocks }, planted: true });
        created.push(id);
        pieces.push({ id, prop, groundY });
      },
      changeRecord: async (id, { prop, stocks }) => {
        rows.set(id, { ...rows.get(id), type: propRecordSpec(prop).type, stocks: { ...stocks } });
        pieces.push({ id, prop, groundY: plots.find((plot) => plot.x === rows.get(id).x && plot.y === rows.get(id).y).groundY });
      },
      resourceOf: async (id) => (rows.has(id) ? (buildingCatalog[rows.get(id).type]?.landPurchase?.resource ?? null) : null),
    });

    const steps = [];
    const seen = new Set();
    for (let month = 12; month < 12 + MONTHS; month += 1) {
      // Trees are gathered from, some to the end; a buyer is demolished now and then.
      const gathered = [];
      for (const row of [...rows.values()]) {
        if (!row.planted || !(row.stocks.wood > 0) || below(8) !== 0) continue;
        const left = below(3) === 0 ? 0 : below(row.stocks.wood);
        if (left === 0) rows.delete(row.id);
        else rows.set(row.id, { ...row, stocks: { wood: left } });
        gathered.push({ id: row.id, left });
      }
      let demolished = null;
      if (month % 40 === 0) {
        demolished = [...rows.values()].find((row) => buildingCatalog[row.type]?.landPurchase).id;
        rows.delete(demolished);
      }
      sales = {};
      created = [];
      pieces = [];
      const time = { year: Math.floor(month / 12), monthIndex: month % 12 };
      await purchases.execute({ time: month, label: '' });
      await growth.execute(time);
      plots.forEach((plot) => plot.crop && seen.add(plot.crop.stage));
      steps.push({ time, gathered, demolished, sales, created, pieces, after: structuredClone({ rows: [...rows.values()], plots }) });
    }
    expect([...seen]).toEqual(expect.arrayContaining(['plant', 'tree', 'treeHigh', 'fallow']));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ start, recordTypes: Object.fromEntries(Object.values(PLANTATION_PROP_IDS).map((prop) => [prop, propRecordSpec(prop).type])), steps }),
    );
  });
});
