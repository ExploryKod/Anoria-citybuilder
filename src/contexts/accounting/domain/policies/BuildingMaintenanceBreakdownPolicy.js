import { TENT_LEVEL } from '../../../../shared/building-identity/houseLevel.js';
import { isRoadType, roadToolOf } from '../../../../shared/building-catalog/roadQueries.js';
import { buildingCatalog } from '../../../../shared/building-catalog/buildingCatalog.js';
import { getResourceRoles } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import {
  BUILDING_KIND_FARM,
  BUILDING_KIND_HOUSE,
  BUILDING_KIND_MARKET,
  normalizeResidentialTypeLabel,
  resolveBuildingKind,
} from '../../../../shared/building-identity/index.js';

/**
 * Maintenance costs. A house, a hub or a resourceRole-less workplace (the bank) costs what its own catalog entry
 * declares (`accounting.maintenance` — see `houseMaintenanceCost`/`isIndustrialWorkplace` below); `Farm`,
 * `Market` and `Workplace` (a workshop, a school, a care, safety or leisure building) are category-level defaults
 * (no single building type owns them), so they stay declared locally. A building nobody works in (a decoration) costs nothing.
 */
const DEFAULT_MAINTENANCE_COSTS = Object.freeze({
  Farm: 2,
  Market: 2,
  Workplace: 2,
});

export { DEFAULT_MAINTENANCE_COSTS };

/**
 * What a tile of road costs to keep up: the fact of the road tool it is a piece of (a dirt path costs nothing).
 * @param {string} type
 * @returns {number}
 */
export function roadMaintenanceCost(type) {
  const tool = roadToolOf(type);
  const cost = buildingCatalog[tool].accounting?.maintenance;
  if (!Number.isFinite(cost)) throw new Error(`[BuildingMaintenanceBreakdownPolicy] the road tool "${tool}" declares no accounting.maintenance`);
  return cost;
}

/**
 * What a house of this type costs to maintain, as its catalog entry declares.
 * @param {string} type
 * @returns {number}
 */
export function houseMaintenanceCost(type) {
  const houseType = normalizeResidentialTypeLabel(type);
  const cost = buildingCatalog[houseType]?.accounting?.maintenance;
  if (!Number.isFinite(cost)) {
    throw new Error(`[BuildingMaintenanceBreakdownPolicy] house type "${houseType}" declares no accounting.maintenance`);
  }
  return cost;
}

/**
 * A hub (a goods warehouse, the trade warehouse, the windmill) or a resourceRole-less workplace (the bank) falls
 * into none of the categories above: its upkeep is its own catalog fact, same discipline as a house's
 * (`houseMaintenanceCost`) — this used to fall through to a silent 0 instead (Warehouse, TradeWarehouse and
 * Windmill-001 all paid no upkeep at all, unnoticed until the bank needed the same fact).
 * @param {string} type
 * @returns {boolean}
 */
function isIndustrialWorkplace(type) {
  const roles = getResourceRoles(type);
  if (roles.some((entry) => entry.role === 'hub')) return true;
  return roles.length === 0 && Boolean(buildingCatalog[type]?.employment);
}

/**
 * @param {string} type
 * @param {typeof DEFAULT_MAINTENANCE_COSTS} maintenanceCosts
 * @returns {{ category: 'roads'|'houses'|'farms'|'markets'|'industry'|null, cost: number }}
 */
function classifyMaintenanceBuilding(type, maintenanceCosts) {
  if (isRoadType(type)) {
    return { category: 'roads', cost: roadMaintenanceCost(type) };
  }
  const kind = resolveBuildingKind(type);
  if (kind === BUILDING_KIND_HOUSE) {
    return { category: 'houses', cost: houseMaintenanceCost(type) };
  }
  // A building that declares its own upkeep (the energy plants, which hand out a quantity and so read as markets by kind) pays that
  // and nothing else: the market default below is for a market that declares none.
  const declared = buildingCatalog[type]?.accounting?.maintenance;
  if (Number.isFinite(declared) && kind !== BUILDING_KIND_FARM) {
    return { category: 'industry', cost: declared };
  }
  if (kind === BUILDING_KIND_FARM) {
    return { category: 'farms', cost: maintenanceCosts.Farm };
  }
  if (kind === BUILDING_KIND_MARKET) {
    return { category: 'markets', cost: maintenanceCosts.Market };
  }
  if (isIndustrialWorkplace(type)) {
    const cost = buildingCatalog[type]?.accounting?.maintenance;
    if (!Number.isFinite(cost)) {
      throw new Error(`[BuildingMaintenanceBreakdownPolicy] "${type}" declares no accounting.maintenance`);
    }
    return { category: 'industry', cost };
  }
  const definition = buildingCatalog[type];
  if (definition?.employment) {
    return { category: definition.construction.category === 'farms' ? 'farms' : 'industry', cost: maintenanceCosts.Workplace };
  }
  return { category: null, cost: 0 };
}

/**
 * The family a building's upkeep (and its depreciation) belongs to: 'roads', 'houses', 'farms', 'markets', 'industry', or null for a building not maintained.
 * @param {string} type
 * @returns {'roads'|'houses'|'farms'|'markets'|'industry'|null}
 */
export function maintenanceCategoryOf(type) {
  return classifyMaintenanceBuilding(type, DEFAULT_MAINTENANCE_COSTS).category;
}

/**
 * What one building costs to maintain in a month, as the maintenance costs declare it (0 for a building not maintained).
 * @param {string} type
 * @param {number} [level] a house's: a tent has no walls to keep up
 * @returns {number}
 */
export function buildingMaintenanceCost(type, level) {
  if (level === TENT_LEVEL) return 0;
  return classifyMaintenanceBuilding(type, DEFAULT_MAINTENANCE_COSTS).cost;
}
