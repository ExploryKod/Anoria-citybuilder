import { FIRST_HOUSES_SKILL } from '../population/socialCategoryCatalog.js';

/**
 * The construction sites: who builds what, how long it takes and with which goods. Data only, first values to tune by playing; every delay and amount of a site is
 * here and nowhere else. The rule is SiteWorkPolicy.js, and the server's (anoria-rs/anoria-core/src/sites.rs) reads the same figures from the exported catalogs.
 *
 * Work is counted in points, whole numbers, so that both sides find the same figures.
 */

/** The points of work a well-fed builder gives in a day. The founders' hunger leaves a share of it (MealCatalog.js). */
export const BUILDER_DAILY_WORK = 100;

/** The points of work it takes a builder to bring one unit of a good to the site: fetching wood and stone is part of the building time. A day's work: a builder is seen bringing one a day. */
export const HAUL_WORK_PER_UNIT = 100;

/** The priority boxes a site can be put in, the first served first, as the workplaces'; and the one it is in until the player moves it. */
export const SITE_PRIORITY_BOXES = 5;
export const DEFAULT_SITE_PRIORITY = 3;

/** How far from the site its builders cut wood and pick up stone on the map, in tiles (Manhattan). Beyond, the goods come from a warehouse. */
export const SITE_GATHERING_RANGE = 12;

/** What a unit taken from the map is worth in the city's books, in euros (it costs no money): the value it brings to the building. */
export const SITE_GOOD_VALUES = Object.freeze({ wood: 1, rock: 1 });

/**
 * The kinds of site. `skills`: a builder must hold one of them (each belongs to one social category), and those who hold different ones work together. `maxBuilders`: the most that can work there on a day. `work`: the points of
 * building, `workPerTile` more for each tile of the footprint. `goods` and `goodsPerTile`: the same for the goods.
 *
 * `monthlyRate`: what the company bills the city for a builder's month of work, in euros, on top of the price of the building; its wages come out of it.
 *
 * `first-house`: 2 x 2 tiles, 8 units to bring (800 points) and 1200 to build: ten days for two well-fed founders.
 */
export const SITE_KINDS = Object.freeze({
  'first-house': Object.freeze({
    skills: Object.freeze([FIRST_HOUSES_SKILL, 'construction-simple']),
    maxBuilders: 6,
    work: 1200,
    workPerTile: 0,
    goods: Object.freeze({ wood: 6, rock: 2 }),
    goodsPerTile: Object.freeze({}),
    monthlyRate: 14,
  }),
  // The builders' yard: fences and a few stones. The founders can set up the first one.
  yard: Object.freeze({
    skills: Object.freeze([FIRST_HOUSES_SKILL, 'construction-simple']),
    maxBuilders: 6,
    work: 200,
    workPerTile: 0,
    goods: Object.freeze({ wood: 6, rock: 2 }),
    goodsPerTile: Object.freeze({}),
    monthlyRate: 14,
  }),
  simple: Object.freeze({
    skills: Object.freeze(['construction-simple']),
    maxBuilders: 4,
    work: 400,
    workPerTile: 100,
    goods: Object.freeze({}),
    goodsPerTile: Object.freeze({ wood: 1, rock: 1 }),
    monthlyRate: 14,
  }),
  large: Object.freeze({
    skills: Object.freeze(['btp']),
    maxBuilders: 8,
    work: 1200,
    workPerTile: 200,
    goods: Object.freeze({}),
    goodsPerTile: Object.freeze({ wood: 1, rock: 3 }),
    monthlyRate: 20,
  }),
});

/** The kind of site of a building, by the category of its catalog entry. `null`: it is put up at once, with no site (a road, a piece of decoration). */
export const SITE_KIND_BY_CATEGORY = Object.freeze({
  houses: 'simple',
  farms: 'simple',
  markets: 'simple',
  industry: 'simple',
  public: 'simple',
  decoration: null,
  infrastructure: null,
  nature: null,
  zones: null,
});

/** The buildings that are not of their category's kind: the founders' camp, set up at once, the artisans' house and the builders' yard, that the founders can build too, and the big works. */
export const SITE_KIND_BY_TYPE = Object.freeze({
  'House-Mayor': null,
  'House-Red': 'first-house',
  BuildersYard: 'yard',
  CoalPlant: 'large',
  PetrolPlant: 'large',
  NuclearPlant: 'large',
  Hospital: 'large',
  Theatre: 'large',
  Cinema: 'large',
  CentralBank: 'large',
  TradeWarehouse: 'large',
});

/** Why a site did not move on the last day played. */
export const SITE_WAITS = Object.freeze({
  builders: 'builders',
  goods: 'goods',
  money: 'money',
});
