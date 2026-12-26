import { MONTH_IDS, MONTHS_PER_YEAR } from '../time/TimeCalendar.js';

/** The one month a crop's schedule names, 0 for January. @param {{ unit: string, values: ReadonlyArray<string> }} schedule */
function monthOf({ unit, values }) {
  const month = unit === 'month' && values.length === 1 ? MONTH_IDS.indexOf(values[0]) : -1;
  if (month < 0) throw new Error(`[crop calendar] a crop is harvested and sold in one month of the calendar, got ${unit} ${values}`);
  return month;
}

/**
 * How many months after its harvest a crop is sold the next time: a year, plus the gap between its harvest and its sale month.
 * @param {{ harvest: { unit: string, values: ReadonlyArray<string> }, sale: { unit: string, values: ReadonlyArray<string> } }} calendar
 */
export function monthsToNextSale({ harvest, sale }) {
  return MONTHS_PER_YEAR + ((monthOf(sale) - monthOf(harvest) + MONTHS_PER_YEAR) % MONTHS_PER_YEAR);
}

/**
 * For how many months of the year a crop is gone from its store: it keeps `keepsInStoreMonths` from its harvest, and the next purchase comes `monthsToNextSale` months after
 * that harvest (a year later, plus the gap between its harvest and its sale month). Not an error: a perishable crop is part of the game, and the player is told.
 * @param {{ keepsInStoreMonths: number | null, monthsToNextSale: number }} params
 * @returns {number} 0 when the crop lasts until the next purchase (or never goes bad)
 */
export function monthsWithoutStock({ keepsInStoreMonths, monthsToNextSale }) {
  if (keepsInStoreMonths === null) return 0;
  return Math.max(0, monthsToNextSale - keepsInStoreMonths);
}
