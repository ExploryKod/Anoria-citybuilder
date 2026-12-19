import { TEST_HAMLET_ID } from '../helpers/testHamlet.js';
import {
  createBuildingInstanceId,
  canonicalizeHouseRecord,
} from '../../src/shared/building-identity/index.js';
import { BUILDING_KIND_HOUSE, resolveBuildingKind } from '../../src/shared/building-identity/BuildingKind.js';
import { BUILT_HOUSE_LEVEL } from '../../src/shared/building-identity/houseLevel.js';

/**
 * Build a canonical Dexie row for tests.
 *
 * @param {object} params
 * @param {string} params.type
 * @param {number} params.x
 * @param {number} params.y
 * @param {string} [params.instanceId]
 * @param {Record<string, unknown>} [params.extra]
 */
export function makeHouseRecord({ type, x, y, instanceId, extra = {} }) {
  // The record keeps the `pop` it was asked for (default 0): it is not stored on the row, `seedBuilding` gives the house that many citizens.
  return { pop: extra.pop ?? 0, ...canonicalizeHouseRecord({
    hamletId: TEST_HAMLET_ID,
    instanceId: instanceId ?? createBuildingInstanceId(),
    type,
    x,
    y,
    price: 10,
    pop: 0,
    stocks: { food: 0, cabbage: 0, wheat: 0, carrot: 0 },
    roads: 0,
    // As the game writes it: a house is built at level 1.
    ...(resolveBuildingKind(type) === BUILDING_KIND_HOUSE ? { level: BUILT_HOUSE_LEVEL } : {}),
    ...extra,
  }) };
}

export { createBuildingInstanceId };
