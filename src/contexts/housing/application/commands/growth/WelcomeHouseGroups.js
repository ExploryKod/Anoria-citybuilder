import { maxPopulationForLevel, residentialGroupOfType } from '../../../domain/policies/HouseCapacityPolicy.js';
import { ARRIVAL_DELAY_DAYS, ARRIVAL_MIN_ROOM, HOUSE_GROUP } from '../../../../../shared/population/HouseMovesCatalog.js';
import { houseIsOutsideHealth } from '../../../../../shared/population/workforceQueries.js';

/**
 * Command: once a day, the groups that move in (HouseMovesCatalog.js). A house with room for one calls it, and the whole group arrives some days later, road or not: a new house first,
 * then the one that has just climbed a level. `house.arrivalDue` is the day they arrive, `house.movedIn = { turn, count }` who came last, for the map and the messages.
 */
export class WelcomeHouseGroups {
  /** @param {import('../../ports/HousingBuildingRepository.js').HousingBuildingRepository} housingBuildingRepository */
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

  /** @param {{ turn: number }} params @returns {Promise<{ arrived: number, houses: number }>} */
  async execute({ turn }) {
    const heldAt = await this.populationOverrideCheck();
    let arrived = 0;
    let houses = 0;
    for (const house of await this.repository.findResidentialHouses()) {
      // Cheat MaxPop<n>: the house holds exactly n inhabitants, at once, whatever its level allows and whatever a crisis would do.
      if (heldAt !== null) {
        if (house.pop !== heldAt) await this.repository.saveArrivals(house.id, { pop: heldAt, arrivalDue: null });
        continue;
      }
      const ceiling = maxPopulationForLevel(house.level, residentialGroupOfType(house.type));
      if (house.pop > ceiling) {
        await this.repository.saveArrivals(house.id, { pop: ceiling, arrivalDue: null });
        continue;
      }
      if (houseIsOutsideHealth(house.type)) continue;
      const due = house.arrivalDue ?? null;
      const room = ceiling - house.pop;
      // Nobody moves into a house in distress (a rent it cannot pay, ...), nor into one serving the penalty that follows (see RunDepartures.js).
      const calls = room >= ARRIVAL_MIN_ROOM && Object.keys(house.departures ?? {}).length === 0 && Object.keys(house.repopulationBans ?? {}).length === 0;
      if (!calls) {
        if (due !== null) await this.repository.saveArrivals(house.id, { arrivalDue: null });
      } else if (due === null) {
        await this.repository.saveArrivals(house.id, { arrivalDue: turn + ARRIVAL_DELAY_DAYS });
      } else if (turn >= due) {
        const count = Math.min(HOUSE_GROUP, room);
        await this.repository.saveArrivals(house.id, { pop: house.pop + count, arrivalDue: null, movedIn: { turn, count } });
        arrived += count;
        houses += 1;
      }
    }
    return { arrived, houses };
  }
}
