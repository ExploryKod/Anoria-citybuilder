/**
 * What the moves of the day bring about on the player's side, whoever computed the day: a line in the history of the house, a word for those who came, left or booked a place, a dépêche when people are about to leave, when
 * nobody knows the hamlet, and when its prestige grows.
 */
import { departureCauses, departureDelay } from '../shared/population/DepartureCauseCatalog.js';
import { deathCountOf } from '../shared/population/MourningPolicy.js';
import { travellerOf } from '../shared/population/ExpeditionPolicy.js';
import { houseIsOutsideHealth } from '../shared/population/workforceQueries.js';
import { TimeManager } from '../shared/time/TimeManager.js';
import { getSharedEventBus } from './sharedEventBus.js';
import { getOrCreateConstructionContext } from './createConstructionContext.js';
import { guideHousing } from './housingGuidance.js';
import { getOrCreateHousingContext } from './createHousingContext.js';
import { getOrCreateIntelligenceContext } from './createIntelligenceContext.js';

/** @param {number} time the day that has just been played, its month settled */
export async function followHouseMoves(time) {
  const housing = getOrCreateHousingContext();
  const houses = await housing.housingBuildingRepository.findResidentialHouses();
  const publish = (event) => getSharedEventBus().publish(event);
  const announce = (announcement) => getOrCreateIntelligenceContext().announceMilestone({ turn: time, ...announcement });

  const { year, monthIndex, dayInMonth } = TimeManager.getTimeInfo(time);
  await housing.recordHouseMoves(houses.flatMap(({ id, movedIn, movedOut, lastDeaths }) => [
    ['in', movedIn], ['out', movedOut],
    ['dead', lastDeaths && { turn: lastDeaths.turn, count: deathCountOf(lastDeaths), causes: Object.keys(lastDeaths.causes).sort() }],
  ]
    .filter(([, move]) => move?.turn === time)
    .map(([way, { count, causes = [] }]) => {
      if (way === 'out' && causes.length === 0) throw new Error(`[house moves] people left the house ${id} without saying why`);
      return { houseId: id, turn: time, year, monthIndex, dayInMonth, way, count, causes };
    })));

  const arrived = houses.filter(({ movedIn }) => movedIn?.turn === time).reduce((sum, { movedIn }) => sum + movedIn.count, 0);
  if (arrived > 0) publish({ type: 'housing.populationArrived', count: arrived });
  for (const { type, booking } of houses) {
    if (booking?.by === 'explorer' && booking.since === time) publish({ type: 'housing.placeBooked', count: booking.count, houseType: type, cityId: booking.cityId });
  }

  for (const [causeId, cause] of departureCauses()) {
    const count = houses.filter(({ movedOut }) => movedOut?.turn === time && movedOut.cause === causeId).reduce((sum, { movedOut }) => sum + movedOut.count, 0);
    if (count > 0) publish({ type: 'housing.populationDeparted', count, reason: cause.reason });

    const warned = houses.map(({ departures }) => departures?.[causeId]).filter((crisis) => crisis?.left === 0);
    if (warned.length === 0) continue;
    const left = Math.max(0, cause.threshold - Math.max(...warned.map((crisis) => crisis.count)));
    await announce({
      milestoneId: 'group-leaving', occurrence: `${causeId}-${year}-${monthIndex}`,
      params: { houses: warned.length, label: cause.label, icon: cause.icon, delay: departureDelay(cause, left), advice: cause.advice },
    });
  }

  const construction = getOrCreateConstructionContext();
  await guideHousing({ houses, time, monthStarts: dayInMonth === 1, announce, desk: construction.housingDesk, listRows: () => construction.listAllBuildingRows() });

  const settlers = houses.filter(({ type }) => !houseIsOutsideHealth(type));
  const nobodyKnows = settlers.length > 0 && settlers.every(({ pop, booking }) => pop === 0 && !booking) && houses.every((house) => travellerOf(house) === null);
  if (nobodyKnows) await announce({ milestoneId: 'explorer-needed' });
  // The prestige is read from the whole hamlet: once a month is enough to tell it.
  if (dayInMonth === 1) {
    const { level } = await housing.describePrestige({ turn: time });
    if (level > 0) await announce({ milestoneId: 'prestige-level', occurrence: level, params: { level } });
  }
}
