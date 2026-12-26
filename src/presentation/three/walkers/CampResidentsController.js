import { ASSET_CATALOG, resolveVisualBuildingId } from '../meshs/resolveBuildingMesh.js';

/** Seconds between two people's idle animations, so that they do not all breathe together. */
const IDLE_STAGGER_SECONDS = 0.7;

/**
 * The people seen standing by their house: one per resident, on the free tiles around it, for a house whose look says so (`idleResidents` of its catalog entry:
 * the founders' camp, as long as it is tents). Nothing is stored: who stands where is read from the houses and the map at each sync, so a person steps aside when
 * the player builds on their tile, and goes when they leave the house or when the house becomes a real one.
 *
 * @param {{ citizenManager: object, addToScene: (object: import('three').Object3D) => void, getGroundElevation: (x: number, y: number) => number,
 *   openTilesAround: (params: { city: object, x: number, y: number, width: number, height: number }) => Array<{ x: number, y: number }> }} deps
 */
export function createCampResidentsController({ citizenManager, addToScene, getGroundElevation, openTilesAround }) {
  /** @type {Map<string, Array<{ citizen: object, tile: { x: number, y: number } }>>} the people standing, by house */
  const standing = new Map();

  function stand(person, tile, house) {
    const { character } = person.citizen;
    character.position.set(tile.x, person.citizen.groundY + getGroundElevation(tile.x, tile.y), tile.y);
    // Turned toward the camp
    character.rotation.y = Math.atan2(house.centerX - tile.x, house.centerY - tile.y);
    person.tile = tile;
  }

  function leave(person) {
    person.citizen.character.removeFromParent();
  }

  /**
   * @param {object} city
   * @param {ReadonlyArray<{ id: string, type: string, level: number, pop: number, x: number, y: number, width: number, height: number }>} houses
   */
  async function sync(city, houses) {
    const shown = new Set();
    for (const house of houses) {
      const walkerType = ASSET_CATALOG[resolveVisualBuildingId(house.type, house.level)].idleResidents?.walkerType;
      if (!walkerType) continue;
      shown.add(house.id);
      const people = standing.get(house.id) ?? [];
      standing.set(house.id, people);
      const place = { centerX: house.x + (house.width - 1) / 2, centerY: house.y + (house.height - 1) / 2 };
      const free = openTilesAround({ city, x: house.x, y: house.y, width: house.width, height: house.height });

      // Who stands on a tile still free stays there
      const taken = new Set();
      const isFree = (tile) => free.some(({ x, y }) => x === tile.x && y === tile.y);
      for (const person of people) if (isFree(person.tile)) taken.add(`${person.tile.x},${person.tile.y}`);
      const nextTile = () => {
        const tile = free.find(({ x, y }) => !taken.has(`${x},${y}`));
        if (tile) taken.add(`${tile.x},${tile.y}`);
        return tile;
      };

      while (people.length > house.pop) leave(people.pop());
      for (const person of [...people]) {
        if (isFree(person.tile)) continue;
        const tile = nextTile();
        if (tile) {
          stand(person, tile, place);
        } else {
          leave(person);
          people.splice(people.indexOf(person), 1);
        }
      }
      // More residents than free tiles: the others are in their tents
      while (people.length < house.pop) {
        const tile = nextTile();
        if (!tile) break;
        const citizen = await citizenManager.createCitizenInstance(walkerType);
        // Its model did not load: said by the manager, tried again at the next sync
        if (!citizen) break;
        citizen.mixer?.update(people.length * IDLE_STAGGER_SECONDS);
        const person = { citizen, tile };
        stand(person, tile, place);
        addToScene(citizen.character);
        people.push(person);
      }
    }
    for (const [houseId, people] of standing) {
      if (shown.has(houseId)) continue;
      people.forEach(leave);
      standing.delete(houseId);
    }
  }

  /** @param {number} deltaTime seconds @param {{ isSeen: (x: number, y: number) => boolean }} around */
  function update(deltaTime, { isSeen }) {
    for (const people of standing.values()) for (const { citizen, tile } of people) if (isSeen(tile.x, tile.y)) citizen.mixer?.update(deltaTime);
  }

  return { sync, update };
}
