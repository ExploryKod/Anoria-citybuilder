import { LIVESTOCK, WILDLIFE } from '../assets/walkerAssets.js';
import { liveOn, newAnimal } from './animalBehaviour.js';
import { createInstancedHerd } from './instancedHerd.js';
import { getWalkerAsset, resolveWalkerAppearanceId } from './walkerAppearance.js';
import { WORLD_PLATFORM_Y } from '../../../shared/terrain-catalog/terrainWorldContract.js';

/** How far from the middle of its tile an animal stands, toward the piece of nature it lives by: whoever else is on the tile has room. */
const LEAN_TILES = 0.25;
/** A longer frame (the tab was hidden) counts as this many seconds: nobody crosses the map in one step. */
const LONGEST_STEP_SECONDS = 0.1;

/** Every kind of animal, by the food it is or by the building that keeps it. */
const LOOKS = Object.freeze({ ...WILDLIFE, ...LIVESTOCK });

const keyOf = ({ x, y }) => `${x},${y}`;

/**
 * The animals seen on the map: what is left of the wild food that has a look of its own (`WILDLIFE`), one animal for so many units, so that they get fewer as they are
 * hunted or fished and more as they breed. Nothing is stored: how many there are and where is read from the pieces of nature at each sync. An animal lives by its
 * piece, on the free ground around it, while the piece still holds some of its food; what it does there is animalBehaviour.js. The animals of a livestock farm (`LIVESTOCK`)
 * live in its pen as long as it stands.
 *
 * @param {{ citizenManager: { loadCitizenTemplate: (appearanceId: string) => Promise<object> }, addToScene: (object: import('three').Object3D) => void, getGroundElevation: (x: number, y: number) => number,
 *   openTilesAround: (params: { city: object, x: number, y: number, width: number, height: number }) => Array<{ x: number, y: number }>, random?: () => number }} deps
 */
