import { computePopulationAfterGrowth } from '../../../domain/policies/PopulationGrowthPolicy.js';
import { houseIsOutsideHealth } from '../../../../../shared/population/workforceQueries.js';
import { isResidentialHouseType } from '../../../domain/policies/HouseCapacityPolicy.js';
import {
  computeMonthlyFamineDeathsAtHouse,
  didHouseGoHungryLastConsumption,
} from '../../../domain/policies/FamineConsequencesPolicy.js';

/**
 * Command: apply monthly population growth (and optional famine mortality) for one house.
 */
export class GrowHousePopulation {
  /**
   * @param {import('../../ports/HousingBuildingRepository.js').HousingBuildingRepository} housingBuildingRepository
   */
  constructor(housingBuildingRepository) {
    this.repository = housingBuildingRepository;
    /**
     * The inhabitants every house is held at while the cheat MaxPop<n> is in force, or null (the real state of a game without it) —
     * the composition's to say, it knows the player's permission and the game's flags.
     * @type {() => Promise<number | null>}
     */
    this.populationOverrideCheck = async () => null;
  }

  /** @param {() => Promise<number | null>} check the number every house is held at, or null */
  setPopulationOverrideCheck(check) {
    this.populationOverrideCheck = check;
  }

  /**
   * @param {object} params
   * @param {string} params.houseId
   * @param {number} params.monthIndex
   * @param {boolean} [params.applyFamineLimits=false]
   * @returns {Promise<{
   *   changed: boolean,
   *   houseId?: string,
   *   pop?: number,
   *   previousPop?: number,
   *   reason?: string,
   *   deaths?: number,
   * }>}
   */
  async execute({ houseId, monthIndex, applyFamineLimits = false }) {
    const house = await this.repository.findById(houseId);
    if (!house) {
      return { changed: false, reason: 'house_not_found', deaths: 0 };
    }

    // Cheat MaxPop<n>: the house holds exactly n inhabitants, filled at once, whatever its level allows and whatever a crisis or hunger would do.
    const populationOverride = await this.populationOverrideCheck();
    if (populationOverride !== null && isResidentialHouseType(house.type)) {
      if (house.pop === populationOverride) {
        return { changed: false, houseId, pop: house.pop, reason: 'cheat_population', deaths: 0 };
      }
      await this.repository.savePopulation(houseId, { pop: populationOverride, lastPopulationGrowthMonth: house.lastPopulationGrowthMonth });
      return { changed: true, houseId, pop: populationOverride, previousPop: house.pop, reason: 'cheat_population', deaths: 0 };
    }

    // A house in a crisis of departure (a rent it cannot pay, ...) does not grow back, nor does one serving the penalty that follows it (see RunMonthlyDepartures.js).
    if (Object.keys(house.departures ?? {}).length > 0 || Object.keys(house.repopulationBans ?? {}).length > 0) {
      return { changed: false, houseId, pop: house.pop, reason: 'departure_crisis', deaths: 0 };
    }

    const previousPop = house.pop;
    let deaths = 0;
    let workingPop = previousPop;

    // Hunger kills the founders one by one, by the days each went without a meal (FounderHungerPolicy.js), never by the month's record of their house.
    if (applyFamineLimits && !houseIsOutsideHealth(house.type) && didHouseGoHungryLastConsumption(house.lastConsumption)) {
      if (house.lastFamineDeathMonth !== monthIndex) {
        deaths = computeMonthlyFamineDeathsAtHouse({
          pop: workingPop,
          lastConsumption: house.lastConsumption,
        });
        if (deaths > 0) {
          workingPop = Math.max(0, workingPop - deaths);
          await this.repository.savePopulation(houseId, {
            pop: workingPop,
            lastPopulationGrowthMonth: house.lastPopulationGrowthMonth,
            lastFamineDeathMonth: monthIndex,
          });
        } else {
          await this.repository.savePopulation(houseId, {
            pop: workingPop,
            lastPopulationGrowthMonth: house.lastPopulationGrowthMonth,
            lastFamineDeathMonth: monthIndex,
          });
        }
      }

      return {
        changed: deaths > 0 || workingPop !== previousPop,
        houseId,
        pop: workingPop,
        previousPop,
        reason: 'famine_blocked_growth',
        deaths,
      };
    }

    const outcome = computePopulationAfterGrowth({
      type: house.type,
      level: house.level,
      currentPop: workingPop,
      roadCount: house.roadCount,
      monthIndex,
      lastPopulationGrowthMonth: house.lastPopulationGrowthMonth,
    });

    if (!outcome.changed) {
      return {
        changed: false,
        houseId,
        pop: workingPop,
        reason: outcome.reason,
        deaths: 0,
      };
    }

    await this.repository.savePopulation(houseId, {
      pop: outcome.pop,
      lastPopulationGrowthMonth: outcome.lastPopulationGrowthMonth,
    });

    return {
      changed: true,
      houseId,
      pop: outcome.pop,
      previousPop,
      reason: outcome.reason,
      deaths: 0,
    };
  }
}
