import { DexieHousingBuildingRepository } from '../contexts/housing/infrastructure/dexie/DexieHousingBuildingRepository.js';
import { GrowHousePopulation } from '../contexts/housing/application/commands/growth/GrowHousePopulation.js';
import { GrowAllHousePopulation } from '../contexts/housing/application/commands/growth/GrowAllHousePopulation.js';
import { RunMonthlyDepartures } from '../contexts/housing/application/commands/departure/RunMonthlyDepartures.js';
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
  const growHousePopulation = new GrowHousePopulation(housingBuildingRepositoryImpl);
  const growAllHousePopulation = new GrowAllHousePopulation(
    housingBuildingRepositoryImpl,
    growHousePopulation
  );
  const runMonthlyDepartures = new RunMonthlyDepartures(housingBuildingRepositoryImpl);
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
    growHousePopulation,
    growAllHousePopulation,
    evolveHouseBuilding,
    /** @param {(house: object) => Promise<boolean>} check whether a warehouse is within reach of the house's activity */
    setActivityAccessCheck: (check) => evolveHouseBuilding.setActivityAccessCheck(check),
    /** @param {() => Promise<boolean>} check whether the cheat lifting every house to its highest level is allowed and on */
    setLevelsUnlockedCheck: (check) => evolveHouseBuilding.setLevelsUnlockedCheck(check),
    /** @param {() => Promise<number | null>} check the inhabitants every house is held at (cheat MaxPop<n>), or null */
    setPopulationOverrideCheck: (check) => {
      growHousePopulation.setPopulationOverrideCheck(check);
      evolveHouseBuilding.setPopulationOverrideCheck(check);
    },
    /** The inhabitants every house is held at (cheat MaxPop<n>, when allowed and on), or null: what the house panel shows as its ceiling. */
    getPopulationOverride: () => growHousePopulation.populationOverrideCheck(),
    evolveAllHouseBuildings,
    getCityPopulationSummaryQuery,
    getResidentialHouseAtTileQuery,
    getFamishedPopulationQuery,
    getCityFoodSupplyQuery,
    evaluateHouseFoodAffluenceQuery,

    /** @param {{ monthKey: number, periodKey: number, deathsEnabled: boolean }} params judges each house once per month: see EvolveHealthOfHouses */
    async evolveHealthOfHouses({ monthKey, periodKey, deathsEnabled }) {
      return evolveHealthOfHouses.execute({ monthKey, periodKey, deathsEnabled });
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

    /** Citizens who died in an accident leave the game, with their place in their house. */
    async killCitizens(dead) {
      return housingBuildingRepositoryImpl.removeDeadCitizens(dead);
    },

    /** People move in all at once (the founders of a new game), instead of one a month. @param {{ houseId: string, count: number }} params */
    async settleResidents({ houseId, count }) {
      return housingBuildingRepositoryImpl.savePopulation(houseId, { pop: count });
    },

    async growHousePopulation(houseId, monthIndex, options = {}) {
      return growHousePopulation.execute({
        houseId,
        monthIndex,
        applyFamineLimits: options.applyFamineLimits === true,
      });
    },

    async growAllHousePopulation({ monthIndex, applyFamineLimits = false }) {
      return growAllHousePopulation.execute({ monthIndex, applyFamineLimits });
    },

    /** @param {{ monthKey: number, signals: Record<string, Map<string, number>> }} params */
    async runMonthlyDepartures({ monthKey, signals }) {
      return runMonthlyDepartures.execute({ monthKey, signals });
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
