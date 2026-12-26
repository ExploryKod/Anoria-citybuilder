import { SOCIAL_CATEGORY } from '../../../../shared/population/socialCategoryCatalog.js';
import { prestigeOf, settlersReadingOf } from '../../../../shared/population/PrestigePolicy.js';
import { foundersHouseOf, houseIsOutsideHealth } from '../../../../shared/population/workforceQueries.js';
import { isOnOffer } from '../../domain/policies/HouseCallPolicy.js';
import { residentialGroupOfType } from '../../domain/policies/HouseCapacityPolicy.js';

/**
 * The hamlet's prestige, and how its settlers live, read on its houses.
 * @param {ReadonlyArray<object>} houses
 * @param {Map<string, ReadonlyArray<object>>} citizens by house
 * @param {number} partners the cities it trades with now
 */
export function prestigeOfHouses(houses, citizens, partners) {
  const settlers = settlersReadingOf(houses.filter(({ type }) => !houseIsOutsideHealth(type)).map(({ id, type, level, pop, lastConsumption, wealthy }) => ({
    pop,
    wealthy: wealthy === true,
    level,
    topLevel: Math.max(...Object.keys(SOCIAL_CATEGORY[residentialGroupOfType(type)].tiers).map(Number)),
    // Nobody has eaten yet in a house that was never lived in.
    fed: lastConsumption && pop > 0 ? { taken: lastConsumption.taken ?? 0, demand: lastConsumption.demand ?? 0 } : null,
    citizens: citizens.get(id) ?? [],
  })));
  return { ...prestigeOf({ inhabitants: houses.reduce((sum, { pop }) => sum + pop, 0), partners, settlers }), settlers };
}

/** Query: the hamlet's prestige with the figure of each factor, who is about to come and who waits for a house (docs/gameplay/IMMIGRATION_AND_PRESTIGE.md). */
export class DescribePrestige {
  /** @param {{ findResidentialHouses: () => Promise<ReadonlyArray<object>> }} repository @param {() => Promise<Map<string, ReadonlyArray<object>>>} citizensByHouse */
  constructor(repository, citizensByHouse) {
    this.repository = repository;
    this.citizensByHouse = citizensByHouse;
  }

  /** @param {{ turn: number, partners: number, ready: Map<string, number> }} params `ready`: the explorers at home, by house */
  async execute({ turn, partners, ready }) {
    const houses = await this.repository.findResidentialHouses();
    return {
      ...prestigeOfHouses(houses, await this.citizensByHouse(), partners),
      onOffer: houses.filter((house) => isOnOffer(house, turn)).length,
      bookings: houses.filter(({ booking }) => booking).map(({ id, type, booking }) => ({ id, type, ...booking })),
      explorers: houses.filter(({ expedition }) => expedition).map(({ expedition }) => expedition),
      // House by house: the one on his journey, those at home, and what keeps the next one from leaving.
      explorersByHouse: houses.filter(({ id, expedition }) => expedition || ready.get(id) > 0).map(({ id, type, expedition, expeditionWait }) => ({
        id, type, expedition: expedition ?? null, atHome: Math.max(0, ready.get(id) ?? 0), wait: expeditionWait ?? null,
      })),
      applicants: foundersHouseOf(houses)?.applicants ?? {},
    };
  }
}
