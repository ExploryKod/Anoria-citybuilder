import { getBuildingDefinition } from '../../../../shared/building-catalog/buildingCatalog.js';
import { EXPLORER_POST, FOUNDER_POSTS, TAX_COLLECTOR_POST } from '../../../../shared/population/FounderPostCatalog.js';
import { awayFrom } from '../../../../shared/population/ExpeditionPolicy.js';

/**
 * Who does what among the founders of a hamlet: derived from how many they are and from the player's plan, never stored. The server has the same rule
 * (anoria-rs/anoria-core/src/founders.rs). How well each works depends on what he ate: HouseMealPolicy.js.
 */

/** The founders' social category (its house is the founders' camp). */
export const FOUNDERS_GROUP = 'administrators';

/**
 * @param {Record<string, { priority: number, limit: number | null }>} choices what the player changed in the hamlet's staffing plan
 * @returns {ReadonlyArray<import('./StaffingPlanPolicy.js').StaffingRule>} one rule per founders' post, in the catalog's order
 */
export function founderPlanOf(choices) {
  return Object.entries(FOUNDER_POSTS).map(([type, { priority, limit }]) => ({ type, priority, limit, ...choices[type] }));
}

/**
 * The founders of a hamlet the plan shares out: its founders' residents, less those named to the posts of the central bank.
 * @param {ReadonlyArray<{ type: string, pop: number, appointedFrom: Record<string, number> }>} buildings the buildings of ONE hamlet
 */
export function foundersToShare(buildings) {
  let founders = 0;
  for (const { type, pop, appointedFrom } of buildings) {
    if (getBuildingDefinition(type)?.residentialGroup === FOUNDERS_GROUP) founders += pop;
    for (const named of Object.values(appointedFrom)) founders -= named;
  }
  return Math.max(0, founders);
}

/** The founders on an explorer's journey (none or one). @param {ReadonlyArray<{ type: string, expedition?: object | null }>} buildings the buildings of ONE hamlet */
export function foundersAway(buildings) {
  return buildings.filter(({ type }) => getBuildingDefinition(type)?.residentialGroup === FOUNDERS_GROUP).reduce((sum, house) => sum + awayFrom(house), 0);
}

/**
 * The founders who hold a public office: the tax collectors and those named to the central bank. They alone are paid by the hamlet; the others live on what they gather and on the rents.
 * @param {Parameters<typeof foundersToShare>[0]} buildings the buildings of ONE hamlet
 * @param {ReadonlyArray<import('./StaffingPlanPolicy.js').StaffingRule>} plan
 */
export function foundersInOffice(buildings, plan) {
  const named = buildings.flatMap(({ appointedFrom }) => Object.values(appointedFrom)).reduce((sum, count) => sum + count, 0);
  return named + foundersByPost(foundersToShare(buildings), plan, foundersAway(buildings))[TAX_COLLECTOR_POST];
}

/**
 * Box after box (1 first); in a box each post takes one founder in turn, up to its open posts: the same turns as the workplaces' (WorkerAllocationPolicy.js).
 * @param {number} founders how many there are to share out
 * @param {ReadonlyArray<import('./StaffingPlanPolicy.js').StaffingRule>} plan
 * @param {number} away how many are on an explorer's journey (`foundersAway`): they hold that post until they are back
 * @returns {Record<string, number>} the founders at each post
 */
export function foundersByPost(founders, plan, away) {
  if (!Number.isInteger(away)) throw new Error(`[founders] how many founders are on a journey is not told, got ${away}`);
  const at = Object.fromEntries(plan.map(({ type }) => [type, type === EXPLORER_POST ? away : 0]));
  let left = Math.max(0, founders - away);
  for (const box of [...new Set(plan.map((rule) => rule.priority))].sort((a, b) => a - b)) {
    let open = plan.filter((rule) => rule.priority === box);
    while (left > 0 && open.length > 0) {
      open = open.filter(({ type, limit }) => limit === null || at[type] < limit);
      for (const { type } of open) {
        if (left === 0) break;
        at[type] += 1;
        left -= 1;
      }
    }
  }
  return at;
}
