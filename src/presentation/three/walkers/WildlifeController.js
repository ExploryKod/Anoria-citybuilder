import { WILDLIFE } from '../assets/walkerAssets.js';

/** Seconds between two animals' idle animations, so that they do not all move together. */
const IDLE_STAGGER_SECONDS = 0.9;
/** How far from the middle of its tile an animal stands, toward the piece of nature it lives by: whoever else is on the tile has room. */
const LEAN_TILES = 0.25;

/**
 * The animals seen on the map: what is left of the wild food that has a look of its own (`WILDLIFE`), one animal for so many units, so that they get fewer as they are
 * hunted or fished and more as they breed. Nothing is stored: how many there are and where is read from the pieces of nature at each sync. An animal stays by its
 * piece while the piece still holds some of its food and its tile is free.
 *
 * @param {{ citizenManager: object, addToScene: (object: import('three').Object3D) => void, getGroundElevation: (x: number, y: number) => number,
 *   openTilesAround: (params: { city: object, x: number, y: number, width: number, height: number }) => Array<{ x: number, y: number }> }} deps
 */
export function createWildlifeController({ citizenManager, addToScene, getGroundElevation, openTilesAround }) {
  /** @type {Map<string, Map<string, { citizen: object, tile: { x: number, y: number } }>>} the animals, by food then by the piece they live by */
  const animals = new Map(Object.keys(WILDLIFE).map((kind) => [kind, new Map()]));

  /** The tile an animal of this piece can stand on, or null. */
  function tileFor(city, piece, look, taken) {
    if (look.stands === 'on') return { x: piece.x, y: piece.y };
    return openTilesAround({ city, x: piece.x, y: piece.y, width: 1, height: 1 }).find(({ x, y }) => !taken.has(`${x},${y}`)) ?? null;
  }

  function stand(citizen, tile, piece) {
    const away = Math.hypot(piece.x - tile.x, piece.y - tile.y);
    const lean = away > 0 ? LEAN_TILES / away : 0;
    citizen.character.position.set(tile.x + (piece.x - tile.x) * lean, citizen.groundY + getGroundElevation(tile.x, tile.y), tile.y + (piece.y - tile.y) * lean);
    // Each looks its own way, always the same for a tile
    citizen.character.rotation.y = ((tile.x * 7 + tile.y * 13) % 8) * (Math.PI / 4);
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

      const taken = new Set();
      const byId = new Map(holders.map((piece) => [piece.id, piece]));
      for (const [pieceId, animal] of shown) {
        const piece = byId.get(pieceId);
        const { x, y } = animal.tile;
        const stays = piece && taken.size < wanted
          && (look.stands === 'on' || openTilesAround({ city, x: piece.x, y: piece.y, width: 1, height: 1 }).some((tile) => tile.x === x && tile.y === y));
        if (stays) {
          taken.add(`${x},${y}`);
        } else {
          animal.citizen.character.removeFromParent();
          shown.delete(pieceId);
        }
      }

      // The others come by the pieces that hold the most
      const waiting = holders.filter(({ id }) => !shown.has(id)).sort((a, b) => b.stocks[kind] - a.stocks[kind] || (a.id < b.id ? -1 : 1));
      for (const piece of waiting) {
        if (shown.size >= wanted) break;
        const tile = tileFor(city, piece, look, taken);
        if (!tile) continue;
        const citizen = await citizenManager.createCitizenInstance(look.walkerType);
        // Its model did not load: said by the manager, tried again at the next sync
        if (!citizen) break;
        citizen.mixer?.update(shown.size * IDLE_STAGGER_SECONDS);
        stand(citizen, tile, piece);
        addToScene(citizen.character);
        taken.add(`${tile.x},${tile.y}`);
        shown.set(piece.id, { citizen, tile });
      }
    }
  }

  /** @param {number} deltaTime seconds */
  function update(deltaTime) {
    for (const shown of animals.values()) for (const { citizen } of shown.values()) citizen.mixer?.update(deltaTime);
  }

  return { sync, update };
}
