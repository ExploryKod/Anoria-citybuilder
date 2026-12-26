import { DexieHousingBuildingRepository } from '../contexts/housing/infrastructure/dexie/DexieHousingBuildingRepository.js';
import { WelcomeHouseGroups } from '../contexts/housing/application/commands/growth/WelcomeHouseGroups.js';
import { SendExplorers } from '../contexts/housing/application/commands/growth/SendExplorers.js';
import { SearchTenants } from '../contexts/housing/application/commands/growth/SearchTenants.js';
import { WatchWealthyHouses } from '../contexts/housing/application/commands/departure/WatchWealthyHouses.js';
import { TimeManager } from '../shared/time/TimeManager.js';
import { monthNumberOf } from '../shared/time/TimeCalendar.js';
import { DexieHouseHistoryRepository } from '../contexts/housing/infrastructure/dexie/DexieHouseHistoryRepository.js';
import { DescribePrestige } from '../contexts/housing/application/queries/DescribePrestige.js';
import { RunDepartures } from '../contexts/housing/application/commands/departure/RunDepartures.js';
import { EvolveHouseBuilding } from '../contexts/housing/application/commands/evolution/EvolveHouseBuilding.js';
import { EvolveAllHouseBuildings } from '../contexts/housing/application/commands/evolution/EvolveAllHouseBuildings.js';
import { GetCityPopulationSummary } from '../contexts/housing/application/queries/GetCityPopulationSummary.js';
import { GetFamishedPopulation } from '../contexts/housing/application/queries/GetFamishedPopulation.js';
import { GetCityFoodSupply } from '../contexts/housing/application/queries/GetCityFoodSupply.js';
import { GetResidentialHouseAtTile } from '../contexts/housing/application/queries/GetResidentialHouseAtTile.js';
import { EvaluateHouseFoodAffluence } from '../contexts/housing/application/queries/EvaluateHouseFoodAffluence.js';
import {
  getCitizenSkillsForHouse,
  houseCitizenHasSkillAtLevel,
  residentialGroupForHouseType,
} from '../contexts/housing/domain/policies/GroupSkillPolicy.js';
import { computeHouseCitizenComposition } from '../contexts/housing/domain/policies/HouseCitizenCompositionPolicy.js';
import { requireActiveHamletId } from '../core/persistence/hamlet/hamletSession.js';
import { BUILDING_KIND_HOUSE, resolveBuildingKind } from '../shared/building-identity/index.js';
import { getOrCreateCitizenRegistry } from './citizenRegistry.js';
import { EvolveHealthOfHouses } from '../contexts/housing/application/commands/health/EvolveHealthOfHouses.js';
import { DescribeHouseHealth } from '../contexts/housing/application/queries/DescribeHouseHealth.js';
import { houseLevelOf } from '../shared/building-identity/houseLevel.js';

/**
 * Composition root — Housing bounded context.
 *
 * @param {object} [deps]
 * @param {import('../contexts/housing/application/ports/HousingBuildingRepository.js').HousingBuildingRepository} [deps.housingBuildingRepository]
 *   Tests : injecter un fake in-memory, ou utiliser core/db + resetHousingContextForTests().
 */
