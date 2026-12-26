/**
 * HUD population read models — country-wide vs scoped hamlet.
 * Composition-only: reads Dexie directly, reuses domain policies.
 */

import db from '../core/persistence/dexie/db.js';
import { createEmptyStocks } from '../shared/building-catalog/resourceRoleQueries.js';
import { hamletIdOf, getActiveHamletId } from '../core/persistence/hamlet/hamletSession.js';
import { employmentShortfallCauses, sumShortfallCauses } from '../contexts/employment/domain/policies/EmploymentShortfallPolicy.js';
import { computeCityFamishedPopulation, computeCityHungerRisk } from '../contexts/housing/domain/policies/FamishedPopulationPolicy.js';
import { computeCityEmploymentSummary, openPostsInHamlet } from '../contexts/employment/domain/computeCityEmploymentSummary.js';
import { staffingPlanOf } from '../contexts/employment/domain/policies/StaffingPlanPolicy.js';
import { createHousingBuildingSnapshot } from '../contexts/housing/domain/HousingBuildingSnapshot.js';
import { createEmploymentBuildingSnapshot } from '../contexts/employment/domain/EmploymentBuildingSnapshot.js';
import { isResidentialHouseType, maxPopulationForLevel, residentialGroupOfType } from '../contexts/housing/domain/policies/HouseCapacityPolicy.js';
import { relevantServiceCoverageRequirements } from '../contexts/housing/domain/policies/HouseLevelPolicy.js';
import { departureCauses } from '../shared/population/DepartureCauseCatalog.js';
import { isServedNow } from '../shared/population/DevelopmentIndexPolicy.js';
import { mealsOfHouses } from '../shared/population/HouseMealPolicy.js';
import { ARRIVAL_MIN_ROOM } from '../shared/population/HouseMovesCatalog.js';
import { mourningDaysLeft } from '../shared/population/MourningPolicy.js';
import { SOCIAL_CATEGORY } from '../shared/population/socialCategoryCatalog.js';
import { houseIsOutsideHealth } from '../shared/population/workforceQueries.js';
import { getServiceCategories } from '../shared/resource-catalog/ResourceCategoryCatalog.js';
import { normalizeResidentialType } from '../contexts/housing/domain/HouseTypeCatalog.js';
import { instanceIdFromHouseRow } from '../shared/building-identity/index.js';
import { residentsCountOf } from '../shared/population/residentsCount.js';
import { crewFactsOf, crewsOfRow } from '../shared/building-catalog/siteCrewQueries.js';
import { staffFigureOf } from '../shared/building-catalog/staffingFigures.js';
import { levelOfRow } from '../shared/building-identity/houseLevel.js';
import {
  allSocialGroups,
  groupsForSkill,
  residentialGroupForType,
} from '../contexts/employment/domain/catalogs/HouseGroupSectorEligibilityPolicy.js';

/**
 * What a labour cell of the HUD says: the unemployment (a percentage) and the vacant posts (a count), both when both exist. They are not
 * exclusive: citizens out of work and posts left empty at the same time is a mismatch of skills, which the player must see, so showing only the
 * vacancies hid the unemployed.
 *
 * @param {{ lack?: number, unemployed?: number, unemploymentPercentage?: number }} [stats]
 * @returns {{ mode: 'lack' | 'unemployment' | 'both', display: string, count: number, unemployed: number, lack: number, percentage: number }}
 *   `percentage` is the unemployment share on its own (the HUD stacks it over the vacant posts instead of reading it out of `display`).
 */
export function laborSlotFromStats(stats) {
  // A figure that is missing is not 0 (no unemployed, no empty post): the labour cells stay "…" until the figures are known.
  for (const key of ['lack', 'unemployed', 'unemploymentPercentage']) {
    if (typeof stats?.[key] !== 'number' || Number.isNaN(stats[key])) {
      throw new Error(`laborSlotFromStats: ${key} must be a number, got ${stats?.[key]}`);
    }
  }
  const lack = Math.max(0, Math.floor(stats.lack));
  const unemployed = Math.max(0, Math.floor(stats.unemployed));
  const pct = Math.max(0, Math.floor(stats.unemploymentPercentage));
  if (lack > 0 && unemployed > 0) {
    return { mode: 'both', display: `${pct}% · ${lack}`, count: lack, unemployed, lack, percentage: pct };
  }
  if (lack > 0) {
    return { mode: 'lack', display: String(lack), count: lack, unemployed, lack, percentage: pct };
  }
  return { mode: 'unemployment', display: `${pct}%`, count: unemployed, unemployed, lack, percentage: pct };
}

/**
 * @param {ReadonlyArray<{ type?: string, pop?: number }>} houses
 * @returns {Record<string, number>}
 */