export function createWildlifeController({ citizenManager, addToScene, getGroundElevation, openTilesAround, random = Math.random }) {
  /** @type {Map<string, Map<string, { animal: import('./animalBehaviour.js').Animal, appearanceId: string, ground: Map<string, object> | null }>>} by kind, then by the piece they live by (a pen: one key for each of its animals) */
  const animals = new Map(Object.keys(LOOKS).map((kind) => [kind, new Map()]));
  /** @type {Map<string, ReturnType<typeof createInstancedHerd>>} the drawing of each model */
  const herds = new Map();
  /** How many animals of each kind came so far: the models are taken in turn. */
  const spawned = new Map();

  async function herdOf(appearanceId) {
    if (!herds.has(appearanceId)) herds.set(appearanceId, createInstancedHerd({ template: await citizenManager.loadCitizenTemplate(appearanceId), addToScene }));
    return herds.get(appearanceId);
  }

  /** Where it stands on a tile: a little toward its piece. */
  function spotOn(tile, piece) {
    const away = Math.hypot(piece.x - tile.x, piece.y - tile.y);
    const lean = away > 0 ? LEAN_TILES / away : 0;
    return { x: tile.x + (piece.x - tile.x) * lean, y: tile.y + (piece.y - tile.y) * lean, tile: keyOf(tile) };
  }

  /** The spots an animal of this piece can stand on, by tile: the free ground around it, or the points it swims between on the piece itself. */
  function groundOf(city, piece, look) {
    if (look.stands === 'on') {
      const { swimRadius } = look;
      const points = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dy], at) => ({ x: piece.x + dx * swimRadius, y: piece.y + dy * swimRadius, tile: `${keyOf(piece)}#${at}` }));
      return new Map(points.map((spot) => [spot.tile, spot]));
    }
    return new Map(openTilesAround({ city, x: piece.x, y: piece.y, width: 1, height: 1 }).map((tile) => [keyOf(tile), spotOn(tile, piece)]));
  }

  const spotsTaken = () => new Set([...animals.values()].flatMap((shown) => [...shown.values()].flatMap(({ animal }) => [animal.spot.tile, animal.target?.tile])));

  /** The points of a pen an animal walks between. @param {{ id: string, x: number, y: number, width: number, height: number }} pen its lowest corner and its tiles */
  function spotsOfPen(pen, { fromFence, spotsApart }) {
    const along = (from, tiles) => {
      const length = tiles - 2 * fromFence;
      const steps = Math.floor(length / spotsApart);
      const first = from - 0.5 + fromFence + (length - steps * spotsApart) / 2;
      return Array.from({ length: steps + 1 }, (_, at) => first + at * spotsApart);
    };
    const points = along(pen.x, pen.width).flatMap((x) => along(pen.y, pen.height).map((y) => ({ x, y })));
    return new Map(points.map((point, at) => [`${pen.id}#${at}`, { ...point, tile: `${pen.id}#${at}` }]));
  }

  /** The free spots next to where it is: a step north, south, east or west, or anywhere on the water it swims in. */
  function nextSpots({ animal, ground }, look, taken) {
    if (look.stands === 'on') return [...ground.values()].filter(({ tile }) => tile !== animal.spot.tile);
    if (look.stands === 'within') {
      const { x, y } = animal.spot;
      // The eight points around it
      return [...ground.values()].filter((spot) => !taken.has(spot.tile) && Math.max(Math.abs(spot.x - x), Math.abs(spot.y - y)) < look.spotsApart * 1.5);
    }
    const [x, y] = animal.spot.tile.split(',').map(Number);
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ground.get(`${x + dx},${y + dy}`)).filter((spot) => spot && !taken.has(spot.tile));
  }

  /** A new animal of this kind on a spot, or null when its model did not load: said by the manager, tried again at the next sync. */
  async function bring(kind, spot, ground) {
    const look = LOOKS[kind];
    const turn = spawned.get(kind) ?? 0;
    const appearanceId = resolveWalkerAppearanceId(look.walkerType, turn);
    const herd = await herdOf(appearanceId).catch(() => null);
    if (!herd) return null;
    spawned.set(kind, turn + 1);
    return { animal: newAnimal(spot, random() * Math.PI * 2, look.behaviour.walk.clip), appearanceId, ground };
  }

  /** The animals of the livestock farms that stand. @param {ReadonlyArray<{ id: string, type: string, x: number, y: number, width: number, height: number }>} pens */
  async function syncPens(pens) {
    for (const [type, look] of Object.entries(LIVESTOCK)) {
      const shown = animals.get(type);
      const standing = pens.filter((pen) => pen.type === type);
      const wanted = new Map(standing.flatMap((pen) => Array.from({ length: look.perPen }, (_, at) => [`${pen.id}|${at}`, pen])));
      for (const key of [...shown.keys()]) if (!wanted.has(key)) shown.delete(key);
      for (const [key, pen] of wanted) {
        if (shown.has(key)) continue;
        const ground = spotsOfPen(pen, look);
        const taken = spotsTaken();
        const free = [...ground.values()].filter(({ tile }) => !taken.has(tile));
        const one = await bring(type, free[Math.floor(random() * free.length)], ground);
        if (!one) break;
        shown.set(key, one);
      }
    }
  }

  /**
   * @param {object} city
   * @param {ReadonlyArray<{ id: string, x: number, y: number, stocks: Record<string, number> }>} pieces the pieces of nature of the map
   */
  async function sync(city, pieces) {
    for (const [kind, look] of Object.entries(WILDLIFE)) {
      const shown = animals.get(kind);
      const holders = pieces.filter(({ stocks }) => stocks[kind] > 0);
      const left = holders.reduce((sum, { stocks }) => sum + stocks[kind], 0);
      const wanted = Math.min(holders.length, Math.ceil(left / look.unitsPerAnimal));

      const byId = new Map(holders.map((piece) => [piece.id, piece]));
      let kept = 0;
      for (const [pieceId, one] of shown) {
        const piece = byId.get(pieceId);
        const ground = piece && kept < wanted ? groundOf(city, piece, look) : null;
        // The ground under it, or where it was going, is built on: it goes
        if (ground?.has(one.animal.spot.tile) && (!one.animal.target || ground.has(one.animal.target.tile))) {
          one.ground = ground;
          kept += 1;
        } else {
          shown.delete(pieceId);
        }
      }

      // The others come by the pieces that hold the most
      const waiting = holders.filter(({ id }) => !shown.has(id)).sort((a, b) => b.stocks[kind] - a.stocks[kind] || (a.id < b.id ? -1 : 1));
      for (const piece of waiting) {
        if (shown.size >= wanted) break;
        const ground = groundOf(city, piece, look);
        const taken = spotsTaken();
        const spot = [...ground.values()].find(({ tile }) => !taken.has(tile));
        if (!spot) continue;
        const one = await bring(kind, spot, ground);
        if (!one) break;
        shown.set(piece.id, one);
      }
    }
  }

  /**
   * @param {number} deltaTime seconds
   * @param {{ isSeen: (x: number, y: number) => boolean, people: ReadonlyArray<{ x: number, y: number }> }} around `people`: those who walk the map, that the animals run from
   */
  function update(deltaTime, { isSeen, people }) {
    if (herds.size === 0) return;
    const seconds = Math.min(deltaTime, LONGEST_STEP_SECONDS);
    const taken = spotsTaken();
    /** @type {Map<string, object[]>} */
    const drawn = new Map([...herds.keys()].map((id) => [id, []]));
    for (const [kind, shown] of animals) {
      const look = LOOKS[kind];
      for (const one of shown.values()) {
        const { animal, appearanceId } = one;
        // Off screen, it waits: nothing is worked out for whom nobody sees
        if (!isSeen(animal.at.x, animal.at.y)) continue;
        liveOn(animal, seconds, {
          behaviour: look.behaviour, random, secondsOf: herds.get(appearanceId).secondsOf, nextSpots: () => nextSpots(one, look, taken), threats: people,
        });
        if (animal.target) taken.add(animal.target.tile);
        const { x, y } = animal.at;
        const feet = WORLD_PLATFORM_Y + getWalkerAsset(appearanceId).transform.positionOffsetY + getGroundElevation(Math.round(x), Math.round(y));
        drawn.get(appearanceId).push({ x, y: feet, z: y, yaw: animal.yaw, clip: animal.clip, time: animal.time, once: animal.once });
      }
    }
    for (const [appearanceId, list] of drawn) herds.get(appearanceId).draw(list);
  }

  return { sync, syncPens, update };
}
