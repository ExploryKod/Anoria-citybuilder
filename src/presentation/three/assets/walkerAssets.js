/**
 * DECLARATIVE WALKER ASSET DATA — objects only, no functions.
 *
 * Which 3D character a walker uses, and how it is presented. Swapping a
 * character for another (or changing its size, height, facing or animation
 * names) is an edit here — no engine code.
 *
 * Two levels, mirroring how the building catalogs work:
 *  - WALKER_ASSETS: one entry per visual (one GLB): where the model is, how it
 *    is placed and which animation clips play for each role.
 *  - WALKER_TYPES: a logical walker type — the `walkerType` a domain event
 *    declares in shared/gameplay/walkerEventCatalog.js — mapped to the pool of
 *    visuals it can use and how one is picked, so the gameplay catalog never
 *    names a model.
 *
 * Field notes (WALKER_ASSETS):
 *  - geometry.glb: full public URL of the GLB (skinned, animations embedded).
 *  - transform.scale: uniform scale of the model (1 = the GLB's own size; tile = 1 unit).
 *  - transform.rotationDeg.y: facing correction in degrees — the walker code
 *    orients the character toward its walking direction assuming the model
 *    faces +Z; set this if a model faces another way.
 *  - transform.positionOffsetY: feet height above the world platform (0.2),
 *    so the character stands ON the road surface, not inside it.
 *  - animations: for each role the engine uses ('idle', 'walk', and the gestures of TASK_PEOPLE), the clip
 *    names to look for in the GLB, in priority order.
 *
 * Field notes (WALKER_TYPES):
 *  - appearances: ids of WALKER_ASSETS entries this type may spawn.
 *  - pick: 'sequence' (deterministic round-robin through the pool) or 'random'.
 *  - loadedOnDemand: its models are fetched when the first one appears, not when the game starts (a map may have none).
 */

const MINI_CHARACTERS = '/resources/kenney_mini-characters/Models/GLB format/';
const CUBE_PETS = '/resources/kenney_cube-pets_3.0/Models/GLB format/';

export const WALKER_ASSETS = Object.freeze({
  'citizen-male-a': {
    geometry: { glb: `${MINI_CHARACTERS}character-male-a.glb` },
    transform: { rotationDeg: { y: 0 }, positionOffsetY: 0.07, scale: 0.5 },
    animations: { idle: ['idle'], walk: ['walk'], gather: ['interact-right'], haul: ['pick-up'], build: ['attack-melee-right'] },
    tags: ['citizen'],
  },
  'citizen-female-a': {
    geometry: { glb: `${MINI_CHARACTERS}character-female-a.glb` },
    transform: { rotationDeg: { y: 0 }, positionOffsetY: 0.07, scale: 0.5 },
    animations: { idle: ['idle'], walk: ['walk'], gather: ['interact-right'], haul: ['pick-up'], build: ['attack-melee-right'] },
    tags: ['citizen'],
  },
  'citizen-male-c': {
    geometry: { glb: `${MINI_CHARACTERS}character-male-c.glb` },
    transform: { rotationDeg: { y: 0 }, positionOffsetY: 0.07, scale: 0.5 },
    animations: { idle: ['idle'], walk: ['walk'], gather: ['interact-right'], haul: ['pick-up'], build: ['attack-melee-right'] },
    tags: ['citizen'],
  },
  // The animals of the map (WildlifeController.js)
  'pet-deer': {
    geometry: { glb: `${CUBE_PETS}animal-deer.glb` },
    transform: { rotationDeg: { y: 0 }, positionOffsetY: 0, scale: 0.2 },
    animations: { idle: ['idle'], walk: ['walk'] },
    tags: ['animal'],
  },
  'pet-bunny': {
    geometry: { glb: `${CUBE_PETS}animal-bunny.glb` },
    transform: { rotationDeg: { y: 0 }, positionOffsetY: 0, scale: 0.12 },
    animations: { idle: ['idle'], walk: ['walk'] },
    tags: ['animal'],
  },
  'pet-hog': {
    geometry: { glb: `${CUBE_PETS}animal-hog.glb` },
    transform: { rotationDeg: { y: 0 }, positionOffsetY: 0, scale: 0.17 },
    animations: { idle: ['idle'], walk: ['walk'] },
    tags: ['animal'],
  },
  'pet-cow': {
    geometry: { glb: `${CUBE_PETS}animal-cow.glb` },
    transform: { rotationDeg: { y: 0 }, positionOffsetY: 0, scale: 0.24 },
    animations: { idle: ['idle'], walk: ['walk'] },
    tags: ['animal'],
  },
  'pet-chick': {
    geometry: { glb: `${CUBE_PETS}animal-chick.glb` },
    transform: { rotationDeg: { y: 0 }, positionOffsetY: 0, scale: 0.1 },
    animations: { idle: ['idle'], walk: ['walk'] },
    tags: ['animal'],
  },
  'pet-fish': {
    geometry: { glb: `${CUBE_PETS}animal-fish.glb` },
    transform: { rotationDeg: { y: 0 }, positionOffsetY: 0, scale: 0.15 },
    animations: { idle: ['idle'], walk: ['walk'] },
    tags: ['animal'],
  },
});

export const WALKER_TYPES = Object.freeze({
  citizen: {
    appearances: ['citizen-male-a', 'citizen-female-a', 'citizen-male-c'],
    pick: 'sequence',
  },
  // The founders standing by their camp (CampResidentsController.js)
  founder: {
    appearances: ['citizen-male-a', 'citizen-female-a', 'citizen-male-c'],
    pick: 'sequence',
  },
  'wild-game': {
    appearances: ['pet-deer', 'pet-bunny', 'pet-hog'],
    pick: 'sequence',
    loadedOnDemand: true,
  },
  'farm-cow': { appearances: ['pet-cow'], pick: 'sequence', loadedOnDemand: true },
  'farm-hen': { appearances: ['pet-chick'], pick: 'sequence', loadedOnDemand: true },
  'wild-fish': {
    appearances: ['pet-fish'],
    pick: 'sequence',
    loadedOnDemand: true,
  },
});