export function popByGroupFromHouses(houses) {
  /** @type {Record<string, number>} */
  const mapped = {};
  for (const group of allSocialGroups()) {
    mapped[group] = 0;
  }
  for (const house of houses) {
    const group = residentialGroupForType(house.type || '');
    if (!group || mapped[group] == null) continue;
    mapped[group] += residentsCountOf(house);
  }
  return mapped;
}

/**
 * The vacant posts of one skill that fall to one class. A skill that several classes grant is shared out equally between them (the posts do not
 * belong to anyone in particular): `need / providers` each, and when it does not divide, the extra posts go one each to the first classes in the
 * catalog's order, so the shares always add up to `need`.
 *
 * Known limit: a share is a convention, not a forecast. The classes that grant the skill can fill the posts in any proportion, so one class may show
 * fewer vacant posts than it could in fact take (and its out-of-work, matched against that smaller share, look more "without a post" than they are),
 * while another shows more. Only the sum over the classes is exact. No skill is shared today; if one is, and this misleads the player, the posts would
 * have to be attributed by who actually fills them (the last distribution of workers), not split by a rule. Better still, do not share a skill at all:
 * see "A skill belongs to one social category" in CLAUDE.md and `employment/docs/rules.md` §5.6.
 * @param {number} need the vacant posts asking that skill
 * @param {ReadonlyArray<string>} providers the classes whose houses grant the skill, in the catalog's order
 * @param {string} group
 * @returns {number} 0 for a class that does not grant the skill
 */
export function vacanciesShareOf(need, providers, group) {
  const at = providers.indexOf(group);
  if (at === -1) return 0;
  return Math.floor(need / providers.length) + (at < need % providers.length ? 1 : 0);
}

/**
 * The rate of a class is read like the city's own: its out-of-work residents over those of its residents who look for a job, the ones whose house no
 * road reaches included (told apart as a cause, `unemployedNoRoad`).
 * @param {Record<string, { workerPool?: number, assigned?: number, seeking?: number, unemployed?: number, unemployedNoRoad?: number }> | undefined} byGroup
 * The vacant posts of a class are the ones asking a skill its social category grants (`groupsForSkill`), never a sector: what a post asks for is a skill,
 * and only the skill says who can fill it. A skill several classes grant is shared out equally between them (`vacanciesShareOf`).
 * @param {Record<string, { need?: number }> | undefined} [bySkill] the vacant posts by required skill (`computeCityEmploymentSummary`)
 * @returns {Record<string, { workerPool: number, assigned: number, unemployed: number, unemploymentPercentage: number, lack: number, causes: Readonly<import('../contexts/employment/domain/policies/EmploymentShortfallPolicy.js').ShortfallCauses> }>}
 */
export function mapEmploymentGroupsForHud(byGroup, bySkill) {
  /** @type {Record<string, { workerPool: number, assigned: number, unemployed: number, unemploymentPercentage: number, lack: number, causes: Readonly<import('../contexts/employment/domain/policies/EmploymentShortfallPolicy.js').ShortfallCauses> }>} */
  const mapped = {};

  for (const group of allSocialGroups()) {
    const stats = byGroup?.[group] ?? { workerPool: 0, assigned: 0, seeking: 0, unemployed: 0, unemployedNoRoad: 0 };
    const workerPool = Math.max(0, Math.floor(stats.workerPool) || 0);
    const assigned = Math.max(0, Math.floor(stats.assigned) || 0);
    const seeking = Math.max(0, Math.floor(stats.seeking) || 0);
    const unemployed = Math.max(0, Math.floor(stats.unemployed) || 0);
    const unemployedNoRoad = Math.max(0, Math.floor(stats.unemployedNoRoad) || 0);
    let lack = 0;
    for (const [skill, vacancies] of Object.entries(bySkill ?? {})) {
      lack += vacanciesShareOf(Math.max(0, Math.floor(vacancies?.need) || 0), groupsForSkill(skill), group);
    }

    mapped[group] = {
      workerPool,
      assigned,
      unemployed,
      unemploymentPercentage: seeking > 0 ? Math.round((unemployed / seeking) * 100) : 0,
      lack,
      causes: employmentShortfallCauses({ unemployed, unemployedNoRoad, lack }),
    };
  }

  return mapped;
}

/**
 * Why each class is out of work and why the posts it could fill stay empty, in one hamlet.
 * @param {ReturnType<typeof computeCityEmploymentSummary>} summary
 * @returns {Record<string, Readonly<import('../contexts/employment/domain/policies/EmploymentShortfallPolicy.js').ShortfallCauses>>}
 */
function groupCausesOf(summary) {
  return Object.fromEntries(
    Object.entries(mapEmploymentGroupsForHud(summary.byGroup, summary.bySkill)).map(([group, stats]) => [group, stats.causes])
  );
}

