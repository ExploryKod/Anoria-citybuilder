import { canPlaceBuildingAtTile, groundRefusal, isAreaAvailableForBuilding, isRoadBuildingType, resolveFootprintDimensions } from './FootprintAvailabilityPolicy.js';

/** How far from a building its people stand, in tiles. */
export const STANDING_RADIUS = 3;

/**
 * The free tiles around a footprint, the nearest first: flat ground with no building, no road, no tree or rock, no plot for sale. This is where people can stand.
 * @param {object} params
 * @param {{ size: number, tiles: object[][] }} params.city
 * @param {number} params.x the footprint's lowest corner
 * @param {number} params.y
 * @param {number} params.width
 * @param {number} params.height
 * @returns {Array<{ x: number, y: number }>}
 */
export function openTilesAround({ city, x, y, width, height }) {
  const centerX = x + (width - 1) / 2;
  const centerY = y + (height - 1) / 2;
  const tiles = [];
  for (let tx = x - STANDING_RADIUS; tx < x + width + STANDING_RADIUS; tx += 1) {
    for (let ty = y - STANDING_RADIUS; ty < y + height + STANDING_RADIUS; ty += 1) {
      const inside = tx >= x && tx < x + width && ty >= y && ty < y + height;
      if (inside || !isAreaAvailableForBuilding(city, tx, ty, 1) || groundRefusal(city, tx, ty, 1)) continue;
      tiles.push({ x: tx, y: ty });
    }
  }
  const distance = (tile) => Math.hypot(tile.x - centerX, tile.y - centerY);
  return tiles.sort((a, b) => distance(a) - distance(b));
}

/**
 * Whether someone on foot can cross a tile: a road, or free ground, for sale or not.
 * @param {{ city: { size: number, tiles: object[][] }, x: number, y: number }} params
 */
export function isWalkable({ city, x, y }) {
  const tile = city.tiles[x]?.[y];
  if (!tile) return false;
  if (isRoadBuildingType(tile.buildingId)) return true;
  return isAreaAvailableForBuilding(city, x, y, 1) && [null, 'ground_plot'].includes(groundRefusal(city, x, y, 1));
}

/**
 * Where the founders set up their camp: the spot nearest to the middle of the map that can hold it and leaves `people` free tiles around it, or, on a map too full
 * for that, the nearest spot that can hold it. A map with no spot at all throws: the game cannot start on it.
 * @param {{ city: { size: number, tiles: object[][] }, buildingType: string, assetCatalog: object, people: number }} params
 * @returns {{ x: number, y: number }}
 */
export function findCampSite({ city, buildingType, assetCatalog, people }) {
  const { width, height } = resolveFootprintDimensions(assetCatalog, buildingType);
  const middle = { x: (city.size - width) / 2, y: (city.size - height) / 2 };
  const spots = [];
  for (let x = 0; x < city.size; x += 1) {
    for (let y = 0; y < city.size; y += 1) {
      if (canPlaceBuildingAtTile({ city, x, y, buildingType, assetCatalog }).ok) spots.push({ x, y });
    }
  }
  if (spots.length === 0) throw new Error(`[founding camp] no spot of this ${city.size} x ${city.size} map can hold the camp ("${buildingType}")`);
  const distance = (spot) => Math.hypot(spot.x - middle.x, spot.y - middle.y);
  spots.sort((a, b) => distance(a) - distance(b));
  return spots.find((spot) => openTilesAround({ city, ...spot, width, height }).length >= people) ?? spots[0];
}
