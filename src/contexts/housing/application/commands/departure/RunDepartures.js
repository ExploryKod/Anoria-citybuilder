import { departureCauses } from '../../../../../shared/population/DepartureCauseCatalog.js';
import { HOUSE_GROUP } from '../../../../../shared/population/HouseMovesCatalog.js';
import { longestHunger } from '../../../../../shared/population/HouseMealPolicy.js';
import { awayFrom } from '../../../../../shared/population/ExpeditionPolicy.js';
import { houseIsOutsideHealth, residentsSeekingWork } from '../../../../../shared/population/workforceQueries.js';

/**
 * Who left: how many, from how many houses, and from each house (`before`: how many lived there), for the money they take along (SettleEmigration.js).
 * @typedef {{ departed: number, houses: number, leavers: Array<{ houseId: string, left: number, before: number }> }} Departures
 */

/**
 * Command: judge every house against the causes of departure the catalog declares (see DepartureCauseCatalog.js), those counted in days every day and those counted in months once a
 * month, and let a group of its people leave. The engine knows no cause by name: a cause is a signal (how long a house has been in distress), a threshold and a penalty.
 *
 * What a house remembers, per cause, is its crisis: `house.departures[cause] = { left, of, count, settledAt }`: `of` the inhabitants when the distress began (it only grows while no
 * one has left, so `left/of` never exceeds one), `left` how many left because of it since, `count` how long the distress has lasted at the last judgement (the house's warning),
 * `settledAt` the day or month judged last (each is judged once). The crisis is erased when the distress is over; while it lasts nobody moves in (see WelcomeHouseGroups.js). A house
 * emptied keeps its rent crisis until the owner has written off the debt the inhabitants left (WriteOffVacantRentDebts.js), which ends the distress the next month. A house that lost
 * people to a cause then serves its penalty: `house.repopulationBans[cause] = { until, remaining }` is the day or month until which nobody moves in (the catalog's `repopulationDelay`)
 * and what is left of it. `house.movedOut = { turn, count, cause, causes }` says who left last, for the map, the messages and the house they left empty:
 * `cause` is what made them go that day, `causes` every distress the house was in then (its crises, whatever unit they are counted in).
 */
export class RunDepartures {
  /**
   * @param {import('../../ports/HousingBuildingRepository.js').HousingBuildingRepository} housingBuildingRepository
   * @param {() => Promise<Map<string, ReadonlyArray<import('../../../../../shared/citizens/Citizen.js').Citizen>>>} citizensByHouse
   */
  constructor(housingBuildingRepository, citizensByHouse) {
    this.repository = housingBuildingRepository;
    this.citizensByHouse = citizensByHouse;
  }

  /**
   * The causes counted in days: nobody of the house has a paid job, nor is on an explorer's journey (`house.joblessSince`, the day it began), somebody has gone without a meal. They are read on how the day before ended.
   * @param {{ turn: number }} params
   * @returns {Promise<Departures>}
   */
  async executeDay({ turn }) {
    const residents = await this.citizensByHouse();
    const signals = { jobless: new Map(), hungry: new Map() };
    const joblessSince = new Map();
    const houses = (await this.repository.findResidentialHouses()).filter((house) => !houseIsOutsideHealth(house.type));
    for (const house of houses) {
      const jobless = residentsSeekingWork(house) > 0 && awayFrom(house) === 0 && !(residents.get(house.id) ?? []).some((citizen) => citizen.workplaceId !== null);
      joblessSince.set(house.id, jobless ? house.joblessSince ?? turn : null);
      signals.jobless.set(house.id, jobless ? turn - joblessSince.get(house.id) : 0);
      signals.hungry.set(house.id, house.pop > 0 && house.mealTable ? longestHunger(house.mealTable) : 0);
    }
    return this.#judge({ houses, unit: 'day', now: turn, turn, signals, joblessSince });
  }

  /**
   * The causes counted in months, once the month's accounts are closed.
   * @param {object} params
   * @param {number} params.monthKey the month being judged, counted from the first year
   * @param {number} params.turn
   * @param {Record<string, Map<string, number>>} params.signals each signal's months of distress by house id; a house absent from it is fine
   * @returns {Promise<Departures>}
   */
  async executeMonth({ monthKey, turn, signals }) {
    return this.#judge({ houses: await this.repository.findResidentialHouses(), unit: 'month', now: monthKey, turn, signals, joblessSince: null });
  }

  async #judge({ houses, unit, now, turn, signals, joblessSince }) {
    const causes = departureCauses().filter(([, cause]) => cause.unit === unit);
    let departed = 0;
    let housesAffected = 0;
    const leavers = [];

    for (const house of houses) {
      const before = house.departures ?? {};
      const after = { ...before };
      const bansBefore = house.repopulationBans ?? {};
      const bans = { ...bansBefore };
      let pop = house.pop;
      let left = 0;
      let why = null;

      for (const [causeId, cause] of causes) {
        const readings = signals[cause.signal];
        if (!(readings instanceof Map)) throw new Error(`[departure] cause "${causeId}" reads signal "${cause.signal}", which was not provided`);
        // `remaining` is what the house's message says: the engine alone knows the day and the month.
        if (bans[causeId]) {
          if (now < bans[causeId].until) bans[causeId] = { until: bans[causeId].until, remaining: bans[causeId].until - now };
          else delete bans[causeId];
        }
        const count = readings.get(house.id) ?? 0;
        const crisis = before[causeId];

        if (count < cause.warnFrom) {
          // Over: a house that lost people to it is not repopulated at once (the penalty), a mere warning leaves nothing behind.
          if (crisis?.left > 0) {
            const until = Math.max(bans[causeId]?.until ?? 0, now + cause.repopulationDelay);
            bans[causeId] = { until, remaining: until - now };
          }
          delete after[causeId];
          continue;
        }
        if (crisis?.settledAt === now) continue;

        const leaves = count >= cause.threshold ? (cause.wholeHouse ? pop : Math.min(HOUSE_GROUP, pop)) : 0;
        const leftBefore = crisis?.left ?? 0;
        after[causeId] = {
          // Until someone has left, the start follows the house's population (a group may still have come); after, it is fixed.
          of: leftBefore > 0 ? crisis.of : Math.max(crisis?.of ?? 0, pop),
          left: leftBefore + leaves,
          count,
          settledAt: now,
        };
        pop -= leaves;
        left += leaves;
        if (leaves > 0) why = causeId;
      }

      // Those who stay have their own time to find a job.
      const since = joblessSince && left > 0 && joblessSince.get(house.id) !== null ? (pop > 0 ? turn : null) : joblessSince?.get(house.id);
      const sinceChanged = joblessSince !== null && since !== (house.joblessSince ?? null);
      // The month's judgement may follow the day's on the same turn: both groups left that day.
      const sameDay = house.movedOut?.turn === turn ? house.movedOut : null;
      if (JSON.stringify(after) === JSON.stringify(before) && JSON.stringify(bans) === JSON.stringify(bansBefore) && left === 0 && !sinceChanged) continue;
      await this.repository.saveDepartures(house.id, {
        departures: after,
        repopulationBans: bans,
        ...(joblessSince ? { joblessSince: since } : {}),
        ...(left > 0 ? { pop, movedOut: { turn, count: left + (sameDay?.count ?? 0), cause: why, causes: [...new Set([...(sameDay?.causes ?? []), ...Object.keys(after)])].sort() } } : {}),
      });
      if (left > 0) {
        departed += left;
        housesAffected += 1;
        leavers.push({ houseId: house.id, left, before: house.pop });
      }
    }
    return { departed, houses: housesAffected, leavers };
  }
}
