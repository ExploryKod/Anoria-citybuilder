import { describe, test, expect } from '@jest/globals';
import * as THREE from 'three';
import { createWildlifeController } from '../../../src/presentation/three/walkers/WildlifeController.js';
import { LIVESTOCK, WILDLIFE } from '../../../src/presentation/three/assets/walkerAssets.js';
import { WILD_FOODS } from '../../../src/shared/resource-catalog/WildFoodCatalog.js';
import { openTilesAround } from '../../../src/contexts/construction/domain/policies/OpenGroundPolicy.js';

const CLIPS = [...new Set([...Object.values(WILDLIFE), ...Object.values(LIVESTOCK)].flatMap(({ behaviour: { acts, walk, flee } }) => [
  walk.clip, ...acts.flatMap(({ steps }) => (steps ?? []).map(({ clip }) => clip)), ...(flee ? [flee.clip, flee.cornered] : []),
]))];

// The animals of the map say how much game is left: fewer as it is hunted, back as it breeds, none when there is none.
function setUp() {
  const city = { size: 16, tiles: Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => ({}))) };
  const scene = new THREE.Scene();
  const model = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  let seed = 7;
  const controller = createWildlifeController({
    citizenManager: { loadCitizenTemplate: async () => ({ scene: model, animations: Object.fromEntries(CLIPS.map((clip) => [clip, new THREE.AnimationClip(clip, 1, [])])) }) },
    addToScene: (object) => scene.add(object),
    getGroundElevation: () => 0,
    openTilesAround,
    random: () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; },
  });
  const herd = (game) => Array.from({ length: 10 }, (_, n) => ({ id: `tree-${n}`, x: 1 + n, y: (n * 5) % 14, stocks: { wood: 100, game } }));
  const matrix = new THREE.Matrix4();
  /** Where the animals are drawn, after so many seconds. */
  const places = (seconds = 0, around = {}) => {
    for (let spent = 0; spent <= seconds; spent += 0.1) controller.update(seconds === 0 ? 0 : 0.1, { isSeen: () => true, people: [], ...around });
    return scene.children.flatMap((mesh) => Array.from({ length: mesh.count }, (_, at) => {
      mesh.getMatrixAt(at, matrix);
      return { x: matrix.elements[12], y: matrix.elements[14] };
    }));
  };
  return { city, controller, herd, places };
}

describe('the animals of the map', () => {
  test('every food seen as animals is a wild food', () => {
    for (const kind of Object.keys(WILDLIFE)) expect(Object.keys(WILD_FOODS)).toContain(kind);
  });

  test('one animal for so many units left, the others leave as the game is hunted and come back as it breeds', async () => {
    const { city, controller, herd, places } = setUp();
    const shownFor = async (game) => { await controller.sync(city, herd(game)); return places().length; };
    const expected = (game) => Math.ceil((10 * game) / WILDLIFE.game.unitsPerAnimal);
    expect(await shownFor(6)).toBe(expected(6));
    expect(await shownFor(2)).toBe(expected(2));
    expect(await shownFor(0)).toBe(0);
    expect(await shownFor(3)).toBe(expected(3));
  });

  test('the animals of a livestock farm move about inside its fence, and leave with it', async () => {
    const { controller, places } = setUp();
    await controller.syncPens([{ id: 'pen', type: 'Farm-Cows', x: 4, y: 6, width: 2, height: 2 }]);
    const before = places();
    expect(before).toHaveLength(LIVESTOCK['Farm-Cows'].perPen);
    for (let look = 0; look < 20; look += 1) {
      for (const { x, y } of places(10)) {
        expect(Math.abs(x - 4.5)).toBeLessThan(0.8);
        expect(Math.abs(y - 6.5)).toBeLessThan(0.8);
      }
    }
    expect(places()).not.toEqual(before);
    await controller.syncPens([]);
    expect(places()).toHaveLength(0);
  });

  test('a day passing moves no animal; they wander on free ground only, and give way to a building', async () => {
    const { city, controller, herd, places } = setUp();
    city.tiles[3][3].buildingId = 'Farm-Wheat';
    await controller.sync(city, herd(6));
    const before = places();
    await controller.sync(city, herd(6));
    expect(places()).toEqual(before);
    for (let minute = 0; minute < 5; minute += 1) {
      const now = places(20);
      expect(now).toHaveLength(before.length);
      for (const { x, y } of now) expect([Math.round(x), Math.round(y)]).not.toEqual([3, 3]);
    }
    expect(places()).not.toEqual(before);
    const [{ x, y }] = places();
    city.tiles[Math.round(x)][Math.round(y)].buildingId = 'MacadamRoad-001';
    await controller.sync(city, herd(6));
    expect(places()).not.toContainEqual({ x, y });
    expect(places()).toHaveLength(before.length);
  });

  test('they run from people, and nothing is drawn off screen', async () => {
    const { city, controller, places } = setUp();
    await controller.sync(city, [{ id: 'tree', x: 8, y: 8, stocks: { game: 4 } }]);
    const [start] = places();
    const hunter = { x: start.x + 0.5, y: start.y };
    const [after] = places(4, { people: [hunter] });
    expect(Math.hypot(after.x - hunter.x, after.y - hunter.y)).toBeGreaterThan(1.5);
    expect(places(0, { isSeen: () => false })).toEqual([]);
  });
});
