import { describe, test, expect, afterEach } from '@jest/globals';
import { canPlaceBuildingAtTileWithSupplyRules } from '../../src/composition/canPlaceBuildingAtTileWithSupplyRules.js';
import { refreshSupplyPlacementIndex, resetSupplyPlacementIndexForTests } from '../../src/contexts/supply/infrastructure/presentation/SupplyPlacementIndex.js';

// The dirt path is anybody's; paving asks artisans who have reached the level that gives the trade.
const place = (buildingType, standing) => canPlaceBuildingAtTileWithSupplyRules({ city: { size: 1, tiles: [[{ buildingId: standing }]] }, x: 0, y: 0, buildingType, assetCatalog: {} });
const artisansAt = (level, pop = 1) => refreshSupplyPlacementIndex([{ instanceId: 'house', type: 'House-Red', x: 0, y: 0, level, pop }]);

describe('the skill a road asks', () => {
  afterEach(resetSupplyPlacementIndexForTests);

  test('a dirt path needs nobody; stone waits for artisans, macadam for their second level, and each replaces the road below', () => {
    expect(place('DirtPath-001').ok).toBe(true);
    artisansAt(1, 0);
    expect(place('StonePath-001', 'DirtPath-001')).toMatchObject({ ok: false, reason: 'builder_skill_missing' });
    artisansAt(1);
    expect(place('StonePath-001', 'DirtPath-001').ok).toBe(true);
    expect(place('MacadamRoad-001', 'StonePath-001')).toMatchObject({ ok: false, reason: 'builder_skill_missing' });
    artisansAt(2);
    expect(place('MacadamRoad-001', 'StonePath-001').ok).toBe(true);
  });

  test('a stone tile a path joins changes shape without the skill', () => {
    expect(place('StonePath-Tee-001', 'StonePath-001').ok).toBe(true);
  });
});
