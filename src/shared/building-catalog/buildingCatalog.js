/**
 * Building catalog — single source of truth for STATIC, DECLARATIVE facts
 * about each building type, shared (read-only) across bounded contexts.
 *
 * Hard rules for this file (do not violate them when editing):
 *   1. Data only — no functions that compute or decide anything, no side
 *      effects, no imports from a bounded context (`src/contexts/**`).
 *   2. No behavior — evolution rules, road-access checks, supply flows,
 *      etc. stay in their owning bounded context's domain/policies. This
 *      file never decides *what happens*, only *what is true* about a type.
 *   3. Add a field here only when the same fact is genuinely duplicated
 *      across ≥2 consumers today. Don't pre-model facts nobody needs yet
 *      (e.g. there is intentionally no "dependencies" section until a real
 *      duplicated fact justifies one).
 *
 * The raw per-id entries live in shared/asset-economy/ (buildingEconomy.js /
 * natureEconomy.js / terrainEconomy.js), split by the same theme every other
 * declarative catalog in this codebase uses. This file only merges the three
 * theme catalogs and re-exports under the historic name — it has NO idea
 * Kenney exists, or any other source; that knowledge lives inside
 * buildingEconomy.js itself (which folds Kenney's auto-generated registry
 * into the building theme, same pattern as
 * shared/asset-footprint/buildingFootprint.js). Edit an id's facts in its
 * theme file, never here.
 *
 * Each bounded context keeps its own accessor/policy file (e.g.
 * `EmploymentSectorCatalog.js`, `BuildingMaintenanceBreakdownPolicy.js`,
 * `HouseTypeCatalog.js`, `BuildingNotifications.js`) and derives its
 * exports from `buildingCatalog` below. Callers keep using those BC-owned
 * accessors — nothing outside this folder should read `buildingCatalog`
 * directly except those derivation points. This keeps a single edit point
 * (this file) while preserving bounded-context intent and boundaries.
 *
 * Section ownership:
 *   displayName      → presentation (toasts, tooltips, UI labels)
 *   construction     → construction BC + presentation (cost, UI category)
 *   employment       → employment BC (sector, worker requirements)
 *   accounting       → accounting BC (recurring maintenance cost)
 *   residentialGroup → permanent social group tied to a house color (Housing +
 *     Employment). Never changes after placement — unlike `level`, which is
 *     mutable per-instance state persisted on the house row, not a catalog fact.
 *   resourceRoles    → Supply BC (which resource categories this building type
 *     produces/collects/holds/distributes/consumes, and at what range). Structural
 *     facts about the TYPE (a farm always produces wheat) — unlike a walker
 *     journey, which is conditional and belongs to an event, not a type.
 *     See contexts/supply/domain/policies/ResourceRolePolicy.js.
 *
 * No `walker` section here on purpose: a walker never exists without a
 * triggering domain event, so origin/destination/road-requirement are
 * facts about that EVENT, not about a building type — see
 * shared/gameplay/walkerEventCatalog.js.
 *
 * Collision footprint (gridSize/footprintWidth/footprintDepth) does NOT live
 * here — it's a single-sourced fact in shared/asset-footprint/resolveFootprint.js
 * (Kenney's own auto-generated registry for Kenney ids, a sparse hand-authored
 * override elsewhere for anything non-1×1, default 1×1). Call resolveFootprint(id)
 * / resolveGridSize(id) instead of expecting it on a construction entry here.
 *
 * @typedef {Object} BuildingConstructionFacts
 * @property {number} price
 * @property {string} category
 *
 * @typedef {Object} BuildingEmploymentFacts
 * @property {number} sector
 * @property {number} [workerNeed] Omitted when computed dynamically by the
 *   owning bounded context.
 * @property {number} [permanentPosts] The posts open all year when `workerNeed` is only the most it can take (see openPosts.js): the others open in the month of the harvest, as the
 *   hamlet grows (`inhabitantsPerPost`) or with the construction sites.
 * @property {number} [inhabitantsPerPost] One post for each such number of inhabitants of the hamlet, between `permanentPosts` and `workerNeed`.
 * @property {number} [foundingPosts] The crew a construction company's founding capital and month are costed on.
 * @property {string} [requiredSkill] Citizen skill a worker must have to staff
 *   this workplace (see shared/population/socialCategoryCatalog.js). Omitted
 *   means any worker can staff it.
 * @property {number} [pollution] How much the work itself exposes its workers to dust, fumes or noise, from 1 (light) to 3 (heavy; see
 *   HealthFactorCatalog.js). It touches the workers' health (not the neighbours'). Omitted means the work exposes them to nothing.
 * @property {boolean} [appointed] The posts are filled by appointment from the house(s) that grant `requiredSkill`, not by the labour market:
 *   those residents look for no job (the administrators), and are neither hired, nor unemployed, nor paid by the building.
 *
 * @typedef {Object} BuildingAccountingFacts
 * @property {number} maintenance
 *
 * @typedef {'artisans' | 'merchants' | 'scholars' | 'administrators'} ResidentialGroup
 *
 * @typedef {'producer' | 'collector' | 'hub' | 'distributor' | 'consumer'} ResourceRoleKind
 *
 * @typedef {Object} ResourceRoleFacts
 * @property {ResourceRoleKind} role
 * @property {string[]} categories Resource categories this role applies to (e.g. ['wheat']).
 * @property {number} [range] Manhattan tiles this role reaches — only meaningful for
 *   'collector' (pulls from nearby producer/hub) and 'distributor' (pushes to
 *   nearby consumers). REQUIRED on every 'distributor' (use Infinity for "everywhere"):
 *   it is the only place a service's reach lives — no global fallback exists in code
 *   (see ResourceRolePolicy.requireRangeForRole). Omitted for 'producer'/'hub'/'consumer'.
 * @property {number} [linkCapacity] Max number of distributors a 'hub' can
 *   stay linked to at once (e.g. how many markets one windmill can serve).
 *   Only meaningful for 'hub'.
 * @property {Array<{ id: string, label: string, note?: string, categories: string[] }>} [storageViews] On a 'hub' role: the flows of goods it
 *   holds, read apart in its info panel (one chart each — e.g. a trade warehouse's exports and imports). Omitted: one chart.
 * @property {number} [maxStock] Max total units this building type can hold
 *   (a silo's storage, a market stall's shelves). Declared on the role
 *   entry that holds the stock. Omitted means UNBOUNDED — there is no
 *   hidden default anywhere in code; this is the only place a ceiling
 *   is set. Read via resourceRoleQueries.getMaxStockForBuilding.
 * @property {{ inhabitantsPerWorker: number, serveFirst: string }} [capacity] On a 'distributor' of a 'flag' service: how many inhabitants it
 *   reaches in a period, per worker in post (so an unstaffed or understaffed service reaches fewer), and `serveFirst`, the rule that orders the
 *   houses when it cannot reach them all (a rule the supply's service queue knows, e.g. 'lowestHealth'). Omitted means it reaches every house
 *   of its range. Houses are served whole: one that does not fit what is left is passed over.
 * @property {'building' | 'population'} [scale] Only for a 'producer'
 *   entry on a building that has inhabitants (household gathering): how
 *   `amount` is read. 'building' (default) = a fixed amount whatever the
 *   population; 'population' = amount × the building's inhabitants.
 * @property {boolean} [gatheredOverMonth] On a 'producer' harvested once a year: the crop is the share of the month's hands that were there, not what stood on the first day.
 *   An input (`inputs`) may carry a `when` schedule: it is asked only in the months it names (the fodder of the cows, when there is no grass).
 * @property {boolean} [requiresOperational] A 'producer' is normally gated
 *   on being operational (road + staffed, see OperationalGatePolicy.js).
 *   `false` lifts that gate — e.g. a house gathering food without a road.
 *   Defaults to true.
 * @property {{ unit: string }} [schedule] When this role only acts on a
 *   schedule (a farm harvesting once a year, a windmill collecting only in
 *   December) — see contexts/supply/domain/policies/ResourceSchedulePolicy.js
 *   for the shape per `unit`. Omitted means unconditional (fires whenever
 *   the owning command runs, e.g. a market restocking/distributing monthly).
 * @property {number} [amount] Units this role produces/moves per scheduled
 *   occurrence (a farm's annual yield, a distributor's batch size) — the
 *   same concept regardless of role, not a "yield" special case. On a
 *   'consumer' role only, read as a per-capita rate (demand = pop × amount),
 *   not a flat quantity — see ConsumeResource.js.
 * @property {{ periods: number }} [stockTarget] On a 'consumer' role: how many
 *   periods of its own demand (pop × `amount`) it wants to hold. A distributor
 *   fills only the gap up to that target; omitted means the consumer takes
 *   whatever it is offered. See ResourceRolePolicy.computeConsumerDeficit.
 * @property {boolean} [mealByMeal] On a 'consumer' role: its stock is eaten a meal a day (FeedHouses.js), so the once-a-period consumption leaves it alone.
 * @property {string} [totalKey] Which stock field aggregates this role's
 *   categories (e.g. 'food' for wheat/carrot/cabbage/fruit/game). Required
 *   when `categories` has more than one entry — a role with 0 or 1 category
 *   needs none, it's its own total. See ResourceRolePolicy.getTotalKeyForRole.
 * @property {'quantity' | 'flag'} [consumption] Whether this role's transfers
 *   move a depleting numeric stock ('quantity', the default — take/add,
 *   source can run out) or simply mark the consumer "served this period"
 *   with no stock movement at all ('flag' — a coverage-style service, e.g.
 *   a tank's water service reaching nearby houses). See
 *   DistributeResourceToConsumers.js. A building type can hold more than one
 *   entry for the SAME role when they differ by category and/or this field
 *   (e.g. a house is both a 'quantity' food consumer and a 'flag' doctor
 *   consumer) — see ResourceRolePolicy's `category`/`consumption` accessor
 *   params, which disambiguate exactly that case.
 * @property {{ field?: string, unit: 'year' | 'month' }} [periodLock] Once-per-period
 *   lock for this role, and at what granularity. Two shapes:
 *   `{ field, unit }` uses one dedicated building field (e.g. a farm's
 *   `lastProductionYear`) — reserve this for a role that will only ever
 *   hold ONE such lock. `{ unit }` (no `field`) uses the SHARED
 *   `servedFlags` object keyed by category (e.g. `{ doctor: 3 }`) — the same
 *   "one field, many keys" shape `stocks` already uses for quantity
 *   resources — so a new 'flag'-consumption service (a school, a bath
 *   house, ...) never needs a new field name, only a new catalog entry.
 *   Omitted `periodLock` entirely means the role never locks (nothing to
 *   gate, e.g. an unconditional distributor). This is the ONLY place a
 *   lock field name (when one is used at all) is declared — see
 *   contexts/supply/domain/policies/PeriodLockPolicy.js, which knows
 *   nothing about "producer", "consumer", or any resource/service name.
 * @property {number} [shelfLifeFactor] On a 'hub' entry: how many times longer the goods it holds keep than their own
 *   shelf life (ResourceCategoryCatalog.js), because the place is built to keep them (a granary, a warehouse). Omitted
 *   means 1. A good whose shelf life is infinite never goes bad, whatever the factor.
 * @property {boolean} [unlimitedSupplierCredit] On a 'hub' entry: what the hub buys is not held back by its money and its suppliers' credit (see
 *   SupplierCreditPolicy.js). For a hub whose trade is not measured by its sales in the journal (the trade warehouse buys the merchants' deals and the imports
 *   to pass them on abroad). Omitted means the hub buys within its means.
 * @property {Array<{ id: string, label: string, icon?: string, when?: object, amount?: number, factor?: number, inputs?: object[], missed?: number, wait?: boolean }>} [cycle]
 *   On a 'producer' entry: a chain of steps instead of a single production. `when` is a schedule (see
 *   ResourceSchedulePolicy.js); the first step sets a base (`amount`), each next one multiplies the running
 *   value (`factor`); the product is credited to the stock when the last step is done. `missed` is the factor
 *   applied when the window closed with the step undone (0 voids the cycle, 1 ignores the step, in between
 *   degrades it); `wait: true` lets the step be done after its window instead. A step's `inputs` work as on
 *   the entry. The step `id` names it for the graphics (see the mesh catalog's `cycleGraphics`).
 * @property {{ schedule: object }} [sale]
 *   On a 'producer' entry: when a hub may collect its goods. Outside this window they stay in its stock.
 *   Omitted means no window of its own (the hub's schedule alone decides).
 * @property {Array<{ category: string, amount: number, from?: { role: ResourceRoleKind, range?: number } }>} [inputs]
 *   On a 'producer' entry: goods it consumes to make its output (a recipe rather than a source). Read
 *   from the building's own stock, or — with `from` — drawn from the nearest working buildings of that
 *   role (a warehouse hub) within `range` that hold the good. A recipe runs only when every input is there.
 * @property {{ resource: string, range: number, consume?: number }} [source]
 *   Makes a 'producer' entry a RAW-MATERIAL producer: it only works while
 *   `range` Manhattan tiles around the building hold a natural resource of
 *   kind `resource` (see BuildingDefinition.naturalResource), and each
 *   production uses up `consume` of them (default 1) — a depleted source is
 *   removed from the game. The same fact gates placement (no ghost beyond the
 *   range) and the "no resource" warning, so the range is declared once here.
 *   Omitted means the entry needs nothing natural (a farm, a workshop).
 * @property {string[]} [clients] On a 'producer' whose goods go to a hub: the building types it serves first, in
 *   order (the default the player can change in the Clients tab). Every other building type that buys these goods
 *   follows, in catalog order — a type is never left out by omission, unless `clientsOnly` is set.
 * @property {boolean} [clientsOnly] On a 'producer' with `clients`: the listed types are the ONLY ones that may draw these
 *   goods (no other buyer, no trade city), instead of just the first in line. Every listed type must buy the good.
 * @property {'hub' | 'house'} [deliversTo] On a 'producer': where its output structurally ends up.
 *   Omitted (default) means 'hub' — collected by a 'hub'-role building elsewhere, the chain every
 *   producer used until 2026-10-10. 'house' means it never reaches a hub at all: the SAME building's own
 *   'distributor' role (no hubLink — see below) hands it straight to houses instead (e.g. the water tank's own
 *   'water', produced and distributed by the tank alone). Declared explicitly rather than inferred from
 *   "does any hub role happen to exist for this category" so a later gameplay change (a different
 *   building playing hub, a producer switching destination) is a catalog edit, never new code — read by
 *   GetClientPriorityBoardForBuilding.js (Clients-tab message) and marketInfoFormat.js (État-tab label).
 * @property {number} [emptyRate] On a 'hub' role: units of a good it gives to the other hubs per tick when its order
 *   for that good is "empty" (see EmptyHubGoods.js). Required on any hub that can be ordered to empty.
 * @property {string} [outcomeField] On a 'quantity' 'consumer' role: the row field its outcome (units wanted, taken,
 *   unfed) is filed under — one per need, so a building using up several things keeps each outcome apart.
 * @property {{ sourceLinkField?: string, range?: number, hubTypes?: string[], linksField?: string, linkTargetIdField?: string, allocationField?: string }} [hubLink]
 *   Hub-to-distributor link storage field names for this role — the
 *   'distributor' side declares `sourceLinkField` (which of its own fields
 *   points at its assigned hub); the 'hub' side declares `linksField`/
 *   `linkTargetIdField`/`allocationField` (its own linked-distributors list
 *   shape). Omitted means this role never participates in a hub link (e.g.
 *   a distributor with no hub leg, like a school). Resolved via
 *   ResourceRolePolicy.getHubLinkForRole — no separate policy module, since
 *   there's nothing to compute here, only field names to read (unlike
 *   periodLock's unit-resolution logic).
 *   The 'distributor' side also declares WHICH hub it may link to: `range` (Manhattan tiles, REQUIRED
 *   with `sourceLinkField`) and, optionally, `hubTypes` (catalog ids of the only hubs it may use —
 *   omitted means any hub holding its goods). A building with several 'distributor' entries links each
 *   to its own hub, in its own `sourceLinkField`.
 *   `selection: 'nearest'` (with `directionOrder`, every orientation once) lifts the hub's `linkCapacity` for this link: the distributor draws on EVERY hub in range, the nearest first
 *   (then by the order of orientations), the next when the nearest has not enough (TransferHubToHub); `sourceLinkField` keeps the first of them.
 *
 * @typedef {Object} PlacementRequirement
 * @property {ResourceRoleKind} role Role another, already-placed building must
 *   hold (e.g. 'hub') for this placement to be allowed.
 * @property {string[]} categories Which of that role's categories satisfy it.
 * @property {number} [range] Manhattan tiles to search within. Omitted means
 *   anywhere in the city (no distance limit).
 * @property {boolean} [requiresCapacity] When true, the found building must
 *   also have room under its own `linkCapacity` (not already at its cap).
 * @property {number} [maxPerHub] However many buildings of the role stand (in range or not), this building may be placed only up to `maxPerHub` times each:
 *   a market for each granary. Placement counts them (`placedCount`); the link has no capacity of its own (see `hubLink.selection`).
 * @property {ReadonlyArray<string>} [directionOrder] Among hubs equally near, the order of orientations that decides which one is the owner (HubPriorityPolicy.js).
 *
 * @typedef {Object} BuildingDefinition
 * @property {string} [displayName]
 * @property {BuildingConstructionFacts} construction
 * @property {BuildingEmploymentFacts} [employment]
 * @property {BuildingAccountingFacts} [accounting]
 * @property {ResidentialGroup} [residentialGroup]
 * @property {ResourceRoleFacts[]} [resourceRoles] A building can hold more than
 *   one role at once (e.g. a windmill both collects from farms and holds a hub
 *   stock for markets to pull from).
 * @property {string} [naturalResource] The kind of natural resource this
 *   building IS (a tree is 'wood'). Matched against a producer's `source`.
 * @property {string[]} [deposits] On a nature building: the kinds of deposit it contains besides what it IS
 *   (`naturalResource`), each counted in its own `stocks` field. See depositQueries.js.
 * @property {Record<string, { share: number }>} [tileDeposits] On a terrain: the deposits its ground carries, and the
 *   share of its tiles that hold each.
 * @property {boolean} [isRoad] This type is a road (every variant of the road tool declares it): see roadQueries.js.
 * @property {string} [roadTool] On a road: the tool it is a piece of (the tool names itself); its upkeep is the tool's.
 * @property {number} [roadGrade] On a road tool: how good its surface is; a road is never replaced by one of a lower grade.
 * @property {string} [builtWithSkill] On a road tool: the skill a house of the hamlet must hold for it to be laid. Omitted: anybody can.
 * @property {number} [roadRange] How far a road may be for this building to count as connected: tiles of
 *   Manhattan distance from ANY tile of its footprint to a road tile. Omitted means 1 (a road touching it).
 *   Only meaningful when the building needs a road (see `requiresRoad`).
 * @property {boolean} [requiresRoad] Whether the building needs a road next to
 *   it to work: to employ, to produce, to trade, to be served, to host
 *   inhabitants. Omitted means true. `false` means NOTHING the building does
 *   depends on a road — every context reads this one fact (via
 *   resourceRoleQueries.requiresRoad / isRoadNeedMet) instead of checking
 *   road counts or type names on its own.
 * @property {number} [maxPerHamlet] How many of this building a hamlet can hold (the mayor's house: one). Omitted means no limit.
 * @property {boolean} [liquidatedWhenInsolvent] The company is liquidated and demolished when its debts stay open the grace months in a row (the insurance companies).
 * @property {ReadonlyArray<{ id: string, name: string, premiumRate?: number }>} [companies] The companies this building can be, in the order they are founded (the insurance building):
 *   each placement takes the first one no standing building holds (`companyId` on its row), and a type that lists companies limits itself to as many (`maxPerHamlet`).
 * @property {boolean} [undemolishable] The player cannot demolish this building (the mayor's house: its owners hold every other building, so it cannot
 *   leave; a "move" will come later). Omitted means it can be demolished.
 * @property {{ founders: number }} [foundingCamp] A new game starts with this building standing and that many people in it
 *   (one building of the catalog declares it).
 * @property {string[]} [requiresPlaced] Building types that must already be placed in the hamlet before this one can be
 *   (every house waits for the mayor's house). Omitted/empty means unconstrained.
 * @property {PlacementRequirement[]} [placementRequires] One or more other
 *   buildings that must already be placed (and, if `requiresCapacity`, have
 *   room) before this building can be placed at all — e.g. a market can't be
 *   placed without a windmill hub in range. Omitted/empty means unconstrained.
 */

