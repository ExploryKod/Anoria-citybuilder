import { harvestScheduleOf } from '../shared/building-catalog/resourceRoleQueries.js';
import { MONTHS_PER_YEAR } from '../shared/time/TimeCalendar.js';
import { matchesSchedule, monthsUntilNextMatch } from '../contexts/supply/domain/policies/ResourceSchedulePolicy.js';
import { supplyTimeContextAhead } from './supplyTimeLabels.js';

/**
 * Months until the next harvest of the fields that stand, from a turn (the time context the supply's schedules use): 0 while one is on.
 * @param {number} turn
 * @param {Iterable<string>} types the types of the buildings that stand
 * @returns {number} a whole year when no field stands: nothing is coming
 */
export function monthsToHarvestAt(turn, types) {
  const schedule = harvestScheduleOf(types);
  if (matchesSchedule(schedule, supplyTimeContextAhead(turn, 0))) return 0;
  return monthsUntilNextMatch(schedule, (monthsAhead) => supplyTimeContextAhead(turn, monthsAhead)) ?? MONTHS_PER_YEAR;
}
