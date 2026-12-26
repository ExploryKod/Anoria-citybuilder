import { maxPopulationForLevel, residentialGroupOfType } from '../../../domain/policies/HouseCapacityPolicy.js';
import { canTakeGroup, isOnOffer, roomOf } from '../../../domain/policies/HouseCallPolicy.js';
import { ARRIVAL_DELAY_DAYS, HOUSE_GROUP } from '../../../../../shared/population/HouseMovesCatalog.js';
import { promisesNobleHome } from '../../../domain/policies/WealthyHomePolicy.js';
import { TENT_LEVEL } from '../../../../../shared/building-identity/houseLevel.js';
import { prestigeFacts } from '../../../../../shared/population/PrestigePolicy.js';
import { foundersHouseOf } from '../../../../../shared/population/workforceQueries.js';
import { compareIds } from '../../../../../shared/ordering/compareIds.js';
import { prestigeOfHouses } from '../../queries/DescribePrestige.js';

const waitingIn = (applicants) => Object.values(applicants).reduce((sum, groups) => sum + groups, 0);

/**
 * Command: once a day, the groups that move in (docs/gameplay/IMMIGRATION_AND_PRESTIGE.md). A house fills because somebody heard of the city: a group books a place, and arrives some days
 * later. An explorer brings one (SendExplorers.js); from the first level of prestige groups also decide by themselves, and from the fourth those who find every house taken wait for one to be
 * built, by social category: a house that stands is then filled at once.
 *
 * `house.booking = { due, count, by, cityId, since }`: the group that will come, and who told it (`BOOKING_ORIGINS`); `house.movedIn = { turn, count }`: who came last, for the map and the
 * messages; `house.livedInSince`: the day the household that lives there began (its accounts and its rent start there). `house.wealthy`: the household came rich (ImmigrationCatalog.js): it buys the house and lives on its fortune until a noble trade is open to it (WatchWealthyHouses.js). The founders' house keeps `applicants`: the groups waiting, by category.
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
    /**
     * Whether a warehouse is within reach of a house's activity: Supply's to say, registered by the composition. Asked before that, it throws.
     * @type {(house: object) => Promise<boolean>}
     */
    this.activityAccessCheck = async () => { throw new Error('[housing] the activity-access check was never set: the composition must register it'); };
  }

  /** @param {(house: object) => Promise<boolean>} check */
  setActivityAccessCheck(check) {
    this.activityAccessCheck = check;
  }

  /** @param {() => Promise<number | null>} check the number every house is held at, or null */
  setPopulationOverrideCheck(check) {
    this.populationOverrideCheck = check;
  }

  /** @param {{ turn: number, partners: number, periodKey: number }} params `partners`: the cities the hamlet trades with now; `periodKey`: the number of the month (`monthNumberOf`) @returns {Promise<{ arrived: number, houses: number, wealthy: string[] }>} `wealthy`: the houses a rich group has just come to buy */
  async execute({ turn, partners, periodKey }) {
    if (!Number.isInteger(periodKey)) throw new Error(`[housing] who moves in depends on the month, got ${periodKey}`);
    const heldAt = await this.populationOverrideCheck();
    const houses = (await this.repository.findResidentialHouses()).map((house) => ({ ...house })).sort((a, b) => compareIds(a.id, b.id));
    const patches = new Map();
    const change = (house, fields) => {
      Object.assign(house, fields);
      patches.set(house.id, { ...patches.get(house.id), ...fields });
    };
    const save = async () => { for (const [id, fields] of patches) await this.repository.saveArrivals(id, fields); };
    const settle = (house, pop) => change(house, { pop, booking: null, ...(house.pop === 0 && pop > 0 ? { livedInSince: turn, awaiting: null, wealthy: house.booking?.by === 'wealth' } : {}) });

    // Cheat MaxPop<n>: every house holds exactly n inhabitants, at once, whatever its level allows and whatever a crisis would do.
    if (heldAt !== null) {
      for (const house of houses) if (house.pop !== heldAt) settle(house, heldAt);
      await save();
      return { arrived: 0, houses: 0, wealthy: [] };
    }

    const prestige = prestigeFacts(prestigeOfHouses(houses, await this.citizensByHouse(), partners).level);

    const moved = { arrived: 0, houses: 0, wealthy: [] };
    const arrive = (house) => {
      const count = Math.min(HOUSE_GROUP, roomOf(house));
      if (house.pop === 0 && house.booking?.by === 'wealth') moved.wealthy.push(house.id);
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
      if (!canTakeGroup(house, turn)) change(house, { booking: null });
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
      // A rich group buys an empty house, never a tent, where it will soon live as it means to; when there is none, the group that comes is like the others.
      const rich = prestige.wealthyEvery > 0 && Math.floor(turn / prestige.everyDays) % prestige.wealthyEvery === 0;
      let bought;
      for (const house of rich ? houses : []) {
        if (house.pop > 0 || house.level === TENT_LEVEL || !isOnOffer(house, turn)) continue;
        if (!promisesNobleHome(house, { houses, activityAccess: await this.activityAccessCheck(house), periodKey })) continue;
        bought = house;
        break;
      }
      const free = bought ?? houses.find((house) => isOnOffer(house, turn));
      const standing = [...new Set(houses.filter((house) => house !== camp).map(({ type }) => residentialGroupOfType(type)))].sort(byWaiting(1));
      if (free) change(free, { booking: { due: turn + ARRIVAL_DELAY_DAYS, count: Math.min(HOUSE_GROUP, roomOf(free)), by: bought ? 'wealth' : 'renown', cityId: null, since: turn } });
      else if (standing.length > 0 && waitingIn(applicants) < places) applicants[standing[0]] = (applicants[standing[0]] ?? 0) + 1;
    }
    const waiting = Object.fromEntries(Object.entries(applicants).filter(([, groups]) => groups > 0).sort(([a], [b]) => compareIds(a, b)));
    if (camp && JSON.stringify(waiting) !== JSON.stringify(before)) change(camp, { applicants: waiting });
    await save();
    return moved;
  }
}
