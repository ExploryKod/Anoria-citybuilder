import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { FeedFounders } from '../../src/contexts/supply/application/commands/FeedFounders.js';
import { getSuppliedCategories } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { FORAGER_POST, FOUNDER_POSTS } from '../../src/shared/population/FounderPostCatalog.js';
import { foundersWorkPercent } from '../../src/shared/population/FounderHungerPolicy.js';
import { SEASON_IDS } from '../../src/shared/time/TimeCalendar.js';
import { getFoundingCamp } from '../../src/shared/gameplay/foundingCamp.js';

/**
 * Drawn days of the founders fed by the JS, for the Rust core to feed them again (`anoria-rs/anoria-core/tests/founders.rs`). FOUNDERS_OUT=<file> writes them.
 */
const file = process.env.FOUNDERS_OUT;

function seeded(seed) {
  let state = seed;
  return (count) => {
    state = (state * 48271) % 2147483647;
    return state % count;
  };
}

(file ? describe : describe.skip)('the days of the founders', () => {
  test('writes what drawn days leave of the food and the hunger', async () => {
    const below = seeded(5);
    const { buildingType, founders } = getFoundingCamp();
    const ids = Array.from({ length: founders }, (_, at) => `founder-${at}`);
    const goods = getSuppliedCategories();
    const games = [];
    for (let game = 0; game < 40; game += 1) {
      const camp = { instanceId: 'camp', id: 'camp', type: buildingType, kind: 'house', level: 1, x: 8, y: 8, roads: 0, pop: founders, stocks: { food: 0 } };
      const nature = Array.from({ length: 1 + below(8) }, (_, at) => {
        const [type, kind] = [['Tree-Chene', 'game'], ['Tree-Fruit', 'fruit'], ['Bush-Berries', 'berries'], ['Water-Piece', 'fish']][below(4)];
        return { instanceId: `piece-${at}`, id: `piece-${at}`, type, category: 'nature', x: below(24), y: below(24), roads: 0, stocks: { [kind]: below(12) } };
      });
      const rows = new Map([camp, ...nature].map((row) => [row.instanceId, row]));
      const start = structuredClone([...rows.values()]);
      let foragers = 0;
      const canDie = below(2) === 0;
      const feed = new FeedFounders({
        buildings: {
          listAllBuildingRows: async () => structuredClone([...rows.values()]),
          listNatureItems: async () => structuredClone(nature.map(({ instanceId }) => rows.get(instanceId))),
          updateBuildingFields: async (id, fields) => { rows.set(id, { ...rows.get(id), ...fields }); },
          saveStocks: async (id, stocks) => { rows.set(id, { ...rows.get(id), stocks: { ...rows.get(id).stocks, ...stocks } }); },
        },
        foundersOf: async () => ids,
        countForagers: async () => foragers,
        canDie: () => canDie,
      });
      const daysPerMonth = [5, 10, 30][below(3)];
      const days = [];
      for (let day = 0; day < 60; day += 1) {
        if (day % 7 === 0) foragers = below(founders + 1);
        const [season, monthIndex] = [SEASON_IDS[Math.floor(day / 15)], day % 12];
        // A market delivers now and then.
        const delivered = below(9) === 0 ? { [goods[below(goods.length)]]: 1 + below(3) } : {};
        const { stocks } = rows.get('camp');
        for (const [good, units] of Object.entries(delivered)) rows.get('camp').stocks = { ...stocks, [good]: (stocks[good] ?? 0) + units, food: stocks.food + units };
        await feed.execute({ season, monthIndex, daysPerMonth });
        const after = rows.get('camp');
        days.push({
          season, monthIndex, foragers, delivered,
          table: after.foundersTable, consumption: after.lastConsumption, workPercent: foundersWorkPercent(after.foundersTable),
          food: after.stocks.food, wild: nature.map(({ instanceId }) => rows.get(instanceId).stocks),
        });
      }
      games.push({ start, canDie, daysPerMonth, days });
    }
    const all = games.flatMap((game) => game.days);
    expect(all.some((day) => Object.values(day.table.hunger).includes(30))).toBe(true);
    expect(all.some((day) => day.table.brought > 0 && day.workPercent < 100)).toBe(true);
    expect(all.some((day) => day.consumption.categoriesTaken.length > 0)).toBe(true);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ founders: ids, forager: FORAGER_POST, posts: Object.keys(FOUNDER_POSTS), games }));
  });
});