import { BUILDING_ECONOMY } from '../asset-economy/buildingEconomy.js';
import { NATURE_ECONOMY } from '../asset-economy/natureEconomy.js';
import { TERRAIN_ECONOMY } from '../asset-economy/terrainEconomy.js';

/** @param {any} value */
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/**
 * Merge of the three theme-split economy catalogs (asset-economy/) — kept
 * as one compat export so every existing bounded-context derivation point
 * (EmploymentSectorCatalog.js, BuildingMaintenanceBreakdownPolicy.js,
 * HouseTypeCatalog.js, BuildingNotifications.js, ...) needs zero changes.
 * Add/edit an entry in its theme file (buildingEconomy.js / natureEconomy.js
 * / terrainEconomy.js), never here — this file itself never names a source.
 *
 * @type {Readonly<Record<string, BuildingDefinition>>}
 */
export const buildingCatalog = deepFreeze({
  ...BUILDING_ECONOMY,
  ...NATURE_ECONOMY,
  ...TERRAIN_ECONOMY,
});

/**
 * @param {string} id
 * @returns {BuildingDefinition | undefined}
 */
export function getBuildingDefinition(id) {
  return id ? buildingCatalog[id] : undefined;
}

/**
 * Whether the catalog forbids demolishing this building (the mayor's house: its owners hold every other building). Said once, here, so that the command that
 * demolishes and the screen that offers to are never of two minds.
 * @param {string | null | undefined} id
 * @returns {boolean}
 */
export function isUndemolishable(id) {
  return getBuildingDefinition(id)?.undemolishable === true;
}
