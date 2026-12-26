import { getBuildingDefinition } from '../building-catalog/buildingCatalog.js';
import { SOCIAL_CATEGORY } from '../population/socialCategoryCatalog.js';
import { residentsCountOf } from '../population/residentsCount.js';
import { BUILDING_KIND_HOUSE, resolveBuildingKind } from './BuildingKind.js';

/** The level of a tent: a dwelling with no walls, which a building site turns into a house of the first level. */
export const TENT_LEVEL = 0;
export const FIRST_HOUSE_LEVEL = 1;

/** The level a dwelling starts at: the lowest its social category declares (a tent, but for the founders' camp). @param {string} type */
export function builtLevelOf(type) {
  const tiers = SOCIAL_CATEGORY[getBuildingDefinition(type)?.residentialGroup]?.tiers;
  if (!tiers) throw new Error(`[house-level] "${type}" is of no social category: the level it is built at is unknown`);
  return Math.min(...Object.keys(tiers).map(Number));
}

/**
 * The stored level of a house. Every house carries one from the moment it is built: a row without it is refused, never read as some level.
 * @param {{ id?: string, instanceId?: string, type?: string, level?: number }} house
 */
export function houseLevelOf(house) {
  if (!Number.isInteger(house.level) || house.level < TENT_LEVEL) {
    throw new Error(`[house-level] house ${house.instanceId ?? house.id} (${house.type}) has no valid level: ${house.level}`);
  }
  return house.level;
}

/** Whether people live there under canvas: no business, no rent, no upkeep. @param {{ type?: string, level?: number }} row any building's row */
export const isTent = (row) => resolveBuildingKind(row.type) === BUILDING_KIND_HOUSE && houseLevelOf(row) === TENT_LEVEL;

/** Whether somebody is there to run what the building makes: any workplace (its staff is judged apart), a house with walls and people in it. @param {{ type?: string, level?: number, pop?: number }} row */
export const hasMakers = (row) => resolveBuildingKind(row.type) !== BUILDING_KIND_HOUSE || (!isTent(row) && residentsCountOf(row) > 0);

/** The level of any building row: a house's own, or undefined for a building that is no house (it has none). */
export function levelOfRow(row) {
  return resolveBuildingKind(row.type) === BUILDING_KIND_HOUSE ? houseLevelOf(row) : undefined;
}
