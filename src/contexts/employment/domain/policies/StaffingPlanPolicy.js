import { buildingCatalog } from '../../../../shared/building-catalog/buildingCatalog.js';
import { founderPlanOf } from './FounderPostPolicy.js';
import { freeTimePlanOf } from './FreeTimePolicy.js';
import { getRequiredSkillForBuilding, isAppointedWorkplace } from './WorkplaceSkillRequirementPolicy.js';

/**
 * The staffing plan of a hamlet: for each type of workplace, the priority box the player put it in and how many of its posts are open.
 *
 * - The boxes go from 1 (served first) to `PRIORITY_BOXES`. The types of one box are served together, one worker each in turn, so none of them starves
 *   while a neighbour is full.
 * - The limit is a number of posts for the whole type (all its buildings in the hamlet); null opens every post, those of the buildings built later
 *   included. A post beyond it is closed by the player: nobody is hired for it and it is not a vacancy (no shortage, no pressure on the wages).
 *
 * The founders' posts (FounderPostPolicy.js) are set in the same way, and kept in the same place, but the labour market never sees them. So are
 * the free activities of each social category (FreeTimePolicy.js), which take whom the workplaces of the boxes before left without a job.
 *
 * Only what the player changed is stored (`employmentStaffing` on the hamlet's row); a type that is not there is in the default box with all its posts open.
 *
 * @typedef {{ type: string, priority: number, limit: number | null }} StaffingRule
 */

export const PRIORITY_BOXES = 5;
export const DEFAULT_PRIORITY = 3;

const STAFFED_TYPES = Object.freeze(Object.keys(buildingCatalog).filter((type) => getRequiredSkillForBuilding(type) !== null && !isAppointedWorkplace(type)));

/** @returns {ReadonlyArray<string>} the types the labour market staffs, in the catalog's order */
export function staffedTypes() {
  return STAFFED_TYPES;
}

/**
 * @param {Record<string, { priority: number, limit: number | null }>} choices what the player changed
 * @returns {ReadonlyArray<StaffingRule>} one rule per staffed type, in the catalog's order
 */
export function staffingPlanOf(choices) {
  return STAFFED_TYPES.map((type) => ({ type, priority: DEFAULT_PRIORITY, limit: null, ...choices[type] }));
}

/**
 * @param {ReadonlyArray<StaffingRule>} plan
 * @param {string} type
 * @returns {StaffingRule}
 */
export function staffingRuleOf(plan, type) {
  const rule = plan.find((candidate) => candidate.type === type);
  if (!rule) throw new Error(`[staffing] ${type} is neither a type of workplace the labour market staffs nor a founders' post nor a free activity: it has no rule in the plan`);
  return rule;
}

/**
 * The choices with one rule changed: a type of workplace's, a founders' post's or a free activity's.
 * @param {Record<string, { priority: number, limit: number | null }>} choices
 * @param {string} type
 * @param {{ priority?: number, limit?: number | null }} change
 */
export function withStaffingRule(choices, type, change) {
  const { priority, limit } = { ...staffingRuleOf([...staffingPlanOf(choices), ...founderPlanOf(choices), ...freeTimePlanOf(choices)], type), ...change };
  if (!Number.isInteger(priority) || priority < 1 || priority > PRIORITY_BOXES) throw new Error(`[staffing] ${type}: there is no priority box ${priority}`);
  if (limit !== null && (!Number.isInteger(limit) || limit < 0)) throw new Error(`[staffing] ${type}: ${limit} is not a number of posts`);
  return { ...choices, [type]: { priority, limit } };
}

/** The buildings of a type are staffed one after the other in this order, the same as the server's. */
const byId = (a, b) => (a.id < b.id ? -1 : 1);

/**
 * How many posts of each workplace are open under the plan: a type's limit fills its buildings one after the other.
 * @param {ReadonlyArray<{ id: string, type: string, workerNeed: number }>} workplaces the workplaces of ONE hamlet that can employ (road met), none appointed
 * @param {ReadonlyArray<StaffingRule>} plan
 * @returns {Map<string, number>}
 */
export function openPostsOf(workplaces, plan) {
  const left = new Map(plan.map((rule) => [rule.type, rule.limit ?? Infinity]));
  const open = new Map();
  for (const { id, type, workerNeed } of [...workplaces].sort(byId)) {
    if (!left.has(type)) throw new Error(`[staffing] ${id} (${type}) has no rule in the staffing plan`);
    const posts = Math.min(workerNeed, left.get(type));
    left.set(type, left.get(type) - posts);
    open.set(id, posts);
  }
  return open;
}
