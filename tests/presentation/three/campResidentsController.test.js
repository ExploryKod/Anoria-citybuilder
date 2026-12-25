import { describe, test, expect } from '@jest/globals';
import * as THREE from 'three';
import { createCampResidentsController } from '../../../src/presentation/three/walkers/CampResidentsController.js';
import { openTilesAround } from '../../../src/contexts/construction/domain/policies/OpenGroundPolicy.js';

// The founders stand around their camp, one per resident, each on a free tile, as long as it is tents.
function camp(overrides = {}) {
  return { id: 'camp', type: 'House-Mayor', level: 1, pop: 6, x: 7, y: 7, width: 2, height: 2, ...overrides };
}

function setUp() {
  const city = { size: 16, tiles: Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => ({}))) };
  for (const [x, y] of [[7, 7], [7, 8], [8, 7], [8, 8]]) city.tiles[x][y].buildingId = 'House-Mayor';
  const scene = new THREE.Scene();
  const controller = createCampResidentsController({
    citizenManager: { createCitizenInstance: async () => ({ character: new THREE.Group(), groundY: 0.27, mixer: null }) },
    addToScene: (character) => scene.add(character),
    getGroundElevation: () => 0,
    openTilesAround,
  });
  const tiles = () => scene.children.map(({ position }) => `${position.x},${position.z}`);
  return { city, controller, tiles };
}

describe('the founders around their camp', () => {
  test('six residents stand on six free tiles, and stay there from one sync to the next', async () => {
    const { city, controller, tiles } = setUp();
    await controller.sync(city, [camp()]);
    const first = tiles();
    expect(new Set(first).size).toBe(6);
    await controller.sync(city, [camp()]);
    expect(tiles()).toEqual(first);
  });

  test('one steps aside when the player builds on their tile', async () => {
    const { city, controller, tiles } = setUp();
    await controller.sync(city, [camp()]);
    const [built] = tiles();
    const [x, y] = built.split(',').map(Number);
    city.tiles[x][y].buildingId = 'MacadamRoad-001';
    await controller.sync(city, [camp()]);
    expect(tiles()).not.toContain(built);
    expect(new Set(tiles()).size).toBe(6);
  });

  test('they go in when the camp becomes a house, and follow the number of residents', async () => {
    const { city, controller, tiles } = setUp();
    await controller.sync(city, [camp()]);
    await controller.sync(city, [camp({ pop: 4 })]);
    expect(tiles()).toHaveLength(4);
    await controller.sync(city, [camp({ level: 2 })]);
    expect(tiles()).toHaveLength(0);
  });
});
