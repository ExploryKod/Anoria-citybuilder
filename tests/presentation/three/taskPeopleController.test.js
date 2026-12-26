import { describe, test, expect } from '@jest/globals';
import * as THREE from 'three';
import { createTaskPeopleController } from '../../../src/presentation/three/walkers/TaskPeopleController.js';
import { TASK_PEOPLE, WALKER_ASSETS, WALKER_TYPES } from '../../../src/presentation/three/assets/walkerAssets.js';
import { isWalkable } from '../../../src/contexts/construction/domain/policies/OpenGroundPolicy.js';

const place = (x, y, width = 1, height = width) => ({ x, y, width, height });

// The people at their tasks: they walk around what is built, work beside their target, and go home when it is over.
function setUp() {
  const city = { size: 16, tiles: Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => ({}))) };
  const camp = place(2, 2, 2);
  for (const [x, y] of [[2, 2], [2, 3], [3, 2], [3, 3]]) city.tiles[x][y].buildingId = 'House-Mayor';
  // A wall between the camp and the rest, open at one end
  for (let y = 0; y < 14; y += 1) city.tiles[7][y].buildingId = 'Farm-Wheat';
  const scene = new THREE.Scene();
  let mixed = 0;
  const controller = createTaskPeopleController({
    citizenManager: {
      createCitizenInstance: async () => ({ character: new THREE.Group(), groundY: 0.27, mixer: { update: () => { mixed += 1; } } }),
      pickAnimationName: (_citizen, role) => role,
      switchCitizenAnimation: () => {},
    },
    addToScene: (character) => scene.add(character),
    getGroundElevation: () => 0,
    isWalkable,
    loadModel: async () => new THREE.Group(),
    random: () => 0.5,
  });
  const live = (seconds, isSeen = () => true) => {
    for (let spent = 0; spent < seconds; spent += 0.1) {
      controller.update(0.1, { isSeen });
      for (const { x, y } of controller.places()) expect(city.tiles[Math.round(x)][Math.round(y)].buildingId).toBeUndefined();
    }
  };
  const build = (at) => ({ id: `build:site:${at}`, act: 'build', who: 'founder', homeId: 'camp', home: camp, target: place(11, 4, 2) });
  return { city, scene, controller, live, build, mixed: () => mixed };
}

describe('the people at their tasks', () => {
  test('every model of a person has the gesture of every task', () => {
    for (const { role } of Object.values(TASK_PEOPLE.acts)) {
      for (const type of ['founder', 'citizen']) for (const id of WALKER_TYPES[type].appearances) expect(WALKER_ASSETS[id].animations[role].length).toBeGreaterThan(0);
    }
  });

  test('builders walk around the wall, each to its own tile by the site, and go home when it is over', async () => {
    const { city, scene, controller, live, build } = setUp();
    await controller.sync(city, [build(0), build(1)], []);
    expect(controller.countOut('camp')).toBe(2);
    live(60);
    const at = controller.places().map(({ x, y }) => `${x},${y}`);
    expect(new Set(at).size).toBe(2);
    for (const { x, y } of controller.places()) expect(x >= 10 && x <= 13 && y >= 3 && y <= 6).toBe(true);
    await controller.sync(city, [], []);
    live(60);
    expect(controller.countOut('camp')).toBe(0);
    expect(scene.children).toHaveLength(0);
  });

  test('a builder fetches each unit of the day where it was taken, brings it in the hands, then stays by the site', async () => {
    const { city, scene, controller, live, build } = setUp();
    const loads = [{ good: 'wood', from: place(13, 12) }, { good: 'rock', from: place(9, 12) }];
    await controller.sync(city, [{ ...build(0), day: 4, loads }], []);
    const seen = [];
    for (let step = 0; step < 900; step += 1) {
      live(0.1);
      const [{ x, y }] = controller.places();
      const held = scene.children[0].children.length;
      if (held !== seen.at(-1)?.held) seen.push({ held, x: Math.round(x), y: Math.round(y) });
    }
    expect(seen.map(({ held }) => held)).toEqual([0, 1, 0, 1, 0]);
    for (const [at, from] of [[1, loads[0].from], [3, loads[1].from]]) expect(Math.max(Math.abs(seen[at].x - from.x), Math.abs(seen[at].y - from.y))).toBe(1);
    // The same day read again sends nobody back
    await controller.sync(city, [{ ...build(0), day: 4, loads }], []);
    live(20);
    expect(scene.children[0].children).toHaveLength(0);
    const [{ x, y }] = controller.places();
    expect(x >= 10 && x <= 13 && y >= 3 && y <= 6).toBe(true);
  });

  test('no more people than the catalog says, and nobody off screen is animated', async () => {
    const { city, controller, live, build, mixed } = setUp();
    await controller.sync(city, Array.from({ length: TASK_PEOPLE.maxVisible + 5 }, (_, at) => build(at)), []);
    expect(controller.places()).toHaveLength(TASK_PEOPLE.maxVisible);
    live(2, () => false);
    expect(mixed()).toBe(0);
  });
});
