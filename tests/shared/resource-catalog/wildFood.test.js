import { describe, test, expect } from '@jest/globals';
import { SEASON_IDS } from '../../../src/shared/time/TimeCalendar.js';
import { TimeManager } from '../../../src/shared/time/TimeManager.js';
import { WILD_FOODS } from '../../../src/shared/resource-catalog/WildFoodCatalog.js';
import { stocksAfterMonth, stocksStandingIn } from '../../../src/shared/resource-catalog/WildFoodPolicy.js';
import { propRecordSpec } from '../../../src/shared/editor-catalog/naturePropCatalog.js';
import { depositKindsOf } from '../../../src/shared/building-catalog/depositQueries.js';
import { createLandMonthlySystem } from '../../../src/contexts/supply/infrastructure/runtime/landMonthlySystem.js';
import { RunMonthlyWildFoodGrowth } from '../../../src/contexts/supply/application/commands/RunMonthlyWildFoodGrowth.js';

// Wild food comes back slowly in its seasons, never beyond what the piece holds; berries and fruit are lost in winter; wood never grows back.
const tree = propRecordSpec('nature-prop:tree_oak').stocks;
const bush = propRecordSpec('nature-prop:plant_bush').stocks;

/** Plays `years` years of months on one piece from its stocks in January; returns what it held at each month's opening. */
async function playYear(most, stocks) {
  const piece = { id: 'piece', stocks: { ...stocks }, maxStocks: most };
  const growth = new RunMonthlyWildFoodGrowth({ listNature: async () => [piece], saveStocks: async (_id, next) => { piece.stocks = next; } });
  const nothing = async () => {};
  const system = createLandMonthlySystem({
    land: { runMonthlyLandPurchases: nothing, runMonthlyForestGrowth: nothing, runMonthlyWildFoodGrowth: (seasons) => growth.execute(seasons) },
    getTimeInfo: (turn) => TimeManager.getTimeInfo(turn),
  });
  const opened = [{ ...piece.stocks }];
  for (let turn = 0; turn < TimeManager.DAYS_PER_MONTH * 12; turn += 1) {
    await system(null, { time: turn });
    if ((turn + 1) % TimeManager.DAYS_PER_MONTH === 0) opened.push({ ...piece.stocks });
  }
  return opened;
}

describe('wild food', () => {
  test('a hunted-out tree has all its game back within a year, not before; its wood does not move', async () => {
    const months = await playYear(tree, { wood: 40, game: 0 });
    expect(months[2].game).toBe(0); // the winter brings nothing back
    expect(months[5].game).toBeGreaterThan(0);
    expect(months[5].game).toBeLessThan(tree.game);
    expect(months[12]).toEqual({ wood: 40, game: tree.game });
  });

  test('berries: none in winter, all there at the end of the summer, lost again when the winter comes', async () => {
    const months = await playYear(bush, stocksStandingIn(bush, 'winter'));
    expect(months[0].berries).toBe(0);
    expect(months[8].berries).toBe(bush.berries);
    expect(months[11].berries).toBe(0);
  });

  test('a piece that does not say what it has left is refused, not counted as empty', () => {
    expect(() => stocksAfterMonth({ stocks: { wood: 100 }, most: tree, season: 'spring', nextSeason: 'spring' })).toThrow(/how much it has left/);
  });

  test('every wild food names seasons of the calendar and lives on some piece of nature, whose type holds it', () => {
    const pieces = ['nature-prop:tree_oak', 'nature-prop:tree_small', 'nature-prop:plant_bush', 'nature:ground_riverStraight'].map(propRecordSpec);
    for (const [kind, food] of Object.entries(WILD_FOODS)) {
      for (const season of [...food.gatheredIn, ...food.growsIn]) expect(SEASON_IDS).toContain(season);
      const holder = pieces.find(({ stocks }) => stocks[kind] > 0);
      expect({ kind, held: depositKindsOf(holder?.type).includes(kind) }).toEqual({ kind, held: true });
    }
  });
});
