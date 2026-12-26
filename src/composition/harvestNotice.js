/** A month before a harvest: the dépêche that says how many hands the fields will miss under the order of work in force. Nothing is said when the order is enough. */
import { getBuildingDefinition } from '../shared/building-catalog/buildingCatalog.js';
import { firstHarvestYearOf, harvestMonthOf } from '../shared/building-catalog/openPosts.js';
import { MONTHS_PER_YEAR } from '../shared/time/TimeCalendar.js';
import { isActiveHamletRow } from '../core/persistence/hamlet/hamletSession.js';
import { listAllBuildingRows } from './constructionOps.js';
import { getOrCreateEmploymentContext } from './createEmploymentContext.js';
import { getOrCreateIntelligenceContext } from './createIntelligenceContext.js';

/**
 * The fields harvested in a month that would lack hands.
 * @param {{ rows: ReadonlyArray<{ instanceId: string, type: string, firstHarvestYear?: number | null }>, assignments: ReadonlyArray<{ buildingId: string, workers: number }>, now: { year: number, monthIndex: number }, monthIndex: number, year: number }} params
 * @returns {Array<{ type: string, missing: number }>} by type of field, only those that lack somebody
 */
export function missingHandsOf({ rows, assignments, now, monthIndex, year }) {
  const workersAt = new Map(assignments.map(({ buildingId, workers }) => [buildingId, workers]));
  const missing = new Map();
  for (const { instanceId, type, firstHarvestYear } of rows) {
    if (harvestMonthOf(type) !== monthIndex || (firstHarvestYear ?? firstHarvestYearOf(type, now)) > year) continue;
    const lacking = getBuildingDefinition(type).employment.workerNeed - (workersAt.get(instanceId) ?? 0);
    if (lacking > 0) missing.set(type, (missing.get(type) ?? 0) + lacking);
  }
  return [...missing].map(([type, count]) => ({ type, missing: count }));
}

/** @param {{ time: number, timeInfo: { year: number, monthIndex: number } }} params the first day of a month */
export async function announceHarvestHands({ time, timeInfo }) {
  const monthIndex = (timeInfo.monthIndex + 1) % MONTHS_PER_YEAR;
  const year = timeInfo.year + (monthIndex === 0 ? 1 : 0);
  const rows = (await listAllBuildingRows()).filter((row) => isActiveHamletRow(row) && harvestMonthOf(row.type) === monthIndex);
  if (rows.length === 0) return;
  const employment = getOrCreateEmploymentContext();
  const { assignments } = await employment.forecastWorkers({ monthIndex });
  const fields = missingHandsOf({ rows, assignments, now: timeInfo, monthIndex, year });
  if (fields.length === 0) return;
  await getOrCreateIntelligenceContext().announceMilestone({ milestoneId: 'harvest-hands', turn: time, occurrence: `${year}-${monthIndex}`, params: { monthIndex, fields, tab: employment.getStaffingTab(fields[0].type) } });
}
