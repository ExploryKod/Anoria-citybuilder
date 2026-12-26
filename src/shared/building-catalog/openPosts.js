import { MONTH_IDS, MONTHS_PER_YEAR } from '../time/TimeCalendar.js';
import { getBuildingDefinition } from './buildingCatalog.js';
import { getResourceRoles } from './resourceRoleQueries.js';

/**
 * The posts of a workplace through the year. `workerNeed` is the most it can take; one that declares `permanentPosts` keeps only those open all year, and opens the others:
 *
 * - a field, in the month of its harvest (the seasonal hands);
 * - one that declares `inhabitantsPerPost`, as the hamlet grows: a post for each such number of inhabitants.
 *
 * The posts of the day are written on the row (`employees.worker_need`) when the workers are shared out. The server has the same rule (anoria-rs/anoria-core/src/posts.rs).
 */

/** The months a field must have stood before a harvest, so that it is one. */
export const GROWTH_MONTHS = 3;

/** The producer entry of a harvest that is worked for over a month (`gatheredOverMonth`), or undefined. @param {string} type */
export function harvestEntryOf(type) {
  return getResourceRoles(type).find((entry) => entry.role === 'producer' && entry.gatheredOverMonth === true);
}

/** @param {string} type @returns {number | null} the month index a field is harvested in; null for a building that is no field */
export function harvestMonthOf(type) {
  const entry = harvestEntryOf(type);
  if (!entry) return null;
  const month = entry.schedule?.unit === 'month' && entry.schedule.values.length === 1 ? MONTH_IDS.indexOf(entry.schedule.values[0]) : -1;
  if (month < 0) throw new Error(`[posts] the harvest of "${type}" must name one month of the calendar`);
  return month;
}

/**
 * @param {string} type
 * @param {{ monthIndex: number, inhabitants: number }} now
 * @returns {number} the posts open now, before the player closes any
 */
export function postsNowOf(type, { monthIndex, inhabitants }) {
  const { workerNeed, permanentPosts, inhabitantsPerPost } = getBuildingDefinition(type).employment;
  if (permanentPosts === undefined) return workerNeed;
  if (inhabitantsPerPost !== undefined) return Math.min(workerNeed, Math.max(permanentPosts, Math.floor(inhabitants / inhabitantsPerPost)));
  const harvest = harvestMonthOf(type);
  if (harvest === null) throw new Error(`[posts] "${type}" declares permanent posts and neither a harvest nor \`inhabitantsPerPost\` that would open the others`);
  return monthIndex === harvest ? workerNeed : permanentPosts;
}

/**
 * The posts a month of a company is costed on: a field's average over the year, the first post of one that grows with the hamlet, the crew a construction company starts with
 * (`foundingPosts`), all of them otherwise.
 * @param {string} type @returns {number}
 */
export function costedPostsOf(type) {
  const { workerNeed, permanentPosts, inhabitantsPerPost, foundingPosts } = getBuildingDefinition(type).employment;
  if (foundingPosts !== undefined) return foundingPosts;
  if (permanentPosts === undefined) return workerNeed;
  if (inhabitantsPerPost !== undefined) return permanentPosts;
  return (permanentPosts * (MONTHS_PER_YEAR - 1) + workerNeed) / MONTHS_PER_YEAR;
}

/** The first year a field that stands since a month gives a harvest. @param {string} type @param {{ year: number, monthIndex: number }} since @returns {number} */
export function firstHarvestYearOf(type, { year, monthIndex }) {
  return harvestMonthOf(type) - monthIndex >= GROWTH_MONTHS ? year : year + 1;
}

/** The months a field built in a month pays its charges before its first sale, the month after its first harvest. @param {string} type @param {number} monthIndex @returns {number} */
export function monthsToFirstSaleOf(type, monthIndex) {
  return (firstHarvestYearOf(type, { year: 0, monthIndex }) * MONTHS_PER_YEAR) + harvestMonthOf(type) - monthIndex + 2;
}
