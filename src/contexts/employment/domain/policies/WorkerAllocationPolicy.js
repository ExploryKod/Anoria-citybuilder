import { PRIORITY_BOXES } from './StaffingPlanPolicy.js';

/**
 * Who is hired where, under the hamlet's staffing plan (StaffingPlanPolicy.js).
 *
 * The boxes are served in order; inside a box the types take one worker each in turn, and a type fills its buildings one after the other. Each post takes
 * its worker from the LOWEST house that can fill it: a house holds the skills of its level and of all those below, so a farm hand comes from a level 1 house
 * while there is one, and the level 2 residents stay free for the workshops only they can run. Hiring in any other order leaves posts empty beside idle citizens.
 *
 * The Rust server does the same (`anoria-core/src/employment.rs`): the two are compared by tests/parity/town.test.js.
 *
 * @param {object} params
 * @param {ReadonlyArray<{ id: string, type: string }>} params.workplaces
 * @param {Map<string, number>} params.openPosts by workplace (`openPostsOf`)
 * @param {ReadonlyArray<import('./StaffingPlanPolicy.js').StaffingRule>} params.plan
 * @param {ReadonlyArray<{ id: string, level: number }>} params.houses
 * @param {Map<string, number>} params.available the workers each house can still give; drained as they are hired
 * @param {(house: object, type: string) => boolean} params.canStaff whether the residents of a house hold the skill a type of workplace asks
 * @returns {Map<string, Record<string, number>>} by workplace, how many workers came from each house
 */
export function allocateWorkers({ workplaces, openPosts, plan, houses, available, canStaff }) {
  const drawn = new Map(workplaces.map(({ id }) => [id, {}]));
  const lowestFirst = [...houses].sort((a, b) => a.level - b.level);

  const queueOf = ({ type }) => ({
    posts: workplaces
      .filter((workplace) => workplace.type === type && openPosts.get(workplace.id) > 0)
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map(({ id }) => ({ id, left: openPosts.get(id) })),
    houses: lowestFirst.filter((house) => canStaff(house, type)),
  });

  /** Hires one worker for a type; false once it has no open post or nobody left to fill it. */
  const hireOne = (queue) => {
    while (queue.posts[0]?.left === 0) queue.posts.shift();
    while (queue.houses.length > 0 && available.get(queue.houses[0].id) <= 0) queue.houses.shift();
    if (queue.posts.length === 0 || queue.houses.length === 0) return false;
    const [post] = queue.posts;
    const [house] = queue.houses;
    post.left -= 1;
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
