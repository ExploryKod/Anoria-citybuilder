/** What the moves of the day bring about on the player's side, whoever computed the day: a word for those who came or left, a dépêche when people are about to leave. */
import { departureCauses, departureDelay } from '../shared/population/DepartureCauseCatalog.js';
import { TimeManager } from '../shared/time/TimeManager.js';
import { getSharedEventBus } from './sharedEventBus.js';
import { getOrCreateHousingContext } from './createHousingContext.js';
import { getOrCreateIntelligenceContext } from './createIntelligenceContext.js';

/** @param {number} time the day that has just been played, its month settled */
export async function followHouseMoves(time) {
  const houses = await getOrCreateHousingContext().housingBuildingRepository.findResidentialHouses();
  const publish = (event) => getSharedEventBus().publish(event);

  const arrived = houses.filter(({ movedIn }) => movedIn?.turn === time).reduce((sum, { movedIn }) => sum + movedIn.count, 0);
  if (arrived > 0) publish({ type: 'housing.populationArrived', count: arrived });
  const { year, monthIndex } = TimeManager.getTimeInfo(time);
  for (const [causeId, cause] of departureCauses()) {
    const count = houses.filter(({ movedOut }) => movedOut?.turn === time && movedOut.cause === causeId).reduce((sum, { movedOut }) => sum + movedOut.count, 0);
    if (count > 0) publish({ type: 'housing.populationDeparted', count, reason: cause.reason });

    const warned = houses.map(({ departures }) => departures?.[causeId]).filter((crisis) => crisis?.left === 0);
    if (warned.length === 0) continue;
    const left = Math.max(0, cause.threshold - Math.max(...warned.map((crisis) => crisis.count)));
    await getOrCreateIntelligenceContext().announceMilestone({
      milestoneId: 'group-leaving', turn: time, occurrence: `${causeId}-${year}-${monthIndex}`,
      params: { houses: warned.length, label: cause.label, icon: cause.icon, delay: departureDelay(cause, left), advice: cause.advice },
    });
  }
}
