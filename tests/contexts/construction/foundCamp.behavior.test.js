import { describe, test, expect } from '@jest/globals';
import { FoundCamp } from '../../../src/contexts/construction/application/services/FoundCamp.js';
import { openTilesAround } from '../../../src/contexts/construction/domain/policies/OpenGroundPolicy.js';
import { buildingPlacementCatalog } from '../../../src/shared/building-catalog/index.js';
import { getFoundingCamp } from '../../../src/shared/gameplay/foundingCamp.js';
import { SOCIAL_CATEGORY } from '../../../src/shared/population/socialCategoryCatalog.js';

// A new game starts with the founders' camp: free, near the middle, on ground that can hold it, with room for its people.
const camp = getFoundingCamp();
const TREE = { elevation: 0, flat: true, obstacle: true, slope: null };

function cityOf(size, isTree = () => false) {
  return { size, tiles: Array.from({ length: size }, (_, x) => Array.from({ length: size }, (_, y) => (isTree(x, y) ? { relief: TREE } : {}))) };
}

function founding() {
  const written = [];
  const service = new FoundCamp({
    addRecord: async (record) => { written.push(record); return { success: true }; },
    getDefaultEmployees: () => ({}),
    assetCatalog: buildingPlacementCatalog,
  });
  return { written, found: (city) => service.execute({ city, camp, gameTurn: 0 }) };
}

describe('the founders\' camp of a new game', () => {
  test('it is the house of the administrators, and its founders fit in it', () => {
    expect(camp).toEqual({ buildingType: 'House-Mayor', founders: 6 });
    expect(camp.founders).toBeLessThanOrEqual(SOCIAL_CATEGORY.administrators.tiers[1].maxPopulation);
  });

  test('it stands in the middle of the map and costs nothing', async () => {
    const city = cityOf(16);
    const { written, found } = founding();
    const { instanceId, x, y } = await found(city);
    expect([x, y]).toEqual([7, 7]);
    expect(written).toEqual([expect.objectContaining({ instanceId, type: 'House-Mayor', price: 0, x: 7, y: 7, footprintWidth: 2, footprintHeight: 2 })]);
    expect(city.tiles[8][8]).toMatchObject({ buildingId: 'House-Mayor', instanceId });
  });

  test('trees push it aside, to a spot with a free tile for each founder', async () => {
    const city = cityOf(16, (x, y) => x >= 4 && x <= 11 && y >= 4 && y <= 11);
    const { x, y } = await founding().found(city);
    expect(openTilesAround({ city, x, y, width: 2, height: 2 }).length).toBeGreaterThanOrEqual(camp.founders);
  });

  test('a map that cannot hold it stops the start, saying why', async () => {
    await expect(founding().found(cityOf(4, () => true))).rejects.toThrow(/no spot/);
  });
});
