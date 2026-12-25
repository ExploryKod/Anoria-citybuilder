import { SEASON_IDS } from '../time/TimeCalendar.js';
import { wildFoodOf } from './WildFoodCatalog.js';

/** @param {string} season */
function assertSeason(season) {
  if (!SEASON_IDS.includes(season)) throw new Error(`[wild food] unknown season "${season}", expected one of ${SEASON_IDS.join(', ')}`);
}

/** Whether what a perishable food left is lost in this season. */
function isLostIn(food, season) {
  return food.perishes && !food.growsIn.includes(season) && !food.gatheredIn.includes(season);
}

/**
 * What a piece of nature holds when the map is first played: all it can, but the food that does not stand in that season (no berries in winter).
 * @param {Readonly<Record<string, number>>} most what the piece holds at most, per deposit
 * @param {string} season a season id of the calendar
 * @returns {Record<string, number>}
 */
export function stocksStandingIn(most, season) {
  assertSeason(season);
  return Object.fromEntries(Object.entries(most).map(([kind, amount]) => {
    const food = wildFoodOf(kind);
    return [kind, food && isLostIn(food, season) ? 0 : amount];
  }));
}

/**
 * What a piece of nature holds once a month has passed: its renewable food has grown if the month was one of its seasons, and what was not taken is lost if the
 * month that begins is out of them. The other deposits (wood, stone) do not move.
 * @param {{ stocks: Readonly<Record<string, number>>, most: Readonly<Record<string, number>>, season: string, nextSeason: string }} params
 * @returns {Record<string, number> | null} the new stocks, null when nothing changed
 */
export function stocksAfterMonth({ stocks, most, season, nextSeason }) {
  assertSeason(season);
  assertSeason(nextSeason);
  const next = { ...stocks };
  let changed = false;
  for (const [kind, ceiling] of Object.entries(most)) {
    const food = wildFoodOf(kind);
    if (!food) continue;
    const held = stocks[kind];
    if (!Number.isInteger(held)) throw new Error(`[wild food] a piece of nature can hold "${kind}" but does not say how much it has left (${held})`);
    const grown = food.growsIn.includes(season) ? Math.min(ceiling, held + food.perMonth) : held;
    next[kind] = isLostIn(food, nextSeason) ? 0 : grown;
    changed ||= next[kind] !== held;
  }
  return changed ? next : null;
}