/**
 * @param {object} row
 * @returns {import('../contexts/housing/domain/HousingBuildingSnapshot.js').HousingBuildingSnapshot}
 */
function toHousingSnapshot(row) {
  return createHousingBuildingSnapshot({
    id: instanceIdFromHouseRow(row),
    type: row.type || '',
    x: row.x ?? null,
    y: row.y ?? null,
    roadCount: row.roads ?? 0,
    pop: residentsCountOf(row),
    level: levelOfRow(row),
    lastConsumption: row.lastConsumption ?? null,
    supplyShortfall: row.supplyShortfall ?? null,
    stocks: row.stocks || createEmptyStocks(),
    price: row.price ?? 0,
  });
}

/**
 * @param {object} row
 * @returns {import('../contexts/employment/domain/EmploymentBuildingSnapshot.js').EmploymentBuildingSnapshot}
 */
function toEmploymentSnapshot(row) {
  const employees = row.employees || {};
  return createEmploymentBuildingSnapshot({
    id: instanceIdFromHouseRow(row),
    type: row.type || '',
    x: row.x ?? null,
    y: row.y ?? null,
    roadCount: row.roads ?? 0,
    pop: residentsCountOf(row),
    level: levelOfRow(row),
    worker: staffFigureOf(row, 'worker'),
    workerNeed: staffFigureOf(row, 'worker_need'),
    sector: employees.sector ?? 0,
    workerSources: employees.workerSources ?? {},
    ...(crewFactsOf(row.type) ? { crews: crewsOfRow(row) } : {}),
  });
}

/**
 * @param {object} row
 * @param {'country' | 'active' | string} scope
 */
function rowMatchesScope(row, scope) {
  if (scope === 'country') return true;
  const hamletId = scope === 'active' ? getActiveHamletId() : scope;
  return hamletIdOf(row) === hamletId;
}

/**
 * @param {'country' | 'active' | string} [scope='active']
 * @returns {Promise<{
 *   totalPop: number,
 *   popByGroup: Record<string, number>,
 *   fedPopulation: number,
 *   famishedPopulation: number,
 *   disettePopulation: number,
 *   penuriePopulation: number,
 *   hungerRisk: { disette: number, penurie: number },
 *   meals: import('../shared/population/HouseMealPolicy.js').MealCount,
 *   employment: ReturnType<typeof computeCityEmploymentSummary>,
 * }>}
 */
export async function getHudPopulationScopeSnapshot(scope = 'active') {
  const rows = (await db.houses.toArray()).filter((row) => rowMatchesScope(row, scope));

  const residential = rows
    .filter((row) => isResidentialHouseType(normalizeResidentialType(row.type || '')))
    .map((row) => ({ ...toHousingSnapshot(row), mealTable: row.mealTable ?? null }));

  const totalPop = residential.reduce((sum, house) => sum + house.pop, 0);
  const { fedPopulation, famishedPopulation, disettePopulation, penuriePopulation } = computeCityFamishedPopulation(residential);
  const hungerRisk = computeCityHungerRisk(residential);

  // The posts the player opened are a hamlet's own (its staffing plan), as are its workers: both are worked out hamlet by hamlet.
  const buildingsByHamlet = new Map();
  for (const row of rows) {
    const hamletId = hamletIdOf(row);
    if (!buildingsByHamlet.has(hamletId)) buildingsByHamlet.set(hamletId, []);
    buildingsByHamlet.get(hamletId).push(toEmploymentSnapshot(row));
  }
  const openPosts = new Map();
  for (const [hamletId, buildings] of buildingsByHamlet) {
    const hamlet = await db.hamlets.get(hamletId);
    if (!hamlet) throw new Error(`[hud] hamlet ${hamletId} has buildings but no row: its staffing plan cannot be read`);
    // No field: the player changed nothing in this hamlet's plan.
    for (const [id, posts] of openPostsInHamlet(buildings, staffingPlanOf(hamlet.employmentStaffing ?? {}))) openPosts.set(id, posts);
  }
  const employment = computeCityEmploymentSummary([...buildingsByHamlet.values()].flat(), openPosts);

  // Why people are out of work and posts empty is worked out hamlet by hamlet (workers do not commute): the country is the sum of its hamlets.
  let employmentCauses = employment.causes;
  let employmentGroupCauses = groupCausesOf(employment);
  if (scope === 'country') {
    const summaries = [...buildingsByHamlet.values()].map((buildings) => computeCityEmploymentSummary(buildings, openPosts));
    employmentCauses = sumShortfallCauses(summaries.map((summary) => summary.causes));
    employmentGroupCauses = Object.fromEntries(
      allSocialGroups().map((group) => [group, sumShortfallCauses(summaries.map((summary) => groupCausesOf(summary)[group]))])
    );
  }

  return {
    totalPop,
    popByGroup: popByGroupFromHouses(residential),
    fedPopulation,
    famishedPopulation,
    disettePopulation,
    penuriePopulation,
    hungerRisk,
    meals: mealsOfHouses(residential),
    employment,
    employmentCauses,
    employmentGroupCauses,
  };
}

