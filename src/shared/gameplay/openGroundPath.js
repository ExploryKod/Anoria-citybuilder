const STEPS = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]);

const keyOf = (x, y) => `${x},${y}`;

/**
 * The way on foot from a tile to the nearest tile of a set, over the ground that can be walked: around buildings and water, never between two corners that touch.
 * Each tile is looked at once at most, so the whole map costs one short pass; the caller keeps the path for the whole journey.
 *
 * @param {object} params
 * @param {{ x: number, y: number }} params.from its own tile need not be walkable (someone comes out of a house)
 * @param {(x: number, y: number) => boolean} params.isGoal
 * @param {(x: number, y: number) => boolean} params.isWalkable
 * @returns {Array<{ x: number, y: number }> | null} from the first tile to the last, or null when there is no way
 */
export function findOpenGroundPath({ from, isGoal, isWalkable }) {
  const cameFrom = new Map([[keyOf(from.x, from.y), null]]);
  const queue = [from];
  for (let at = 0; at < queue.length; at += 1) {
    const tile = queue[at];
    if (isGoal(tile.x, tile.y)) {
      const path = [];
      for (let step = tile; step; step = cameFrom.get(keyOf(step.x, step.y))) path.unshift({ x: step.x, y: step.y });
      return path;
    }
    for (const [dx, dy] of STEPS) {
      const [x, y] = [tile.x + dx, tile.y + dy];
      if (cameFrom.has(keyOf(x, y)) || !isWalkable(x, y)) continue;
      if (dx !== 0 && dy !== 0 && !(isWalkable(tile.x + dx, tile.y) && isWalkable(tile.x, tile.y + dy))) continue;
      cameFrom.set(keyOf(x, y), tile);
      queue.push({ x, y });
    }
  }
  return null;
}
