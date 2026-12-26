/**
 * Population ceiling of a house at each tier — declared ONCE and referenced by
 * every category's tier (`maxPopulation`), so the numbers live nowhere else.
 * A category that should differ overrides its own tier's `maxPopulation`.
 * Read by HouseCapacityPolicy.maxPopulationForLevel.
 */
const TIER_MAX_POPULATION = Object.freeze({ 0: 6, 1: 6, 2: 12, 3: 18, 4: 24, 5: 30, 6: 36 });

/**
 * The rental value (valeur locative) of a house at each level, euros a year: what it is worth to live in. It shares the owner's costs among the tenants (the rents)
 * and is what the housing tax is levied on. First values, to tune with play-throughs: 100 € a place. A tent (level 0) is worth nothing: neither rent nor tax.
 */
const TIER_RENTAL_VALUE = Object.freeze({ 0: 0, 1: 600, 2: 1200, 3: 1800, 4: 2400, 5: 3000, 6: 3600 });
/** The administrators' house takes six people whatever its level: its value rises with its comfort only. */
const ADMINISTRATORS_RENTAL_VALUE = Object.freeze({ 1: 600, 2: 750, 3: 900 });

/** The business of a house of the three working categories: a cooperative that makes and sells goods (their `activityRecipe`s). */
const COOPERATIVE_ENTERPRISES = Object.freeze([Object.freeze({ id: 'cooperative', label: 'Coopérative', activity: 'recipes', premisesShare: 0.3 })]);

/** The city's administrators (the mayor's house): six, whatever the tier. */
const ADMINISTRATORS_MAX = 6;

/**
 * The skills the administrators hold, named once: the owner (collects the rents, from the first tier) and one tax collection per tax. A tax
 * nobody holds the collection of is not levied. Every rule that asks for one reads the name here, never spells it.
 */
export const OWNER_SKILL = 'proprietaire';
export const FORAGING_SKILL = 'chasse-cueillette';
export const FIRST_HOUSES_SKILL = 'construction-amateur';

export const TAX_COLLECTION_SKILLS = Object.freeze({
  housing: 'perception_th',
  income: 'perception_ir',
  vat: 'perception_tva',
  corporate: 'perception_is',
  customs: 'perception_douane',
});

/**
 * The requirements a tier can list, declared once and combined below (a kind is evaluated by
 * contexts/housing/domain/policies/HouseTierRequirementPolicy.js). Each tier repeats every earlier one explicitly:
 * `HouseLevelPolicy.js` only ever checks the CURRENT tier (to decide demotion) or the NEXT one (to decide advancement).
 */
const ROAD = Object.freeze({ kind: 'roadAccess' });
/** Walls, not canvas: a tent becomes a house on a building site, never by itself (docs/gameplay/TENTS_AND_HOUSES.md). */
export const REAL_HOUSE = Object.freeze({ kind: 'realHouse' });
const population = (min) => Object.freeze({ kind: 'population', min });
/** The diet is fully met (a market reaches the house with food). */
const FOOD = Object.freeze({ kind: 'demandMet' });
/** A quantity need served by a building (water by a tank, energy by a plant), fully met this period. */
const need = (category, outcomeField) => Object.freeze({ kind: 'serviceDemandMet', category, outcomeField });
const WATER = need('water', 'lastWaterConsumption');
const ENERGY = need('energy', 'lastEnergyConsumption');
/** How many months a service building's coverage flag holds a house as served: the tiers' requirements and the development index read the same window. */
export const SERVICE_COVERAGE_PERIODS = 2;

/** A service building reaches the house (a coverage flag kept for `coveragePeriods` periods). */
const covered = (category) => Object.freeze({ kind: 'serviceCoverage', category, coveragePeriods: SERVICE_COVERAGE_PERIODS });
/** At least `min` kinds of the retail goods (pot, plate, amphora, furniture) were drawn this period. */
const goods = (min) => Object.freeze({ kind: 'goodsVariety', min, outcomeField: 'lastGoodsConsumption' });
/** The house's own business can reach a warehouse. */
const WAREHOUSE_ACCESS = Object.freeze({ kind: 'activityAccess' });

