import { deathCause } from './DeathCauseCatalog.js';
import { MOURNING_DAYS } from './HouseMovesCatalog.js';
import { houseIsOutsideHealth } from './workforceQueries.js';

/**
 * A house that lost somebody mourns: nobody moves in for `MOURNING_DAYS`, counted from its last death. The row keeps who died last (`lastDeaths`), the mourning is read from it and never
 * stored: a house whose people all died, or left since, has nobody to mourn, and takes a group again.
 * @typedef {{ turn: number, causes: Record<string, number> }} LastDeaths how many died that day, by cause (DeathCauseCatalog.js)
 */

/**
 * The deaths of a house after some more: those of the same day are counted together.
 * @param {LastDeaths | null | undefined} before
 * @param {number} turn
 * @param {Record<string, number>} toll
 * @returns {LastDeaths}
 */
export function withDeaths(before, turn, toll) {
  if (!Number.isInteger(turn)) throw new Error(`[deaths] the day of a death is not told (${turn})`);
  const causes = before?.turn === turn ? { ...before.causes } : {};
  for (const [causeId, count] of Object.entries(toll)) {
    deathCause(causeId);
    if (count > 0) causes[causeId] = (causes[causeId] ?? 0) + count;
  }
  if (Object.keys(causes).length === 0) throw new Error('[deaths] a house is given deaths without any');
  return { turn, causes };
}

/** @param {{ type: string, pop: number, lastDeaths?: LastDeaths | null }} house @param {number} turn @returns {number} the days of mourning left, 0 when the house does not mourn */
export function mourningDaysLeft({ type, pop, lastDeaths }, turn) {
  if (!lastDeaths || pop === 0 || houseIsOutsideHealth(type)) return 0;
  return Math.max(0, lastDeaths.turn + MOURNING_DAYS - turn);
}

/** @param {LastDeaths} deaths @returns {number} */
export const deathCountOf = ({ causes }) => Object.values(causes).reduce((sum, count) => sum + count, 0);
