import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { FeedHouses } from '../../src/contexts/supply/application/commands/FeedHouses.js';
import { getResourceRoles } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { EXPEDITION_MAX_GROUPS } from '../../src/shared/population/ImmigrationCatalog.js';
import { EXPLORER_POST, FORAGER_POST, FOUNDER_POSTS } from '../../src/shared/population/FounderPostCatalog.js';
import { workPercentOf, portionsIn } from '../../src/shared/population/HouseMealPolicy.js';
import { SEASON_IDS } from '../../src/shared/time/TimeCalendar.js';
import { getFoundingCamp } from '../../src/shared/gameplay/foundingCamp.js';

/**
 * Drawn days of the founders and two houses around them fed by the JS, for the Rust core to feed them again (`anoria-rs/anoria-core/tests/founders.rs`). FOUNDERS_OUT=<file> writes
 * them.
 */
const file = process.env.FOUNDERS_OUT;

function seeded(seed) {
  let state = seed;
  return (count) => {
    state = (state * 48271) % 2147483647;
    return state % count;
  };
}

(file ? describe : describe.skip)('the days of the houses', () => {
  test('writes what drawn days leave of the food and the hunger', async () => {
    const below = seeded(5);
    const { buildingType, founders } = getFoundingCamp();
    const HOUSES = ['camp', 'house-1', 'house-2'];
    const people = Object.fromEntries(HOUSES.map((house) => [house, Array.from({ length: founders }, (_, at) => `${house}-${at}`)]));
    const goods = getResourceRoles(buildingType).find((entry) => entry.mealByMeal).categories;
    const games = [];
    for (let game = 0; game < 30; game += 1) {
      const homes = HOUSES.map((id, at) => ({ instanceId: id, id, type: at === 0 ? buildingType : 'House-Red', kind: 'house', level: 1, x: 6 + 4 * at, y: 8, roads: 0, pop: founders, stocks: { food: 0 } }));
      const nature = Array.from({ length: 1 + below(12) }, (_, at) => {
        const [type, kind] = [['Tree-Chene', 'game'], ['Tree-Fruit', 'fruit'], ['Bush-Berries', 'berries'], ['Water-Piece', 'fish']][below(4)];
        return { instanceId: `piece-${at}`, id: `piece-${at}`, type, category: 'nature', x: below(24), y: below(24), roads: 0, stocks: { [kind]: below(12) } };
      });
      const rows = new Map([...homes, ...nature].map((row) => [row.instanceId, row]));
      const start = structuredClone([...rows.values()]);
      let foragers = [0, 0, 0];
      let explorers = [0, 0, 0];
      const canDie = below(2) === 0;
      const feed = new FeedHouses({
        buildings: {
          listAllBuildingRows: async () => structuredClone([...rows.values()]),
          listNatureItems: async () => structuredClone(nature.map(({ instanceId }) => rows.get(instanceId))),
          updateBuildingFields: async (id, fields) => { rows.set(id, { ...rows.get(id), ...fields }); },
          saveStocks: async (id, stocks) => { rows.set(id, { ...rows.get(id), stocks: { ...rows.get(id).stocks, ...stocks } }); },
        },
        citizensByHouse: async () => new Map(HOUSES.map((house) => [house, people[house].map((id) => ({ id }))])),
        foragersByHouse: async () => new Map(HOUSES.map((house, at) => [house, foragers[at]])),
        // Those ready to leave: the founder on a journey holds the only post of the camp.
        explorersByHouse: async () => new Map(HOUSES.map((house, at) => [house, at === 0 && rows.get(house).expedition ? 0 : explorers[at]])),
        foundersCanDie: () => canDie,
      });
      const daysPerMonth = [5, 10, 30][below(3)];
      const days = [];
      for (let day = 0; day < 60; day += 1) {
        if (day % 7 === 0) {
          foragers = HOUSES.map(() => below(founders + 1));
          explorers = HOUSES.map(() => below(2));
          HOUSES.forEach((house) => {
            const away = below(3) === 0 ? people[house][below(founders)] : null;
            rows.get(house).expedition = away && { citizenId: away, cityId: 'somewhere', left: day, reaches: day + 1, back: day + 6, groups: 3, visited: 0, found: 0 };
          });
          // The founders' plan fills both posts: together they are no more than the founders.
          if (explorers[0] > 0 || rows.get('camp').expedition) foragers[0] = Math.min(foragers[0], founders - 1);
        }
        const [season, monthNumber] = [SEASON_IDS[Math.floor(day / 15)], Math.floor(day / daysPerMonth) + 1];
        // A market delivers now and then.
        const delivered = HOUSES.map(() => (below(9) === 0 ? { [goods[below(goods.length)]]: 1 + below(3) } : {}));
        HOUSES.forEach((house, at) => {
          for (const [good, units] of Object.entries(delivered[at])) {
            const { stocks } = rows.get(house);
            rows.get(house).stocks = { ...stocks, [good]: (stocks[good] ?? 0) + units, food: stocks.food + units };
          }
        });
        await feed.execute({ season, monthNumber, turn: day, daysPerMonth });
        days.push({
          season, monthNumber, turn: day, foragers, explorers, delivered,
          houses: HOUSES.map((house) => {
            const after = rows.get(house);
            return {
              expedition: after.expedition,
              // What an explorer leaving that day would take along.
              provisions: FeedHouses.provisionsOf({ house: after, turn: day, daysPerMonth, groups: EXPEDITION_MAX_GROUPS, staying: founders - 1 }),
 table: after.mealTable, consumption: after.lastConsumption, workPercent: workPercentOf(after.mealTable), food: after.stocks.food };
          }),
          wild: nature.map(({ instanceId }) => rows.get(instanceId).stocks),
        });
      }
      games.push({ start, canDie, daysPerMonth, days });
    }
    const all = games.flatMap((game) => game.days).flatMap((day) => day.houses);
    expect(all.some((house) => Object.values(house.table.hunger).includes(30))).toBe(true);
    expect(all.some((house) => portionsIn(house.table.brought) > 0 && house.workPercent < 100)).toBe(true);
    expect(all.some((house) => house.consumption.categoriesTaken.length > 1)).toBe(true);
    expect(all.some((house) => house.provisions === null)).toBe(true);
    expect(all.some((house) => house.provisions !== null && house.provisions.fields.stocks.food < house.food)).toBe(true);
    for (let groups = 1; groups <= EXPEDITION_MAX_GROUPS; groups += 1) expect(all.some((house) => house.provisions?.groups === groups)).toBe(true);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ people, forager: FORAGER_POST, explorer: EXPLORER_POST, posts: Object.keys(FOUNDER_POSTS), games }));
  });
});
