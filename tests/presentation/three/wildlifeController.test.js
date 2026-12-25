import { describe, test, expect } from '@jest/globals';
import * as THREE from 'three';
import { createWildlifeController } from '../../../src/presentation/three/walkers/WildlifeController.js';
import { WILDLIFE } from '../../../src/presentation/three/assets/walkerAssets.js';
import { WILD_FOODS } from '../../../src/shared/resource-catalog/WildFoodCatalog.js';
import { openTilesAround } from '../../../src/contexts/construction/domain/policies/OpenGroundPolicy.js';

// The animals of the map say how much game is left: fewer as it is hunted, back as it breeds, none when there is none.
function setUp() {
  const city = { size: 16, tiles: Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => ({}))) };
  const scene = new THREE.Scene();
  const controller = createWildlifeController({
    citizenManager: { createCitizenInstance: async () => ({ character: new THREE.Group(), groundY: 0.2, mixer: null }) },
    addToScene: (character) => scene.add(character),
    getGroundElevation: () => 0,
    openTilesAround,
  });
  const herd = (game) => Array.from({ length: 10 }, (_, n) => ({ id: `tree-${n}`, x: 1 + n, y: (n * 5) % 14, stocks: { wood: 100, game } }));
  return { city, scene, controller, herd };
}

describe('the animals of the map', () => {
  test('every food seen as animals is a wild food', () => {
    for (const kind of Object.keys(WILDLIFE)) expect(Object.keys(WILD_FOODS)).toContain(kind);
  });

  test('one animal for so many units left, the others leave as the game is hunted and come back as it breeds', async () => {
    const { city, scene, controller, herd } = setUp();
    const shownFor = async (game) => { await controller.sync(city, herd(game)); return scene.children.length; };
    const expected = (game) => Math.ceil((10 * game) / WILDLIFE.game.unitsPerAnimal);
    expect(await shownFor(6)).toBe(expected(6));
    expect(await shownFor(2)).toBe(expected(2));
    expect(await shownFor(0)).toBe(0);
    expect(await shownFor(3)).toBe(expected(3));
  });

  test('an animal does not move from one day to the next, but gives way to a building', async () => {
    const { city, scene, controller, herd } = setUp();
    const places = () => scene.children.map(({ position }) => `${position.x},${position.z}`);
    await controller.sync(city, herd(6));
    const before = places();
    await controller.sync(city, herd(6));
    expect(places()).toEqual(before);
    const [x, y] = before[0].split(',').map((value) => Math.round(Number(value)));
    city.tiles[x][y].buildingId = 'MacadamRoad-001';
    await controller.sync(city, herd(6));
    expect(places()).not.toContain(before[0]);
    expect(places()).toHaveLength(before.length);
  });
});
