import { FIRST_HOUSES_SKILL, FORAGING_SKILL, SOCIAL_CATEGORY } from './socialCategoryCatalog.js';
import { SKILL_CATALOG } from './skillCatalog.js';
import { EXPLORER_WORDS } from './ImmigrationCatalog.js';

/**
 * What the citizens can do of their free time (the Travail screen, in the tab of each social category): no post, no skill, no wage. Whoever does it is still out of work, but the explorer
 * on a journey, whom the city pays (ImmigrationCatalog.js). The player
 * sets them among the workplaces, with the same priority boxes and the same limit (FreeTimePolicy.js); the founders have posts of their own (FounderPostCatalog.js).
 *
 * `priority` is the box an activity is in until the player moves it: after the workplaces' (3), so that whoever finds no job gathers food; `limit` how many of the category do it until he
 * changes it (null: all of them). The explorer comes before the gatherers, and there is none until the player asks for one.
 */
export const FREE_ACTIVITIES = Object.freeze({
  forage: Object.freeze({ label: SKILL_CATALOG[FORAGING_SKILL].label, emoji: SKILL_CATALOG[FORAGING_SKILL].emoji, detail: 'Libre et sans salaire : nourrit sa maison', priority: 4, limit: null }),
  build: Object.freeze({ label: SKILL_CATALOG[FIRST_HOUSES_SKILL].label, emoji: SKILL_CATALOG[FIRST_HOUSES_SKILL].emoji, detail: 'Libre et sans salaire : bâtit les maisons d’artisans', priority: 5, limit: null }),
  explore: Object.freeze({ label: EXPLORER_WORDS.label, emoji: EXPLORER_WORDS.emoji, detail: 'Part chercher de nouveaux habitants, payé par la ville', priority: 3, limit: 0 }),
});

const typeOf = (activity, group) => `free-${activity}:${group}`;

/** Each activity of each social category whose people look for a job. */
export const FREE_ACTIVITY_TYPES = Object.freeze(Object.entries(SOCIAL_CATEGORY)
  .filter(([, category]) => category.seeksWork !== false)
  .flatMap(([group]) => Object.keys(FREE_ACTIVITIES).map((activity) => Object.freeze({ type: typeOf(activity, group), activity, group }))));

/** @param {string} type @returns {(typeof FREE_ACTIVITIES)[string] | null} null for what is no free activity */
export function freeActivityOf(type) {
  const found = FREE_ACTIVITY_TYPES.find((one) => one.type === type);
  return found ? FREE_ACTIVITIES[found.activity] : null;
}