/**
 * Single source of truth for the 3 social categories (Artisans / Commerçants /
 * Savants — French display labels live in presentation, not here) and
 * the facts tied to a category itself rather than to any one building:
 *   - `tiers`: this category's house-progression ladder, keyed by tier
 *     number (what was called `level` elsewhere — a house's own stored
 *     tier number). Any number of tiers is supported, each declaring:
 *       - `requirements`: what must hold to ADVANCE from the previous tier
 *         into this one — a list of `{ kind, ...params }` objects, each
 *         `kind` evaluated by HouseTierRequirementPolicy.js. Empty for tier 1
 *         (the starting tier). Losing a tier's own requirements (e.g. road
 *         access) demotes a house back down, exactly the inverse of advancing.
 *         A tier's `requirements` are NOT merged with the previous tier's
 *         automatically, so every earlier requirement that should still hold
 *         is repeated explicitly in every later tier's own list below — this is
 *         intentional cumulative gameplay design, not something the code infers.
 *       - `skills`: a `{ skillName: level }` map of citizen skills granted
 *         once a house is AT this tier or higher — see GroupSkillPolicy.js.
 *         A citizen's effective level for a skill is the MAX level declared
 *         for it across every tier ≤ the house's own level. A workplace opts
 *         into hiring a skill via its own `employment.requiredSkill` fact
 *         (+ optional `requiredSkillLevel`, default 1) — see
 *         shared/asset-economy/buildingEconomy.js; the skill string is the join
 *         key between the two, declared once here.
 *     Adding a tier, changing what unlocks it, or changing what it grants
 *     is a catalog edit here, never a code change in the policies that read it.
 *   - `eligibleSectors`: which employment sectors this category's citizens
 *     may be counted against in the per-group employment summary (see
 *     contexts/employment/domain/computeCityEmploymentSummary.js) — a coarse
 *     fact for that summary/HUD only; the actual worker-to-workplace
 *     assignment is skill-based.
 *   - `enterprises`: the legal forms of the businesses the houses of this category run, shown as the pills of the
 *     house's Enterprises tab: `{ id, label, activity }`, `activity` being what the form does (`recipes`: makes and sells goods,
 *     `rental`: lets the houses to the other houses). A `recipes` form also declares its `premisesShare`: the share of the house
 *     (a fraction of its upkeep) set aside for its activity, which the business rents from the owner apart from the home's rent.
 *     The one shown first is the only one, or the one flagged `default: true`
 *     (see houseEnterprises in workforceQueries.js: several without a default is an error).
 *
 * Data only — no functions that compute or decide anything, no imports from
 * `src/contexts/**`. Same hard rules as buildingCatalog.js.
 *
 * THE LADDER (2026-10-11, identical for the 3 categories; only the skills a class holds differ). Read a row as: what a
 * house AT that level needs, met, to evolve to the next level (= the next tier's `requirements`); and the skills it holds
 * once it is at it, one level AHEAD of the buildings they staff (a tier's list can only be met if its buildings can be
 * run already), exactly as the old ladder did:
 *   0 (tente)   — where everybody starts, for free. Only the vital trades, no business, no rent. It becomes a cabane on a building site somebody pays for.
 *                 Skills: farmer and simple building work (artisans), food sale and storage (merchants), water (savants).
 *   1 (cabane)  — needs food (a market), water (a tank), a dispensary (Doctor).
 *                 Skills: the deals with the trade cities (merchants), medicine and primary teaching (savants).
 *   2           — + one retail good, fire cover (fire station), a warehouse within reach of its business, energy (a plant).
 *                 Skills: the pottery, wood and oil chains, energy and public works, the macadam (artisans), handling and finance (merchants), fire (savants).
 *   3           — + two retail goods, a hospital, a police station, a café-restaurant (the Taverne).
 *                 Skills: the other industry chains and telecoms (artisans), hospitality (merchants), the hospital and police (savants).
 *   4, 5, 6     — placeholders made of the services the old ladder kept (public bath, school, theatre, cinema, library) and
 *                 more retail goods, to be redesigned.
 * Population thresholds continue the +4 progression (1/4/8/12/16). Every building with `employment.workerNeed > 0` is wired
 * to a skill granted somewhere on this ladder.
 */
