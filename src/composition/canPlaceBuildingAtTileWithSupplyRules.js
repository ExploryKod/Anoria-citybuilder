import { canPlaceBuildingAtTile } from '../contexts/construction/domain/policies/FootprintAvailabilityPolicy.js';
import { canPlaceBuildingAt } from '../contexts/supply/domain/policies/PlacementRequirementPolicy.js';
import { getBuildingDefinition } from '../shared/building-catalog/buildingCatalog.js';
import { isRoadType, roadToolOf, skillToBuildRoad } from '../shared/building-catalog/roadQueries.js';
import {
  getSupplyPlacementHubs,
  getSupplyPlacementNaturalResources,
  hamletHoldsSkill,
} from '../contexts/supply/infrastructure/presentation/SupplyPlacementIndex.js';

/**
 * How many buildings of each type the hamlet holds (one per instance, whatever its footprint).
 * @param {object} city
 * @param {{ ordered: boolean }} options whether those still being built count too: they do against a limit, not as a building another one needs
 */
function placedCountsOf(city, { ordered }) {
  const instances = new Map();
  for (const column of city.tiles ?? []) {
    for (const tile of column ?? []) {
      if (tile?.buildingId && tile.instanceId) instances.set(tile.instanceId, tile.buildingId);
      if (ordered && tile?.site) instances.set(tile.site.id, tile.site.type);
    }
  }
  const counts = new Map();
  for (const type of instances.values()) counts.set(type, (counts.get(type) ?? 0) + 1);
  return counts;
}

/** Whether the type's placement requirement limits how many may stand for each hub (`maxPerHub`): only then is the hamlet scanned for how many stand. */
function limitedPerHub(buildingType) {
  return (getBuildingDefinition(buildingType)?.placementRequires ?? []).some((requirement) => requirement.maxPerHub != null);
}

/**
 * Two facts of the catalog about how many of a building the hamlet holds: `requiresPlaced` (other types that must be there first: every
 * house waits for the mayor's house) and `maxPerHamlet` (the mayor's house is unique). The hamlet is scanned only for a type that declares one.
 * @returns {'building_missing' | 'building_limit' | null} why the placement is refused, or null
 */
function placedCountRefusal(city, buildingType) {
  const definition = getBuildingDefinition(buildingType);
  const required = definition?.requiresPlaced ?? [];
  const limit = definition?.maxPerHamlet;
  if (required.length === 0 && limit === undefined) return null;
  const standing = placedCountsOf(city, { ordered: false });
  if (required.some((type) => (standing.get(type) ?? 0) === 0)) return 'building_missing';
  if (limit !== undefined && (placedCountsOf(city, { ordered: true }).get(buildingType) ?? 0) >= limit) return 'building_limit';
  return null;
}

/**
 * The skill a road asks of the hamlet (the catalog's `builtWithSkill`). A tile that already is that road only changes shape: it asks nothing.
 * @returns {'builder_skill_missing' | null}
 */
function builderSkillRefusal({ city, x, y, buildingType }) {
  if (!isRoadType(buildingType)) return null;
  const skill = skillToBuildRoad(buildingType);
  if (!skill) return null;
  const standing = city.tiles[x][y].buildingId;
  if (standing && isRoadType(standing) && roadToolOf(standing) === roadToolOf(buildingType)) return null;
  return hamletHoldsSkill(skill) ? null : 'builder_skill_missing';
}

/**
 * Footprint + supply placement-requirement gate (sync, for ghost preview).
 * Generic — driven by the building's own `placementRequires` catalog fact
 * (see buildingCatalog.js / PlacementRequirementPolicy.js), not a hardcoded
 * "is this a market" check. A type with no requirement just passes through.
 *
 * @param {object} params
 * @param {{ size: number, tiles: object[][] }} params.city
 * @param {number} params.x
 * @param {number} params.y
 * @param {string} params.buildingType
 * @param {Record<string, { gridSize?: number }>} params.assetCatalog
 * @returns {{ ok: boolean, reason?: string, gridSize: number, ownerWindmillId?: string }}
 */
export function canPlaceBuildingAtTileWithSupplyRules(params) {
  const base = canPlaceBuildingAtTile(params);
  if (!base.ok) {
    return base;
  }

  const countRefusal = placedCountRefusal(params.city, params.buildingType);
  if (countRefusal) {
    return { ...base, ok: false, reason: countRefusal };
  }

  const skillRefusal = builderSkillRefusal(params);
  if (skillRefusal) return { ...base, ok: false, reason: skillRefusal };

  const requirementCheck = canPlaceBuildingAt({
    x: params.x,
    y: params.y,
    buildingType: params.buildingType,
    candidates: getSupplyPlacementHubs(),
    naturalCandidates: getSupplyPlacementNaturalResources(),
    placedCount: limitedPerHub(params.buildingType) ? (placedCountsOf(params.city, { ordered: true }).get(params.buildingType) ?? 0) : undefined,
  });

  if (!requirementCheck.ok) {
    return {
      ...base,
      ok: false,
      reason: requirementCheck.reason,
    };
  }

  return {
    ...base,
    ok: true,
    ownerWindmillId: requirementCheck.ownerId,
  };
}
