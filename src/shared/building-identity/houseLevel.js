import { BUILDING_KIND_HOUSE, resolveBuildingKind } from './BuildingKind.js';

/** The level a house is built at. */
export const BUILT_HOUSE_LEVEL = 1;

/**
 * The stored level of a house. Every house carries one from the moment it is built: a row without it is refused, never read as some level.
 * @param {{ id?: string, instanceId?: string, type?: string, level?: number }} house
 */
export function houseLevelOf(house) {
  if (!Number.isInteger(house.level) || house.level < 1) {
    throw new Error(`[house-level] house ${house.instanceId ?? house.id} (${house.type}) has no valid level: ${house.level}`);
  }
  return house.level;
}

/** The level of any building row: a house's own, or undefined for a building that is no house (it has none). */
export function levelOfRow(row) {
  return resolveBuildingKind(row.type) === BUILDING_KIND_HOUSE ? houseLevelOf(row) : undefined;
}
