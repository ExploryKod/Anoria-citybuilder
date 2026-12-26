/**
 * Read model for Employment use cases (labor sources + workplaces).
 */
export function createEmploymentBuildingSnapshot({
  id,
  type = '',
  x = null,
  y = null,
  roadCount = 0,
  pop = 0,
  level = 2,
  worker = 0,
  workerNeed = 0,
  sector = 0,
  workerSources = {},
  appointedFrom = {},
  crews = null,
  crewFloor = null,
  freeTime = null,
  expedition = null,
  wealthy = false,
} = {}) {
  if (!id || typeof id !== 'string') {
    throw new Error('EmploymentBuildingSnapshot: id is required');
  }

  return Object.freeze({
    id,
    type: typeof type === 'string' ? type : '',
    x: typeof x === 'number' ? x : null,
    y: typeof y === 'number' ? y : null,
    roadCount: Number.isInteger(roadCount) ? roadCount : 0,
    pop: Number.isFinite(pop) ? Math.max(0, Math.floor(pop)) : 0,
    // The house's real tier (1-5 — see socialCategoryCatalog.js), needed
    // as-is (not collapsed to "1 or 2") so a house's skill LEVEL (e.g.
    // `medical` 2, only granted from tier 5) is resolvable from this
    // snapshot alone. Defaults to 2 so non-house workplaces (no
    // tier concept) keep prior behavior (skills of a level-2, i.e. any
    // "already past tier 1", house).
    level: Number.isInteger(level) && level >= 0 ? level : 2,
    worker: Number.isFinite(worker) ? Math.max(0, Math.floor(worker)) : 0,
    workerNeed: Number.isFinite(workerNeed) ? Math.max(0, Math.floor(workerNeed)) : 0,
    sector: Number.isFinite(sector) ? Math.floor(sector) : 0,
    // The houses this building's workers come from (`{ houseId: count }`) — a house reads it to know how many of its
    // own residents are working anywhere, the single rule behind both its civil-servant count and the city's.
    workerSources: workerSources && typeof workerSources === 'object' ? workerSources : {},
    // The residents the posts of an appointed workplace (`employment.appointed`, the central bank) are filled with, `{ houseId: count }`: named by the house,
    // no part of the labour market, so they are in no house's `workerSources` (those count the jobs a house's workers hold, and its seekers of work).
    appointedFrom: appointedFrom && typeof appointedFrom === 'object' ? appointedFrom : {},
    // A construction company's staff, crew by crew, and the posts it may not close before the month is paid (DepotStaffingPolicy.js); null for any other building.
    crews,
    crewFloor,
    // What the residents who have no job do of their free time, by activity (FreeActivityCatalog.js); null until the first distribution, and for a building that is no house.
    freeTime,
    // The explorer of the house who is on a journey (ExpeditionPolicy.js); null when everyone is home.
    expedition,
    // Its household came rich and takes only the noble trades (`wouldWorkAs`).
    wealthy,
  });
}