/**
 * The people seen going to their task and at it (TaskPeopleController.js): the founders who gather, the builders on their sites. `maxVisible`: the most on the map at a time,
 * whatever the city does. `walkSpeed`: tiles per second. `moversApartSeconds`: between two people of a group that moves in or out. `acts`: the gesture of each task (a role of `animations`) and how long it lasts, between two numbers of seconds;
 * `homeSeconds`: how long they stay by their house between two journeys (none: they stay at their task). `haul`:
 * the gesture of a builder who picks up a load or puts it down.
 */
export const TASK_PEOPLE = Object.freeze({
  maxVisible: 20,
  walkSpeed: 1.1,
  moversApartSeconds: 0.6,
  acts: Object.freeze({
    gather: Object.freeze({ role: 'gather', workSeconds: [4, 9], homeSeconds: [1.5, 3] }),
    build: Object.freeze({ role: 'build', workSeconds: [6, 12] }),
    haul: Object.freeze({ role: 'haul', workSeconds: [1, 2] }),
  }),
});

/**
 * How the wild food of the map (WildFoodCatalog.js) that is made of animals is seen: one animal for each `unitsPerAnimal` left on the map, standing `beside` the piece of
 * nature that holds it (a tree) or `on` it (the water, where it swims between points `swimRadius` tiles from the middle).
 *
 * `behaviour` is what it does (animalBehaviour.js). `acts`: one is drawn after the other, `weight` times out of the sum of the weights; its `steps` are clips of the model, played
 * for a time drawn between two numbers of seconds, or `once` through; `move` is a walk of so many tiles instead. Speeds are in tiles per second. `flee`: it runs from anyone who
 * comes within `tiles`, and plays `cornered` when it has nowhere to run.
 */
export const WILDLIFE = Object.freeze({
  game: Object.freeze({
    walkerType: 'wild-game',
    unitsPerAnimal: 10,
    stands: 'beside',
    behaviour: Object.freeze({
      acts: Object.freeze([
        { weight: 5, steps: [{ clip: 'eat', seconds: [3, 8] }, { clip: 'idle', seconds: [1, 3] }] },
        { weight: 3, move: [1, 3] },
        { weight: 2, steps: [{ clip: 'look-around', once: true }, { clip: 'idle', seconds: [2, 5] }] },
        { weight: 1, steps: [{ clip: 'sniff', once: true }, { clip: 'idle', seconds: [1, 3] }] },
        { weight: 1, steps: [{ clip: 'lie-down', once: true }, { clip: 'sleep', seconds: [9, 24] }, { clip: 'get-up', once: true }, { clip: 'shake', once: true }] },
      ]),
      walk: Object.freeze({ clip: 'walk', speed: 0.4 }),
      flee: Object.freeze({ clip: 'run', speed: 1.8, tiles: 2.5, cornered: 'scared' }),
    }),
  }),
  fish: Object.freeze({
    walkerType: 'wild-fish',
    unitsPerAnimal: 20,
    stands: 'on',
    swimRadius: 0.22,
    behaviour: Object.freeze({
      acts: Object.freeze([
        { weight: 6, move: [2, 5] },
        { weight: 3, steps: [{ clip: 'idle', seconds: [2, 6] }] },
        { weight: 1, steps: [{ clip: 'jump', once: true }, { clip: 'idle', seconds: [1, 2] }] },
      ]),
      walk: Object.freeze({ clip: 'walk', speed: 0.15 }),
      flee: null,
    }),
  }),
});

/**
 * The animals of a livestock farm, by building type: `perPen` of them, walking about between the points of a grid `spotsApart` tiles apart, `fromFence` tiles at least from
 * the edge of their pen. They run from nobody. `behaviour`: as in WILDLIFE.
 */
export const LIVESTOCK = Object.freeze({
  'Farm-Cows': Object.freeze({
    walkerType: 'farm-cow',
    stands: 'within',
    perPen: 3,
    fromFence: 0.45,
    spotsApart: 0.35,
    behaviour: Object.freeze({
      acts: Object.freeze([
        { weight: 6, steps: [{ clip: 'eat', seconds: [4, 10] }, { clip: 'idle', seconds: [2, 4] }] },
        { weight: 3, move: [1, 3] },
        { weight: 1, steps: [{ clip: 'look-around', once: true }, { clip: 'idle', seconds: [2, 5] }] },
        { weight: 1, steps: [{ clip: 'lie-down', once: true }, { clip: 'sleep', seconds: [9, 24] }, { clip: 'get-up', once: true }] },
      ]),
      walk: Object.freeze({ clip: 'walk', speed: 0.2 }),
      flee: null,
    }),
  }),
  'Farm-Hens': Object.freeze({
    walkerType: 'farm-hen',
    stands: 'within',
    perPen: 6,
    fromFence: 0.3,
    spotsApart: 0.25,
    behaviour: Object.freeze({
      acts: Object.freeze([
        { weight: 5, steps: [{ clip: 'eat', seconds: [1, 4] }] },
        { weight: 5, move: [1, 5] },
        { weight: 1, steps: [{ clip: 'dig', once: true }, { clip: 'idle', seconds: [1, 3] }] },
        { weight: 1, steps: [{ clip: 'shake', once: true }, { clip: 'idle', seconds: [1, 2] }] },
      ]),
      walk: Object.freeze({ clip: 'walk', speed: 0.3 }),
      flee: null,
    }),
  }),
});
