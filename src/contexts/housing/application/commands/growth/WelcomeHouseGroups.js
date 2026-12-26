import { maxPopulationForLevel, residentialGroupOfType } from '../../../domain/policies/HouseCapacityPolicy.js';
import { canTakeGroup, isOnOffer, roomOf } from '../../../domain/policies/HouseCallPolicy.js';
import { ARRIVAL_DELAY_DAYS, HOUSE_GROUP } from '../../../../../shared/population/HouseMovesCatalog.js';
import { prestigeFacts, prestigeOf } from '../../../../../shared/population/PrestigePolicy.js';
import { foundersHouseOf } from '../../../../../shared/population/workforceQueries.js';
import { compareIds } from '../../../../../shared/ordering/compareIds.js';
import { appealOfHouses } from '../../queries/DescribePrestige.js';

const waitingIn = (applicants) => Object.values(applicants).reduce((sum, groups) => sum + groups, 0);

/**
 * Command: once a day, the groups that move in (docs/gameplay/IMMIGRATION_AND_PRESTIGE.md). A house fills because somebody heard of the city: a group books a place, and arrives some days
 * later. An explorer brings one (SendExplorers.js); from the first level of prestige groups also decide by themselves, and from the fourth those who find every house taken wait for one to be
 * built, by social category: a house that stands is then filled at once.
 *
 * `house.booking = { due, count, by, cityId, since }`: the group that will come, and who told it (`BOOKING_ORIGINS`); `house.movedIn = { turn, count }`: who came last, for the map and the
 * messages; `house.livedInSince`: the day the household that lives there began (its accounts and its rent start there). The founders' house keeps `applicants`: the groups waiting, by category.
 */
export class WelcomeHouseGroups {
  /**
   * @param {import('../../ports/HousingBuildingRepository.js').HousingBuildingRepository} housingBuildingRepository
   * @param {() => Promise<Map<string, ReadonlyArray<object>>>} citizensByHouse
   */
  constructor(housingBuildingRepository, citizensByHouse) {
    this.repository = housingBuildingRepository;
    this.citizensByHouse = citizensByHouse;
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

  /** @param {{ turn: number, partners: number }} params `partners`: the cities the hamlet trades with now @returns {Promise<{ arrived: number, houses: number }>} */
  async execute({ turn, partners }) {
    const heldAt = await this.populationOverrideCheck();
    const houses = (await this.repository.findResidentialHouses()).map((house) => ({ ...house })).sort((a, b) => compareIds(a.id, b.id));
    const patches = new Map();
    const change = (house, fields) => {
      Object.assign(house, fields);
      patches.set(house.id, { ...patches.get(house.id), ...fields });
    };
    const save = async () => { for (const [id, fields] of patches) await this.repository.saveArrivals(id, fields); };
    const settle = (house, pop) => change(house, { pop, booking: null, ...(house.pop === 0 && pop > 0 ? { livedInSince: turn } : {}) });

    // Cheat MaxPop<n>: every house holds exactly n inhabitants, at once, whatever its level allows and whatever a crisis would do.
    if (heldAt !== null) {
      for (const house of houses) if (house.pop !== heldAt) settle(house, heldAt);
      await save();
      return { arrived: 0, houses: 0 };
    }

    const { average } = appealOfHouses(houses, await this.citizensByHouse());
    const { level } = prestigeOf({ inhabitants: houses.reduce((sum, { pop }) => sum + pop, 0), partners, appeal: average });
    const prestige = prestigeFacts(level);

    const moved = { arrived: 0, houses: 0 };
    const arrive = (house) => {
      const count = Math.min(HOUSE_GROUP, roomOf(house));
      settle(house, house.pop + count);
      change(house, { movedIn: { turn, count } });
      moved.arrived += count;
      moved.houses += 1;
    };
    for (const house of houses) {
      const ceiling = maxPopulationForLevel(house.level, residentialGroupOfType(house.type));
      if (house.pop > ceiling) settle(house, ceiling);
      const booking = house.booking ?? null;
      if (booking === null) continue;
      if (!canTakeGroup(house)) change(house, { booking: null });
      else if (turn >= booking.due) arrive(house);
    }

    // The list is kept on the founders' house: a hamlet they do not live in has none.
    const camp = foundersHouseOf(houses);
    const before = camp?.applicants ?? {};
    const applicants = { ...before };
    const places = camp ? prestige?.waitingGroups ?? 0 : 0;
    const byWaiting = (sign) => (a, b) => sign * ((applicants[a] ?? 0) - (applicants[b] ?? 0)) || compareIds(a, b);
    // A city that attracts less loses the last of the longest list.
    while (waitingIn(applicants) > places) applicants[Object.keys(applicants).sort(byWaiting(-1))[0]] -= 1;
    for (const house of houses) {
      const group = residentialGroupOfType(house.type);
      if (!(applicants[group] > 0) || !isOnOffer(house, turn)) continue;
      applicants[group] -= 1;
      arrive(house);
    }
    if (prestige && turn % prestige.everyDays === 0) {
      const free = houses.find((house) => isOnOffer(house, turn));
      const standing = [...new Set(houses.filter((house) => house !== camp).map(({ type }) => residentialGroupOfType(type)))].sort(byWaiting(1));
      if (free) change(free, { booking: { due: turn + ARRIVAL_DELAY_DAYS, count: Math.min(HOUSE_GROUP, roomOf(free)), by: 'renown', cityId: null, since: turn } });
      else if (standing.length > 0 && waitingIn(applicants) < places) applicants[standing[0]] = (applicants[standing[0]] ?? 0) + 1;
    }
    const waiting = Object.fromEntries(Object.entries(applicants).filter(([, groups]) => groups > 0).sort(([a], [b]) => compareIds(a, b)));
    if (camp && JSON.stringify(waiting) !== JSON.stringify(before)) change(camp, { applicants: waiting });
    await save();
    return moved;
  }
}
