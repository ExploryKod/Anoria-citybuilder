import { describe, expect, test } from '@jest/globals';
import { FORAGER_DAILY_PORTIONS, FORAGING_MIN_WORK_PERCENT, PORTIONS_PER_MEAL, STARVATION_DAYS } from '../../../src/shared/population/MealCatalog.js';
import { consumptionOfMeals, mealDay, packProvisions, workPercentOf, portionsIn } from '../../../src/shared/population/HouseMealPolicy.js';

const people = ['a', 'b', 'c'];
const EMPTY = { fresh: {}, reserve: {}, onTheWay: {}, brought: {}, eaten: {}, lastEaten: {} };
const tableOf = (days) => ({ ...EMPTY, hunger: Object.fromEntries(people.map((id, at) => [id, days[at]])) });
const day = (table, foragers, fish, market = [], canDie = true) => mealDay({ table, people, foragers, provisions: 0, wild: [{ kind: 'fish', held: fish }], market, mealsPerBasket: 5, turn: 40, canDie });
const daysOf = ({ table }) => Object.values(table.hunger);
const wheat = [{ kind: 'wheat', held: 1 }];

// The same cases as the unit test of anoria-rs/anoria-core/src/meals.rs.
describe('a day of a house', () => {
  test('its foragers feed it, a meal and a half each, and what is left is kept', () => {
    const { table, gathered } = day(null, 3, 9);
    expect(table).toMatchObject({ brought: { fish: 450 }, eaten: { fish: 300 }, fresh: { fish: [150, 0] }, onTheWay: { fish: 50 } });
    expect(gathered).toBe(1);
  });

  test('what goes bad first is eaten first, and what no longer keeps is thrown away', () => {
    const { table } = day({ ...tableOf([0, 0, 0]), fresh: { fish: [100, 80], game: [0, 250, 0, 0] } }, 0, 0);
    expect(table).toMatchObject({ eaten: { fish: 100, game: 200 }, fresh: { game: [0, 0, 50, 0] } });
  });

  test('a starving forager still brings three quarters of it, and the hungriest eats first', () => {
    const starving = day(tableOf([15, 16, 20]), 1, 9);
    expect(portionsIn(starving.table.brought)).toBe(112);
    expect(daysOf(starving)).toEqual([16, 17, 17]);
  });

  test('without wild food they open a basket of what they have not eaten for the longest', () => {
    const { table, opened } = day({ ...tableOf([3, 0, 0]), lastEaten: { wheat: 39 } }, 0, 9, [...wheat, { kind: 'carrot', held: 1 }]);
    expect(opened).toEqual({ carrot: 1 });
    expect(table.reserve).toEqual({ carrot: 200 });
    expect(Object.values(table.hunger)).toEqual([0, 0, 0]);
  });

  test('a founder dies after the days the catalog gives, where the game can be lost; anyone else can still be saved', () => {
    expect(daysOf(day(tableOf([29, 30, 4]), 0, 0))).toEqual([30, 30, 5]);
    expect(daysOf(day(tableOf([30, 0, 0]), 0, 0, wheat))[0]).toBe(STARVATION_DAYS);
    expect(daysOf(day(tableOf([30, 0, 0]), 0, 0, wheat, false))[0]).toBe(27);
  });

  test('an explorer takes what goes bad first, then a basket of the market, and nothing when the house holds too little', () => {
    const table = { ...tableOf([0, 0, 0]), fresh: { fish: [150, 0] } };
    const pack = (meals) => packProvisions({ table, meals, market: wheat, mealsPerBasket: 5, turn: 40 });
    expect(pack(6)).toMatchObject({ table: { fresh: {}, reserve: { wheat: 50 } }, opened: { wheat: 1 } });
    expect(pack(7)).toBeNull();
  });

  test('a house can always recover: as many starving foragers as mouths bring more than they eat', () => {
    expect((FORAGER_DAILY_PORTIONS * FORAGING_MIN_WORK_PERCENT) / 100).toBeGreaterThan(PORTIONS_PER_MEAL);
  });

  test('their work and the hunger of the house are read from the days each went without a meal', () => {
    expect(workPercentOf(null)).toBe(100);
    expect(workPercentOf(tableOf([2, 3, 15]))).toBe(58);
    const table = { ...tableOf([2, 3, 15]), lastEaten: { wheat: 38, carrot: 34 } };
    expect(consumptionOfMeals({ table, before: { month: 4, takenByCategory: { wheat: 2 } }, goods: ['wheat', 'carrot'], opened: { wheat: 1 }, monthNumber: 4, turn: 40, daysPerMonth: 5 }))
      .toEqual({ month: 4, demand: 3, taken: 1, totalUnfed: 2, categoriesTaken: ['wheat'], takenByCategory: { wheat: 3 } });
  });
});