export function createHousingContext({ housingBuildingRepository } = {}) {
  const citizens = getOrCreateCitizenRegistry();
  const housingBuildingRepositoryImpl =
    housingBuildingRepository ?? new DexieHousingBuildingRepository({ citizens });
  // The deaths of poor health are drawn here, from the browser's random: the composition gives it, the command has none of its own.
  const evolveHealthOfHouses = new EvolveHealthOfHouses(housingBuildingRepositoryImpl, citizens, Math.random);
  const describeHouseHealth = new DescribeHouseHealth(housingBuildingRepositoryImpl, citizens);
  const citizensByHouse = () => citizens.forHamlet(requireActiveHamletId());
  const welcomeHouseGroups = new WelcomeHouseGroups(housingBuildingRepositoryImpl, citizensByHouse);
  const watchWealthyHouses = new WatchWealthyHouses(housingBuildingRepositoryImpl, citizensByHouse);
  const runDepartures = new RunDepartures(housingBuildingRepositoryImpl, citizensByHouse);
  const houseHistory = new DexieHouseHistoryRepository();
  const describePrestige = new DescribePrestige(housingBuildingRepositoryImpl, citizensByHouse);
  /** What the moves need of the other contexts, registered by the composition (`setMovePorts`). */
  let movePorts = null;
  const requireMovePorts = () => {
    if (!movePorts) throw new Error('[housing] the moves were not wired (setMovePorts): who trades with the city, who explores and what those who leave take along are not known');
    return movePorts;
  };
  const evolveHouseBuilding = new EvolveHouseBuilding(housingBuildingRepositoryImpl);
  const evolveAllHouseBuildings = new EvolveAllHouseBuildings(
    housingBuildingRepositoryImpl,
    evolveHouseBuilding
  );
  const getCityPopulationSummaryQuery = new GetCityPopulationSummary(
    housingBuildingRepositoryImpl
  );
  const getResidentialHouseAtTileQuery = new GetResidentialHouseAtTile(
    housingBuildingRepositoryImpl
  );
  const getFamishedPopulationQuery = new GetFamishedPopulation(
    housingBuildingRepositoryImpl
  );
  const getCityFoodSupplyQuery = new GetCityFoodSupply(
    housingBuildingRepositoryImpl
  );
  const evaluateHouseFoodAffluenceQuery = new EvaluateHouseFoodAffluence();

  return {
    housingBuildingRepository: housingBuildingRepositoryImpl,
    evolveHouseBuilding,
    /** @param {(house: object) => Promise<boolean>} check whether a warehouse is within reach of the house's activity */
    setActivityAccessCheck: (check) => {
      welcomeHouseGroups.setActivityAccessCheck(check);
      evolveHouseBuilding.setActivityAccessCheck(check);
    },
    /** @param {() => Promise<boolean>} check whether the cheat lifting every house to its highest level is allowed and on */
    setLevelsUnlockedCheck: (check) => evolveHouseBuilding.setLevelsUnlockedCheck(check),
    /** @param {() => Promise<number | null>} check the inhabitants every house is held at (cheat MaxPop<n>), or null */
    setPopulationOverrideCheck: (check) => {
      welcomeHouseGroups.setPopulationOverrideCheck(check);
      evolveHouseBuilding.setPopulationOverrideCheck(check);
    },
    /** The inhabitants every house is held at (cheat MaxPop<n>, when allowed and on), or null: what the house panel shows as its ceiling. */
    getPopulationOverride: () => welcomeHouseGroups.populationOverrideCheck(),
    /**
     * @param {{
     *   countPartners: () => Promise<number>,
     *   isFit: (citizen: object, houseType: string) => boolean,
     *   explorersByHouse: () => Promise<Map<string, number>>,
     *   packProvisions: (params: { houseId: string, turn: number, groups: number, staying: number }) => Promise<{ groups: number, fields: object } | null>,
     *   payExplorer: (params: { turn: number, houseId: string, cityId: string }) => Promise<boolean>,
     *   welcomeWealthy: (params: { turn: number, houses: ReadonlyArray<{ id: string, type: string, level: number }> }) => Promise<void>,
     *   householdMoney: (houseId: string) => Promise<number>,
     *   payTenantSearch: (params: { turn: number, houseId: string, cityId: string }) => Promise<boolean>,
     *   settleEmigration: (params: { time: number, stage: 'day' | 'month', leavers: ReadonlyArray<{ houseId: string, left: number, before: number }> }) => Promise<void>,
     * }} ports
     */
    setMovePorts(ports) {
      movePorts = ports;
    },
    evolveAllHouseBuildings,
    getCityPopulationSummaryQuery,
    getResidentialHouseAtTileQuery,
    getFamishedPopulationQuery,
    getCityFoodSupplyQuery,
    evaluateHouseFoodAffluenceQuery,

    /** @param {{ turn: number, monthKey: number, periodKey: number, deathsEnabled: boolean }} params judges each house once per month: see EvolveHealthOfHouses */
    async evolveHealthOfHouses({ turn, monthKey, periodKey, deathsEnabled }) {
      return evolveHealthOfHouses.execute({ turn, monthKey, periodKey, deathsEnabled });
    },

    /** @param {{ houseId: string, periodKey: number }} params the house's environment (its histogram) and its inhabitants' average health */
    async describeHouseHealth({ houseId, periodKey }) {
      return describeHouseHealth.ofHouse({ houseId, periodKey });
    },

    /** @param {{ periodKey: number }} params the hamlet's average health over its inhabitants, how many they are and its environment (null while nobody lives there) */
    async getCityHealth({ periodKey }) {
      return describeHouseHealth.ofHamlet({ periodKey });
    },

    /** How many citizens of the hamlet are ill and how gravely, in the body and in the mind (the HUD's four counts): a light reading, cheap enough for every turn. */
    async describeIllness() {
      return describeHouseHealth.illnessOfHamlet();
    },

    /**
     * The people in a building: the residents of a house, the workers of a workplace (those whose job is there).
     * @param {{ instanceId: string, type: string }} row
     */
    async citizensInside(row) {
      const byHouse = await citizens.forHamlet(requireActiveHamletId());
      if (resolveBuildingKind(row.type) === BUILDING_KIND_HOUSE) return byHouse.get(row.instanceId) ?? [];
      return [...byHouse.values()].flat().filter((citizen) => citizen.workplaceId === row.instanceId);
    },

    /** Citizens who died in an accident leave the game, with their place in their house, which mourns them. @param {ReadonlyArray<object>} dead @param {number} turn */
    async killCitizens(dead, turn) {
      return housingBuildingRepositoryImpl.removeDeadCitizens(dead, turn);
    },

    /** People move in all at once (the founders of a new game), without waiting for a group. @param {{ houseId: string, count: number, turn: number }} params */
    async settleResidents({ houseId, count, turn }) {
      return housingBuildingRepositoryImpl.saveArrivals(houseId, { pop: count, livedInSince: turn });
    },

    /** The moves of a day: the groups that lost patience leave with their money, those who had booked arrive, the explorers go and come. @param {{ turn: number }} params */
    async moveHouseGroups({ turn }) {
      const ports = requireMovePorts();
      const { leavers } = await runDepartures.executeDay({ turn });
      await ports.settleEmigration({ time: turn, stage: 'day', leavers });
      const { wealthy } = await welcomeHouseGroups.execute({ turn, partners: await ports.countPartners(), periodKey: monthNumberOf(TimeManager.getTimeInfo(turn)) });
      if (wealthy.length > 0) {
        const houses = await housingBuildingRepositoryImpl.findResidentialHouses();
        await ports.welcomeWealthy({ turn, houses: wealthy.map((id) => houses.find((house) => house.id === id)) });
      }
      // The cheat that holds every house at a number has no place to offer.
      if ((await welcomeHouseGroups.populationOverrideCheck()) !== null) return;
      await new SendExplorers({
        repository: housingBuildingRepositoryImpl, citizensByHouse,
        isFit: ports.isFit, explorersByHouse: ports.explorersByHouse, packProvisions: ports.packProvisions, pay: ports.payExplorer,
      }).execute({ turn });
    },

    /** The founders' property company sends somebody out to find tenants for one of its houses (SearchTenants.js). @param {{ turn: number, houseId: string }} params */
    async searchTenants({ turn, houseId }) {
      const ports = requireMovePorts();
      return new SearchTenants({
        repository: housingBuildingRepositoryImpl, citizensByHouse, isFit: ports.isFit, packProvisions: ports.packProvisions, pay: ports.payTenantSearch,
      }).execute({ turn, houseId });
    },

    /** Who came to live in a house and who left it. @param {Parameters<DexieHouseHistoryRepository['record']>[0]} moves */
    recordHouseMoves: (moves) => houseHistory.record(moves),

    /** The same, for one house, the latest first. @param {string} houseId */
    listHouseMoves: (houseId) => houseHistory.listOf(houseId),

    /** How known and attractive the hamlet is, who is about to come and who waits for a house (DescribePrestige.js). @param {{ turn: number }} params */
    async describePrestige({ turn }) {
      const ports = requireMovePorts();
      return describePrestige.execute({ turn, partners: await ports.countPartners(), ready: await ports.explorersByHouse() });
    },

    /** @param {{ monthKey: number, turn: number, signals: Record<string, Map<string, number>> }} params */
    async runMonthlyDepartures({ monthKey, turn, signals }) {
      const disappointed = await watchWealthyHouses.execute({ monthKey, moneyOf: requireMovePorts().householdMoney });
      const left = await runDepartures.executeMonth({ monthKey, turn, signals: { ...signals, disappointed } });
      await requireMovePorts().settleEmigration({ time: turn, stage: 'month', leavers: left.leavers });
      return left;
    },

    async evolveHouseBuilding(houseId) {
      return evolveHouseBuilding.execute({ houseId });
    },

    async evolveAllHouseBuildings({ periodKey } = {}) {
      return evolveAllHouseBuildings.execute({ periodKey });
    },

    async getCityPopulationSummary() {
      return getCityPopulationSummaryQuery.execute();
    },

    async getResidentialHouseAt({ x, y }) {
      return getResidentialHouseAtTileQuery.execute({ x, y });
    },

    /** Every residential house by each tile of its footprint (keyed "x,y"), from one read: what the scene asks tile by tile otherwise. */
    async getResidentialHouseTileIndex() {
      return housingBuildingRepositoryImpl.indexResidentialByTile();
    },

    async getFamishedPopulation() {
      return getFamishedPopulationQuery.execute();
    },

    async getCityFoodSupply() {
      return getCityFoodSupplyQuery.execute();
    },

    evaluateHouseFoodAffluence({ stocks, population = 0 }) {
      return evaluateHouseFoodAffluenceQuery.execute({ stocks, population });
    },

    /**
     * @param {{ type?: string, level?: number }} house
     * @returns {ReadonlyArray<string>}
     */
    getCitizenSkillsForLaborSource(house) {
      return getCitizenSkillsForHouse({
        level: houseLevelOf(house),
        residentialGroup: residentialGroupForHouseType(house.type),
      });
    },

    /**
     * @param {{ type?: string, level?: number }} house
     * @param {string} skillKey
     * @param {number} [requiredLevel]
     * @returns {boolean}
     */
    citizenProvidesSkillAtLevel(house, skillKey, requiredLevel) {
      return houseCitizenHasSkillAtLevel(
        { level: houseLevelOf(house), residentialGroup: residentialGroupForHouseType(house.type) },
        skillKey,
        requiredLevel,
      );
    },

    /**
     * @param {{ level: 1 | 2, pop: number, buildingType: string, residentialGroup: string | null }} params
     */
    getHouseCitizenComposition(params) {
      return computeHouseCitizenComposition(params);
    },
  };
}

/** @type {ReturnType<typeof createHousingContext> | null} */
let sharedHousing = null;

export function getOrCreateHousingContext() {
  if (!sharedHousing) {
    sharedHousing = createHousingContext();
  }
  return sharedHousing;
}

/** @internal Tests only */
export function resetHousingContextForTests() {
  sharedHousing = null;
}