export const SOCIAL_CATEGORY = Object.freeze({
  artisans: Object.freeze({
    eligibleSectors: Object.freeze([1, 3, 4]),
    enterprises: COOPERATIVE_ENTERPRISES,
    // A grave illness (HEALTH_SEVERE_BELOW, INVALIDITY_MONTHS in a row) makes an artisan invalid for good: manual work wears the body out and does not heal.
    invalidity: Object.freeze({ permanent: true }),
    tiers: Object.freeze({
      0: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[0],
        rentalValue: TIER_RENTAL_VALUE[0],
        requirements: Object.freeze([]),
        skills: Object.freeze({ fermier: 1, 'construction-simple': 1 }),
      }),
      1: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[1],
        rentalValue: TIER_RENTAL_VALUE[1],
        requirements: Object.freeze([REAL_HOUSE]),
        skills: Object.freeze({}),
      }),
      2: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[2],
        rentalValue: TIER_RENTAL_VALUE[2],
        requirements: Object.freeze([ROAD, population(1), FOOD, WATER, covered('doctor'), covered('primarySchool')]),
        skills: Object.freeze({ artisanat: 1, energie: 1, btp: 1 }),
      }),
      3: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[3],
        rentalValue: TIER_RENTAL_VALUE[3],
        requirements: Object.freeze([ROAD, population(4), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(1), covered('fire'), WAREHOUSE_ACCESS, ENERGY]),
        skills: Object.freeze({ 'artisanat-specialise': 1, telecoms: 1, 'energie-nucleaire': 1 }),
      }),
      4: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[4],
        rentalValue: TIER_RENTAL_VALUE[4],
        requirements: Object.freeze([
          ROAD, population(8), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(2), covered('fire'), WAREHOUSE_ACCESS, ENERGY,
          covered('hospital'), covered('police'), covered('pub'),
        ]),
        skills: Object.freeze({}),
      }),
      5: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[5],
        rentalValue: TIER_RENTAL_VALUE[5],
        requirements: Object.freeze([
          ROAD, population(12), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(3), covered('fire'), WAREHOUSE_ACCESS, ENERGY,
          covered('hospital'), covered('police'), covered('pub'), covered('school'),
        ]),
        skills: Object.freeze({}),
      }),
      6: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[6],
        rentalValue: TIER_RENTAL_VALUE[6],
        requirements: Object.freeze([
          ROAD, population(16), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(4), covered('fire'), WAREHOUSE_ACCESS, ENERGY,
          covered('hospital'), covered('police'), covered('pub'), covered('school'),
          covered('theatre'), covered('cinema'), covered('library'),
        ]),
        skills: Object.freeze({}),
      }),
    }),
  }),
  merchants: Object.freeze({
    eligibleSectors: Object.freeze([2]),
    enterprises: COOPERATIVE_ENTERPRISES,
    // A merchant who falls gravely ill is invalid only while his health stays that low: he works again when it recovers.
    invalidity: Object.freeze({ permanent: false }),
    tiers: Object.freeze({
      0: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[0],
        rentalValue: TIER_RENTAL_VALUE[0],
        requirements: Object.freeze([]),
        skills: Object.freeze({ 'vente-alimentaire': 1, 'stockage-alimentaire': 1 }),
      }),
      1: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[1],
        rentalValue: TIER_RENTAL_VALUE[1],
        requirements: Object.freeze([REAL_HOUSE]),
        // 'negoce': the trade warehouse, where the deals for the trade cities are held: open to the merchants from their first house.
        skills: Object.freeze({ negoce: 1 }),
      }),
      2: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[2],
        rentalValue: TIER_RENTAL_VALUE[2],
        requirements: Object.freeze([ROAD, population(1), FOOD, WATER, covered('doctor'), covered('primarySchool')]),
        // 'manutention' (the warehouses), 'finance' (the bank) and 'assurance' (the insurance companies): the group's own Commerces sector.
        skills: Object.freeze({ finance: 1, manutention: 1, assurance: 1 }),
      }),
      3: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[3],
        rentalValue: TIER_RENTAL_VALUE[3],
        requirements: Object.freeze([ROAD, population(4), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(1), covered('fire'), WAREHOUSE_ACCESS, ENERGY]),
        skills: Object.freeze({ hospitality: 1 }),
      }),
      4: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[4],
        rentalValue: TIER_RENTAL_VALUE[4],
        requirements: Object.freeze([
          ROAD, population(8), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(2), covered('fire'), WAREHOUSE_ACCESS, ENERGY,
          covered('hospital'), covered('police'), covered('pub'),
        ]),
        skills: Object.freeze({}),
      }),
      5: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[5],
        rentalValue: TIER_RENTAL_VALUE[5],
        requirements: Object.freeze([
          ROAD, population(12), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(3), covered('fire'), WAREHOUSE_ACCESS, ENERGY,
          covered('hospital'), covered('police'), covered('pub'), covered('school'),
        ]),
        skills: Object.freeze({}),
      }),
      6: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[6],
        rentalValue: TIER_RENTAL_VALUE[6],
        requirements: Object.freeze([
          ROAD, population(16), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(4), covered('fire'), WAREHOUSE_ACCESS, ENERGY,
          covered('hospital'), covered('police'), covered('pub'), covered('school'),
          covered('theatre'), covered('cinema'), covered('library'),
        ]),
        skills: Object.freeze({}),
      }),
    }),
  }),
  scholars: Object.freeze({
    eligibleSectors: Object.freeze([6]),
    enterprises: COOPERATIVE_ENTERPRISES,
    // Same for a scholar: invalid only while his health stays that low.
    invalidity: Object.freeze({ permanent: false }),
    tiers: Object.freeze({
      0: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[0],
        rentalValue: TIER_RENTAL_VALUE[0],
        requirements: Object.freeze([]),
        skills: Object.freeze({ hydraulique: 1 }),
      }),
      1: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[1],
        rentalValue: TIER_RENTAL_VALUE[1],
        requirements: Object.freeze([REAL_HOUSE]),
        // The dispensary (Doctor) and the primary school: with the water tank, the 2 + 2 + 2 posts leave nobody of a first house out of work.
        skills: Object.freeze({ 'medecine-proximite': 1, instruction: 1 }),
      }),
      2: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[2],
        rentalValue: TIER_RENTAL_VALUE[2],
        requirements: Object.freeze([ROAD, population(1), FOOD, WATER, covered('doctor'), covered('primarySchool')]),
        skills: Object.freeze({ incendie: 1 }),
      }),
      3: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[3],
        rentalValue: TIER_RENTAL_VALUE[3],
        requirements: Object.freeze([ROAD, population(4), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(1), covered('fire'), WAREHOUSE_ACCESS, ENERGY]),
        // The hospital (hospital medicine) and the police station gate tier 4: ready one tier ahead.
        skills: Object.freeze({ 'medecine-hospitaliere': 1, securite: 1 }),
      }),
      4: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[4],
        rentalValue: TIER_RENTAL_VALUE[4],
        requirements: Object.freeze([
          ROAD, population(8), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(2), covered('fire'), WAREHOUSE_ACCESS, ENERGY,
          covered('hospital'), covered('police'), covered('pub'),
        ]),
        // Ready ahead of tier 5's school.
        skills: Object.freeze({ education: 1 }),
      }),
      5: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[5],
        rentalValue: TIER_RENTAL_VALUE[5],
        requirements: Object.freeze([
          ROAD, population(12), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(3), covered('fire'), WAREHOUSE_ACCESS, ENERGY,
          covered('hospital'), covered('police'), covered('pub'), covered('school'),
        ]),
        // Ready ahead of tier 6's theatre (the performing arts), cinema (entertainment) and library.
        skills: Object.freeze({ entertainment: 1, 'arts-scene': 1 }),
      }),
      6: Object.freeze({
        maxPopulation: TIER_MAX_POPULATION[6],
        rentalValue: TIER_RENTAL_VALUE[6],
        requirements: Object.freeze([
          ROAD, population(16), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(4), covered('fire'), WAREHOUSE_ACCESS, ENERGY,
          covered('hospital'), covered('police'), covered('pub'), covered('school'),
          covered('theatre'), covered('cinema'), covered('library'),
        ]),
        skills: Object.freeze({}),
      }),
    }),
  }),
  // The city's administrators (the mayor's house): six at most, whatever the tier. From the first tier, with no requirement, they hold
  // `proprietaire` (collects the rents and lets the other houses be built, see the houses' `requiresPlaced`) and the collection of every tax
  // (citizen, income, VAT, companies' tax, customs), and hunt and gather the wild food they live on (`chasse-cueillette`), and build the artisans' houses (`construction-amateur`; both in FounderPostCatalog.js). The second tier grants nothing yet. No workplace asks for these as a worker:
  // they are the house's own functions, and the house reaches its tiers only while its needs are paid (from the rents, and the pay of those in a public office).
  // The one exception is `banque-centrale`: the central bank's two posts are filled by appointment from this house (`employment.appointed`), not by the
  // labour market, and they are paid by the city, as the tax collectors are.
  administrators: Object.freeze({
    eligibleSectors: Object.freeze([]),
    // They let the city's houses: a property company, which collects the rents (the `proprietaire` skill).
    enterprises: Object.freeze([Object.freeze({ id: 'sci', label: 'SCI', activity: 'rental' })]),
    // Governing is not a post of the labour market (see workforceQueries.js): no hiring, no unemployment, no benefit.
    seeksWork: false,
    // They stand outside health altogether: they fall neither ill nor invalid and neither die of poor health nor take their own lives, and no health figure counts them (see
    // workforceQueries.js `houseIsOutsideHealth`). Their house cannot be demolished and holds the owner of every building, so it must never empty.
    outsideHealth: true,
    tiers: Object.freeze({
      1: Object.freeze({
        maxPopulation: ADMINISTRATORS_MAX,
        rentalValue: ADMINISTRATORS_RENTAL_VALUE[1],
        requirements: Object.freeze([]),
        skills: Object.freeze({
          [FORAGING_SKILL]: 1,
          [FIRST_HOUSES_SKILL]: 1,
          [OWNER_SKILL]: 1,
          [TAX_COLLECTION_SKILLS.housing]: 1,
          [TAX_COLLECTION_SKILLS.income]: 1,
          [TAX_COLLECTION_SKILLS.vat]: 1,
          [TAX_COLLECTION_SKILLS.corporate]: 1,
          [TAX_COLLECTION_SKILLS.customs]: 1,
          'banque-centrale': 1,
        }),
      }),
      // The second tier grants no skill yet: what it will bring the administrators is still to be settled.
      2: Object.freeze({
        maxPopulation: ADMINISTRATORS_MAX,
        rentalValue: ADMINISTRATORS_RENTAL_VALUE[2],
        requirements: Object.freeze([ROAD, population(1), FOOD, WATER, covered('doctor'), covered('primarySchool')]),
        skills: Object.freeze({}),
      }),
      3: Object.freeze({
        maxPopulation: ADMINISTRATORS_MAX,
        rentalValue: ADMINISTRATORS_RENTAL_VALUE[3],
        requirements: Object.freeze([ROAD, population(4), FOOD, WATER, covered('doctor'), covered('primarySchool'), goods(1), covered('fire'), WAREHOUSE_ACCESS, ENERGY]),
        skills: Object.freeze({}),
      }),
    }),
  }),
});
