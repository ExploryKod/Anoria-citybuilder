import { hasResourceRole } from '../../domain/policies/ResourceRolePolicy.js';
import { depositKindsOf } from '../../../../shared/building-catalog/depositQueries.js';
import { getBuildingDefinition } from '../../../../shared/building-catalog/buildingCatalog.js';
import { crewFactsOf } from '../../../../shared/building-catalog/siteCrewQueries.js';
import { houseHoldsSkill } from '../../../../shared/population/workforceQueries.js';
import { instanceIdFromHouseRow } from '../../../../shared/building-identity/index.js';

/**
 * Live index of placed buildings relevant to placement-requirement checks
 * (canPlaceBuildingAtTileWithSupplyRules) and link maintenance
 * (syncSupplyLinksAfterBuildingChange). Generic — indexes by catalog role
 * ('hub', 'distributor'), not a hardcoded windmill/market type check, so a
 * future hub type (warehouse, granary, ...) needs no new index.
 *
 * @type {Array<{ id: string, type: string, x: number, y: number, roadCount: number, linkedDistributors: object[] }>}
 */
let hubs = [];

/** @type {Array<{ id: string, type: string, x: number, y: number, supplyHubId: string | null }>} */
let distributors = [];

/**
 * Placed natural resources (trees, ...) — what a raw-material producer's
 * `source` catalog fact is matched against, at placement time.
 * @type {Array<{ id: string, type: string, x: number, y: number }>}
 */
let naturalResources = [];

/** The houses, the level they reached and who lives there: which skills the hamlet holds. @type {Array<{ type: string, level: number, pop: number }>} */
let houses = [];

/** The types of the construction companies that stand. @type {string[]} */
let siteCompanies = [];

/**
 * @param {object[]} rows - Dexie building rows
 */
export function refreshSupplyPlacementIndex(rows = []) {
  hubs = rows
    .filter((row) => hasResourceRole(row.type, 'hub'))
    .map((row) => ({
      id: instanceIdFromHouseRow(row),
      type: row.type,
      x: row.x ?? 0,
      y: row.y ?? 0,
      roadCount: row.roads ?? 0,
      linkedDistributors: row.linkedDistributors ?? [],
    }));

  naturalResources = rows
    .filter((row) => depositKindsOf(row.type).length > 0 && row.x != null && row.y != null)
    .map((row) => ({ id: instanceIdFromHouseRow(row), type: row.type, x: row.x, y: row.y, stocks: row.stocks ?? {} }));

  houses = rows.filter((row) => getBuildingDefinition(row.type)?.residentialGroup).map((row) => ({ type: row.type, level: row.level, pop: row.pop }));

  siteCompanies = rows.map((row) => row.type).filter((type) => crewFactsOf(type) !== null);

  distributors = rows
    .filter((row) => hasResourceRole(row.type, 'distributor'))
    .map((row) => ({
      id: instanceIdFromHouseRow(row),
      type: row.type,
      x: row.x ?? 0,
      y: row.y ?? 0,
      supplyHubId: row.supplyHubId ?? null,
    }));
}

export function getSupplyPlacementHubs() {
  return hubs;
}

export function getSupplyPlacementNaturalResources() {
  return naturalResources;
}

export function getSupplyPlacementDistributors() {
  return distributors;
}

/** Whether residents of the hamlet hold this skill: a house with people in it, at the level that gives it. @param {string} skill */
export function hamletHoldsSkill(skill) {
  return houses.some(({ type, level, pop }) => {
    if (!Number.isInteger(level)) throw new Error(`[placement index] a house "${type}" does not say its level (${level})`);
    if (!Number.isInteger(pop)) throw new Error(`[placement index] a house "${type}" does not say its residents (${pop})`);
    return pop > 0 && houseHoldsSkill(type, level, skill);
  });
}

/** The types of the construction companies that stand in the hamlet (they take the places the founders leave on a site). */
export function getPlacedSiteCompanies() {
  return siteCompanies;
}

export function hasSupplyPlacementHub() {
  return hubs.length > 0;
}

/** @internal Tests only */
export function resetSupplyPlacementIndexForTests() {
  hubs = [];
  distributors = [];
  houses = [];
  siteCompanies = [];
}
