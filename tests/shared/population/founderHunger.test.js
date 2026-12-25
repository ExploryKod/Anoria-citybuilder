import { describe, expect, test } from '@jest/globals';
import { FORAGER_DAILY_PORTIONS, HUNGER_STAGES, PORTIONS_PER_MEAL, STARVATION_DAYS } from '../../../src/shared/population/FounderHungerCatalog.js';
import { foundersConsumption, foundersDay, foundersWorkPercent } from '../../../src/shared/population/FounderHungerPolicy.js';

const founders = ['a', 'b', 'c'];
const tableOf = (days) => ({ reserve: 0, onTheWay: 0, marketMeals: 0, brought: 0, hunger: Object.fromEntries(founders.map((id, at) => [id, days[at]])) });
const day = (table, foragers, wildBaskets, marketBaskets, canDie = true) => foundersDay({ table, founders, foragers, wildBaskets, marketBaskets, mealsPerBasket: 5, canDie });
const daysOf = ({ table }) => Object.values(table.hunger);

// The same cases as the unit test of anoria-rs/anoria-core/src/founders.rs.
describe('a day of the founders', () => {
  test('a well-fed forager feeds the camp, and what is left is kept', () => {
    const { table, gathered } = day(null, 1, 9, 0);
    expect(table).toMatchObject({ brought: 440, reserve: 140, onTheWay: 60 });
    expect(gathered).toBe(1);
  });

  test('a starving forager still brings food back, a quarter of it, and the hungriest eats first', () => {
    const starving = day(tableOf([15, 16, 20]), 1, 9, 0);
    expect(starving.table.brought).toBe(110);
    expect(daysOf(starving)).toEqual([16, 17, 17]);
  });

  test('without a reserve they eat what the market delivered', () => {
    const { table, opened } = day(tableOf([3, 0, 0]), 0, 9, 1);
    expect(opened).toBe(1);
    expect(table.marketMeals).toBe(2);
    expect(Object.values(table.hunger)).toEqual([0, 0, 0]);
  });

  test('one dies after the days the catalog gives, where the game can be lost; elsewhere he can still be saved', () => {
    expect(daysOf(day(tableOf([29, 30, 4]), 0, 0, 0))).toEqual([30, 30, 5]);
    expect(daysOf(day(tableOf([30, 0, 0]), 0, 0, 1))[0]).toBe(STARVATION_DAYS);
    expect(daysOf(day(tableOf([30, 0, 0]), 0, 0, 1, false))[0]).toBe(27);
  });

  test('the camp can always recover: as many starving foragers as mouths bring more than they eat', () => {
    expect((FORAGER_DAILY_PORTIONS * HUNGER_STAGES.at(-1).workPercent) / 100).toBeGreaterThan(PORTIONS_PER_MEAL);
  });

  test('their work and their house\'s hunger are read from the days each went without a meal', () => {
    expect(foundersWorkPercent(null)).toBe(100);
    expect(foundersWorkPercent(tableOf([2, 3, 15]))).toBe(58);
    expect(foundersConsumption({ table: tableOf([2, 3, 15]), monthIndex: 4, takenByCategory: {} })).toMatchObject({ month: 4, demand: 3, totalUnfed: 2 });
  });
});
