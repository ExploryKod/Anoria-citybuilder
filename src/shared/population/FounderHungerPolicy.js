import {
  DAYS_A_MEAL_ERASES, FORAGER_DAILY_PORTIONS, HUNGER_STAGES, PORTIONS_PER_MEAL, RESERVE_MONTHS, STARVATION_DAYS,
} from './FounderHungerCatalog.js';

/**
 * The founders' table: what their camp keeps to eat and how long each has gone without a meal. It is a field of their house's row (`foundersTable`), written once a day.
 * - `reserve`: the portions the foragers brought back; `onTheWay`: what is left of a basket taken from nature and not brought back yet;
 * - `marketMeals`: the meals left in the last market basket opened; `brought`: the portions brought back on the last day;
 * - `hunger`: the days without a meal of each founder, by citizen id.
 * @typedef {{ reserve: number, onTheWay: number, marketMeals: number, brought: number, hunger: Record<string, number> }} FoundersTable
 */

/** The table of founders who have just arrived. */
const FIRST_DAY = Object.freeze({ reserve: 0, onTheWay: 0, marketMeals: 0, brought: 0, hunger: Object.freeze({}) });

/** @param {number} days without a meal @returns {(typeof HUNGER_STAGES)[number]} */
export function hungerStageOf(days) {
  if (!Number.isInteger(days) || days < 0) throw new Error(`[founders] the days without a meal are a count, got ${days}`);
  return HUNGER_STAGES.findLast((stage) => days >= stage.fromDays);
}

/**
 * What the founders' hunger leaves of their work, on average and in percent: the measure of all they do (what they gather, the taxes they levy).
 * @param {FoundersTable | null | undefined} table none before their first day: nobody is hungry yet
 */
export function foundersWorkPercent(table) {
  const days = Object.values(table?.hunger ?? {});
  if (days.length === 0) return 100;
  return Math.floor(days.reduce((sum, count) => sum + hungerStageOf(count).workPercent, 0) / days.length);
}

/** @param {FoundersTable | null | undefined} table @returns {number} the days without a meal of the hungriest founder */
export function longestHunger(table) {
  return Math.max(0, ...Object.values(table?.hunger ?? {}));
}

/**
 * A day of the founders: the foragers bring food back, then each founder eats a meal, the hungriest first, from the reserve then from what the market delivered.
 * @param {object} day
 * @param {FoundersTable | null} day.table none on their first day
 * @param {ReadonlyArray<string>} day.founders their citizen ids, in their house's order (who eats first among equals)
 * @param {number} day.foragers how many of them gather
 * @param {number} day.wildBaskets the baskets of wild food in reach, in season
 * @param {number} day.marketBaskets the baskets of food the market delivered to their house
 * @param {number} day.mealsPerBasket a basket feeds one person for a month: the days of a month
 * @param {boolean} day.canDie whether hunger kills in this game
 * @returns {{ table: FoundersTable, gathered: number, opened: number }} the baskets taken from nature, and those taken from the market's
 */
export function foundersDay({ table, founders, foragers, wildBaskets, marketBaskets, mealsPerBasket, canDie }) {
  const { reserve, onTheWay, marketMeals, hunger } = table ?? FIRST_DAY;
  const basket = mealsPerBasket * PORTIONS_PER_MEAL;

  const able = Math.floor((FORAGER_DAILY_PORTIONS * foragers * foundersWorkPercent(table)) / 100);
  const room = Math.max(0, RESERVE_MONTHS * basket * founders.length - reserve);
  const wanted = Math.min(able, room);
  const gathered = Math.min(wildBaskets, Math.ceil(Math.max(0, wanted - onTheWay) / basket));
  const brought = Math.min(wanted, onTheWay + gathered * basket);

  let left = reserve + brought;
  let meals = marketMeals;
  let opened = 0;
  // A founder who has just arrived has missed no meal.
  const days = founders.map((id) => hunger[id] ?? 0);
  const next = [...days];
  for (const at of founders.map((_, index) => index).sort((a, b) => days[b] - days[a] || a - b)) {
    if (canDie && days[at] >= STARVATION_DAYS) continue;
    if (left < PORTIONS_PER_MEAL && meals === 0 && opened < marketBaskets) {
      opened += 1;
      meals = mealsPerBasket;
    }
    if (left >= PORTIONS_PER_MEAL) left -= PORTIONS_PER_MEAL;
    else if (meals > 0) meals -= 1;
    else {
      next[at] = Math.min(STARVATION_DAYS, days[at] + 1);
      continue;
    }
    next[at] = Math.max(0, days[at] - DAYS_A_MEAL_ERASES);
  }
  return {
    table: {
      reserve: left,
      onTheWay: onTheWay + gathered * basket - brought,
      marketMeals: meals,
      brought,
      hunger: Object.fromEntries(founders.map((id, index) => [id, next[index]])),
    },
    gathered,
    opened,
  };
}

/**
 * What the founders' house says of its food, in the shape of any house's monthly meal (`lastConsumption`): the unfed are the founders whose work suffers from hunger.
 * @param {{ table: FoundersTable, monthIndex: number, takenByCategory: Record<string, number> }} params
 */
export function foundersConsumption({ table, monthIndex, takenByCategory }) {
  const days = Object.values(table.hunger);
  const totalUnfed = days.filter((count) => hungerStageOf(count).id !== 'fed').length;
  return { month: monthIndex, demand: days.length, taken: days.length - totalUnfed, totalUnfed, categoriesTaken: Object.keys(takenByCategory), takenByCategory };
}
