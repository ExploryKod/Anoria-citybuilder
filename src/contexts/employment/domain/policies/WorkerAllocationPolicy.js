import { PRIORITY_BOXES } from './StaffingPlanPolicy.js';

/**
 * Who is hired where, under the hamlet's staffing plan (StaffingPlanPolicy.js).
 *
 * The boxes are served in order; inside a box the types take one worker each in turn, and a type fills its buildings one after the other. Each post takes
 * its worker from the LOWEST house that can fill it: a house holds the skills of its level and of all those below, so a farm hand comes from a level 1 house
 * while there is one, and the level 2 residents stay free for the workshops only they can run. Hiring in any other order leaves posts empty beside idle citizens.
 *
 * A free activity (`rotates`) is served in its box like them, by whoever is left of its social category; it takes one person of each house in turn, since a house eats what its own
 * people gather.
 *
 * The Rust server does the same (`anoria-core/src/employment.rs`): the two are compared by tests/parity/town.test.js.
 *
 * @param {object} params
 * @param {ReadonlyArray<{ id: string, type: string, skill: string | null, open: number, rotates?: boolean }>} params.crews the posts of one trade in one workplace: a workplace has one such crew, a construction
 *   company several; they are filled in the order they are given
 * @param {ReadonlyArray<import('./StaffingPlanPolicy.js').StaffingRule>} params.plan the free activities last
 * @param {ReadonlyArray<{ id: string, level: number }>} params.houses
 * @param {Map<string, number>} params.available the workers each house can still give; drained as they are hired
 * @param {(house: object, crew: object) => boolean} params.canStaff whether the residents of a house can take a post of a crew
 * @returns {Map<string, Record<string, number>>} by crew, how many workers came from each house
 */
export function allocateWorkers({ crews, plan, houses, available, canStaff }) {
  const drawn = new Map(crews.map(({ id }) => [id, {}]));
  const lowestFirst = [...houses].sort((a, b) => a.level - b.level);

  const queueOf = ({ type }) => {
    const posts = crews.filter((crew) => crew.type === type && crew.open > 0).map((crew) => ({ ...crew, left: crew.open }));
    return { posts, houses: new Map(posts.map((post) => [post.skill, lowestFirst.filter((house) => canStaff(house, post))])) };
  };

  /** Hires one worker for a type; false once it has no open post or nobody left to fill it. */
  const hireOne = (queue) => {
    let house;
    let houses;
    while (queue.posts.length > 0) {
      houses = queue.houses.get(queue.posts[0].skill);
      while (houses.length > 0 && available.get(houses[0].id) <= 0) houses.shift();
      [house] = houses;
      if (queue.posts[0].left > 0 && house) break;
      // Filled, or nobody is left who has the trade
      queue.posts.shift();
    }
    if (queue.posts.length === 0) return false;
    const [post] = queue.posts;
    post.left -= 1;
    if (post.rotates) houses.push(houses.shift());
    available.set(house.id, available.get(house.id) - 1);
    const sources = drawn.get(post.id);
    sources[house.id] = (sources[house.id] ?? 0) + 1;
    return true;
  };

  for (let box = 1; box <= PRIORITY_BOXES; box += 1) {
    let hiring = plan.filter((rule) => rule.priority === box).map(queueOf);
    while (hiring.length > 0) hiring = hiring.filter(hireOne);
  }
  return drawn;
}
