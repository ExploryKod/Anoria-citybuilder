import { FIRST_HOUSES_SKILL, FORAGING_SKILL, SOCIAL_CATEGORY } from './socialCategoryCatalog.js';
import { SKILL_CATALOG } from './skillCatalog.js';
import { EXPLORER_WORDS } from './ImmigrationCatalog.js';

/**
 * What the founders of a hamlet can be put to (the Travail screen, their own tab). These are not posts of the labour market: no building asks for them, nobody is
 * paid a wage for them, and an empty one is no vacancy. The player shares the founders out over them with the same priority boxes and open posts as a workplace
 * (FounderPostPolicy.js), kept with the rest of the hamlet's staffing plan.
 *
 * `priority` is the box a post is in until the player moves it, `limit` how many founders it takes until he changes it (null: all of them): a new game has every founder gathering
 * and hunting.
 */
export const TAX_COLLECTOR_POST = 'founder-collector';
export const FORAGER_POST = 'founder-forager';

export const BUILDER_POST = 'founder-builder';
export const EXPLORER_POST = 'founder-explorer';

export const FOUNDER_POSTS = Object.freeze({
  [FORAGER_POST]: Object.freeze({ label: SKILL_CATALOG[FORAGING_SKILL].label, plural: 'Chasseurs-cueilleurs', emoji: SKILL_CATALOG[FORAGING_SKILL].emoji, detail: 'Nourrit les fondateurs, avec la nourriture sauvage', priority: 1, limit: null }),
  [BUILDER_POST]: Object.freeze({ label: SKILL_CATALOG[FIRST_HOUSES_SKILL].label, plural: 'Bâtisseurs-amateurs', emoji: SKILL_CATALOG[FIRST_HOUSES_SKILL].emoji, detail: 'Bâtit les premières maisons d’artisans', priority: 3, limit: null }),
  [TAX_COLLECTOR_POST]: Object.freeze({ label: 'Percepteur', plural: 'Percepteurs', emoji: '🧾', detail: 'Sans lui, ni impôts, ni cotisations, ni allocations', priority: 3, limit: null }),
  [EXPLORER_POST]: Object.freeze({ ...EXPLORER_WORDS, detail: 'Part chercher de nouveaux habitants, payé par la ville', priority: 3, limit: 1 }),
});

/** The most founders one post can hold: all those a hamlet can have. */
export const FOUNDER_POST_SEATS = SOCIAL_CATEGORY.administrators.tiers[1].maxPopulation;