/**
 * What the development index reads of the houses of the active hamlet: how many inhabitants, how many go hungry, the unemployment, and for each house its inhabitants and
 * the months its services last served it (`servedFlags`). The rules that turn it into an index are the shared DevelopmentIndexPolicy's.
 * @returns {Promise<{ population: number, famished: number, unemploymentPercentage: number, houses: Array<{ pop: number, servedFlags: Record<string, number> }> }>}
 */
export async function getDevelopmentReading() {
  const snapshot = await getHudPopulationScopeSnapshot('active');
  const rows = (await db.houses.toArray()).filter((row) => rowMatchesScope(row, 'active') && isResidentialHouseType(normalizeResidentialType(row.type || '')));
  return {
    population: snapshot.totalPop,
    famished: snapshot.famishedPopulation,
    unemploymentPercentage: snapshot.employment.unemploymentPercentage,
    houses: rows.map((row) => ({ pop: residentsCountOf(row), servedFlags: row.servedFlags ?? {} })),
  };
}

/**
 * The houses of the active hamlet as the chief advisor reads them (the founders' house apart: nobody moves into it or out of it, and no service is asked there).
 * - `free`: the places nobody lives in; `calling`: the houses with room for a group;
 * - `leaving`: per cause, the houses people are leaving or about to leave (`house.departures`), and what is left before the next departure;
 * - `banned`: the houses nobody moves into for now, because people left them; `mourning`: because somebody died there;
 * - `services`: per service, the inhabitants whose house asks for it to climb a level or to keep its own (`asked`), those it does not reach (`lacking`), and those of them whose
 *   house already stands on it and will lose its level (`losing`).
 * @param {{ periodKey: number, turn: number }} params the number of the month now (`monthNumberOf`), and the day
 * @returns {Promise<{ count: number, inhabitants: number, free: number, calling: number, banned: number, mourning: number, leaving: Array<{ causeId: string, houses: number, left: number }>,
 *   services: Record<string, { asked: number, lacking: number, losing: number }> }>}
 */
export async function getHousesReading({ periodKey, turn }) {
  const rows = (await db.houses.toArray()).filter((row) => rowMatchesScope(row, 'active')
    && isResidentialHouseType(normalizeResidentialType(row.type || '')) && !houseIsOutsideHealth(row.type));
  const services = Object.fromEntries(getServiceCategories().map((category) => [category, { asked: 0, lacking: 0, losing: 0 }]));
  const reading = { count: rows.length, inhabitants: 0, free: 0, calling: 0, banned: 0, mourning: 0, leaving: [], services };
  const coverageOf = (requirements) => requirements.filter(({ kind }) => kind === 'serviceCoverage').map(({ category }) => category);

  for (const row of rows) {
    const residentialGroup = residentialGroupOfType(row.type);
    const level = levelOfRow(row);
    const pop = residentsCountOf(row);
    const room = Math.max(0, maxPopulationForLevel(level, residentialGroup) - pop);
    reading.inhabitants += pop;
    reading.free += room;
    const banned = Object.keys(row.repopulationBans ?? {}).length > 0;
    const mourning = mourningDaysLeft({ type: row.type, pop, lastDeaths: row.lastDeaths }, turn) > 0;
    if (mourning) reading.mourning += 1;
    if (banned) reading.banned += 1;
    else if (!mourning && room >= ARRIVAL_MIN_ROOM && Object.keys(row.departures ?? {}).length === 0) reading.calling += 1;

    const holding = coverageOf(SOCIAL_CATEGORY[residentialGroup].tiers[level].requirements);
    const wanted = coverageOf(relevantServiceCoverageRequirements({ level, residentialGroup }));
    for (const category of new Set([...holding, ...wanted])) {
      const served = isServedNow(row.servedFlags?.[category], periodKey);
      services[category].asked += pop;
      if (served) continue;
      services[category].lacking += pop;
      if (holding.includes(category)) services[category].losing += pop;
    }
  }
  for (const [causeId, cause] of departureCauses()) {
    const crises = rows.map(({ departures }) => departures?.[causeId]).filter(Boolean);
    if (crises.length === 0) continue;
    reading.leaving.push({ causeId, houses: crises.length, left: Math.max(0, cause.threshold - Math.max(...crises.map(({ count }) => count))) });
  }
  return reading;
}
