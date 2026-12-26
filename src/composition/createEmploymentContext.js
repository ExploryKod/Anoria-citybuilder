import { DexieEmploymentBuildingRepository } from '../contexts/employment/infrastructure/dexie/DexieEmploymentBuildingRepository.js';
import { getOrCreateCitizenRegistry } from './citizenRegistry.js';
import { tickPerfEnabled } from '../core/diagnostics/tickPerf.js';
import { requireActiveHamletId } from '../core/persistence/hamlet/hamletSession.js';
import { isInvalid } from '../contexts/housing/domain/policies/InvalidityPolicy.js';
import { HEALTH_SICK_BELOW } from '../shared/population/HealthFactorCatalog.js';
import { houseInvalidityRule } from '../shared/population/workforceQueries.js';
import { DistributeCityWorkers } from '../contexts/employment/application/commands/DistributeCityWorkers.js';
import { GetCityEmploymentSummary } from '../contexts/employment/application/queries/GetCityEmploymentSummary.js';
import { DexieHamletStaffingRepository } from '../contexts/employment/infrastructure/dexie/DexieHamletStaffingRepository.js';
import { PRIORITY_BOXES, staffedTypes, staffingPlanOf, staffingRuleOf, withStaffingRule } from '../contexts/employment/domain/policies/StaffingPlanPolicy.js';
import { FOUNDERS_GROUP, founderPlanOf, foundersAway, foundersByPost, foundersToShare } from '../contexts/employment/domain/policies/FounderPostPolicy.js';
import { amateurBuilders, freeTimePlanOf } from '../contexts/employment/domain/policies/FreeTimePolicy.js';
import { foundersHouseOf } from '../shared/population/workforceQueries.js';
import { depotsAtWork } from '../contexts/employment/domain/policies/SiteWorkforcePolicy.js';
import { resolveGetTimeInfo } from './gameTimeBridge.js';
import { SITE_WAITS } from '../shared/construction-catalog/ConstructionSiteCatalog.js';
import { DexieConstructionSiteRepository } from '../contexts/construction/infrastructure/dexie/DexieConstructionSiteRepository.js';
import { isSiteFinished, needsOfSite } from '../contexts/construction/domain/policies/SiteWorkPolicy.js';
import { getSessionGameTime } from './sessionRuntime.js';
import { getDaysPerMonth } from '../config/events.js';
import { awayFrom } from '../shared/population/ExpeditionPolicy.js';
import { BUILDER_POST, EXPLORER_POST, FORAGER_POST, FOUNDER_POST_SEATS } from '../shared/population/FounderPostCatalog.js';
import { getEmploymentSectorName } from '../contexts/employment/domain/catalogs/EmploymentSectorCatalog.js';
import {
  allPriorityTabs,
  allSocialGroups,
  groupsProvidingSkill,
  residentialGroupForType,
  tabForSkill,
  SHARED_SKILL_TAB_ID,
} from '../contexts/employment/domain/catalogs/HouseGroupSectorEligibilityPolicy.js';
import {
  getRequiredSkillForBuilding,
  getRequiredSkillLevelForBuilding,
  isAppointedWorkplace,
} from '../contexts/employment/domain/policies/WorkplaceSkillRequirementPolicy.js';

/**
 * Composition root — Employment bounded context.
 *
 * @param {object} [deps]
 * @param {import('../contexts/employment/application/ports/EmploymentBuildingRepository.js').EmploymentBuildingRepository} [deps.employmentBuildingRepository]
 * @param {(house: { type?: string, level?: number }, skillKey: string, requiredLevel: number) => boolean} [deps.citizenProvidesSkillAtLevel]
 * @param {Pick<DexieHamletStaffingRepository, 'preload' | 'choices' | 'change' | 'save'>} [deps.staffingRepository] what the player changed in the staffing plan of each hamlet
 * @param {() => Promise<ReadonlyArray<import('../contexts/construction/domain/policies/SiteWorkPolicy.js').ConstructionSite>>} [deps.listSites] the construction sites of the active hamlet
 * @param {object} [deps.citizens] the citizens port of the worker distribution (see DistributeCityWorkers.js); the registry's by default
 */
export function createEmploymentContext({ employmentBuildingRepository, citizenProvidesSkillAtLevel, staffingRepository: injectedStaffingRepository, citizens: injectedCitizens, listSites } = {}) {
  const sitesOfHamlet = listSites ?? (() => new DexieConstructionSiteRepository().list());
  const employmentBuildingRepositoryImpl =
    employmentBuildingRepository ?? new DexieEmploymentBuildingRepository();
  const staffing = injectedStaffingRepository ?? new DexieHamletStaffingRepository();
  const staffingPlan = () => staffingPlanOf(staffing.choices());
  const founderPlan = () => founderPlanOf(staffing.choices());
  const freeTimePlan = () => freeTimePlanOf(staffing.choices());
  /** The founders the plan shares out, and how many are at each post. */
  const foundersAtWork = (buildings) => {
    const founders = foundersToShare(buildings);
    return { founders, at: foundersByPost(founders, founderPlan(), foundersAway(buildings)) };
  };
  /**
   * The founders' tab of the board; none in a hamlet without their house. Their posts can hold more founders than there are: an empty one lacks nobody, so
   * the tab has no vacancy, and the founders left without a post are its people out of work.
   */
  const foundersTab = async () => {
    const buildings = await employmentBuildingRepositoryImpl.listAllSnapshots();
    if (!buildings.some(({ type }) => residentialGroupForType(type) === FOUNDERS_GROUP)) return null;
    const plan = founderPlan();
    const { founders, at } = foundersAtWork(buildings);
    const workers = Object.values(at).reduce((sum, count) => sum + count, 0);
    return {
      id: FOUNDERS_GROUP,
      shared: false,
      founders: true,
      blocks: plan.map((rule) => ({ ...rule, buildings: null, workerNeed: FOUNDER_POST_SEATS, open: rule.limit ?? FOUNDER_POST_SEATS, workers: at[rule.type] })),
      figures: { workers, vacancies: null, unemployed: { count: founders - workers, percentage: founders > 0 ? Math.round(((founders - workers) / founders) * 100) : 0 } },
    };
  };
  // The citizens of the hamlet, as the distribution of the workers needs them: by house, what ails each (an invalid one holds no post), and where each now works.
  const citizenRegistry = injectedCitizens ? null : getOrCreateCitizenRegistry();
  const citizens = injectedCitizens ?? {
    byHouse: () => citizenRegistry.forHamlet(requireActiveHamletId()),
    statusOf: (citizen, houseType) => {
      if (isInvalid(citizen, houseInvalidityRule(houseType))) return 'invalid';
      return citizen.health < HEALTH_SICK_BELOW || citizen.mentalHealth < HEALTH_SICK_BELOW ? 'sick' : 'fit';
    },
    assign: (changes) => citizenRegistry.assignWorkplaces(requireActiveHamletId(), changes),
  };
  const distributeCityWorkersCommand = new DistributeCityWorkers(
    employmentBuildingRepositoryImpl,
    { citizenProvidesSkillAtLevel, citizens },
  );
  // A site kept from the companies opens no post at theirs
  const openSites = async () => (await sitesOfHamlet())
    .filter((site) => site.withCompany && !isSiteFinished(site) && site.waiting !== SITE_WAITS.goods)
    .map(needsOfSite);
  const getCityEmploymentSummaryQuery = new GetCityEmploymentSummary(
    employmentBuildingRepositoryImpl,
    staffingPlan,
  );
  /** The reading of the last worker distribution, kept for the wage settlement and the wages panel (a reading, not a store: the next pass replaces it). */
  let lastLabourMarket = null;

  return {
    employmentBuildingRepository: employmentBuildingRepositoryImpl,
    distributeCityWorkersCommand,
    getCityEmploymentSummaryQuery,

    /**
     * The staffing board of the active hamlet: one tab per social group whose houses staff something (two groups never compete for a worker), plus the
     * shared one when a skill is granted by several, each with its types of workplace that stand in the hamlet: their rule, their posts, who works there.
     * `figures` are the tab's own share of the hamlet's: its workers, its empty posts, and its people out of work (null for the shared tab: no one group's).
     * The founders have a tab of their own (`founders`), last, with their posts instead of buildings.
     * The free activities of the group come after its workplaces (`activity`): their posts are as many as its people who look for a job.
     * No labels here: they are presentation's job.
     * @returns {Promise<{ boxes: number, tabs: Array<{ id: string, shared: boolean, founders: boolean, figures: { workers: number, vacancies: number | null, unemployed: { count: number, percentage: number } | null }, blocks: Array<{ type: string, priority: number, limit: number | null, buildings: number | null, workerNeed: number, open: number, workers: number }> }> }>}
     */
    async getStaffingBoard() {
      const { byType, byGroup } = await getCityEmploymentSummaryQuery.execute();
      const plan = staffingPlan();
      const houses = (await employmentBuildingRepositoryImpl.listAllSnapshots()).filter(({ freeTime }) => freeTime);
      const freeBlocks = (group, seeking) => freeTimePlan().filter((rule) => rule.group === group).map((rule) => ({
        ...rule,
        buildings: null,
        workerNeed: seeking,
        open: Math.min(rule.limit ?? seeking, seeking),
        workers: houses.filter(({ type }) => residentialGroupForType(type) === group).reduce((sum, house) => sum + house.freeTime[rule.activity] + (rule.activity === 'explore' ? awayFrom(house) : 0), 0),
      }));
      const tabs = allPriorityTabs()
        .filter((tabId) => plan.some((rule) => tabForSkill(getRequiredSkillForBuilding(rule.type)) === tabId))
        .map((tabId) => {
          const shared = tabId === SHARED_SKILL_TAB_ID;
          const blocks = plan
            .filter((rule) => byType[rule.type] && tabForSkill(getRequiredSkillForBuilding(rule.type)) === tabId)
            .map((rule) => ({ ...rule, ...byType[rule.type] }));
          const { unemployed, seeking } = shared ? {} : byGroup[tabId];
          return {
            id: tabId,
            shared,
            founders: false,
            blocks: seeking > 0 ? [...blocks, ...freeBlocks(tabId, seeking)] : blocks,
            figures: {
              workers: blocks.reduce((sum, block) => sum + block.workers, 0),
              // A post just closed may still have its worker until the plan is applied.
              vacancies: blocks.reduce((sum, block) => sum + Math.max(0, block.open - block.workers), 0),
              unemployed: shared ? null : { count: unemployed, percentage: seeking > 0 ? Math.round((unemployed / seeking) * 100) : 0 },
            },
          };
        });
      const founders = await foundersTab();
      return { boxes: PRIORITY_BOXES, tabs: founders ? [...tabs, founders] : tabs };
    },

    /**
     * The staffing plan of a hamlet, read into memory: the player sets it hamlet by hamlet, so this runs when a hamlet becomes the active one
     * (boot, travel) before anything asks for it.
     * @param {string} hamletId
     */
    async loadStaffingPlan(hamletId) {
      await staffing.preload(hamletId);
    },

    /** The active hamlet's plan: one rule per type of workplace the market staffs (what the distribution, and the Rust server, hire by). */
    getStaffingPlan: staffingPlan,

    /** The active hamlet's plan for its founders: one rule per post of theirs (what the Rust server shares them out by). */
    getFounderPlan: founderPlan,

    /** The active hamlet's free activities: one rule per activity and social category (what the distribution, and the Rust server, go by). */
    getFreeTimePlan: freeTimePlan,

    /** Whether a citizen can do a day's work: neither sick nor invalid. @param {object} citizen @param {string} houseType */
    isFit: (citizen, houseType) => citizens.statusOf(citizen, houseType) === 'fit',

    /** @returns {Promise<Record<string, number>>} how many founders of the active hamlet are at each of their posts */
    async getFoundersByPost() {
      return foundersAtWork(await employmentBuildingRepositoryImpl.listAllSnapshots()).at;
    },

    /**
     * Who works on the construction sites today: those who build for nothing (the founders at their builders' post, the citizens of their free time) and the companies that have an
     * organiser at work.
     * @param {{ rows: ReadonlyArray<object> }} params the hamlet's buildings
     */
    async listSiteWorkforce({ rows }) {
      const { at } = foundersAtWork(await employmentBuildingRepositoryImpl.listAllSnapshots());
      return { amateurs: amateurBuilders({ founders: at[BUILDER_POST], foundersTable: foundersHouseOf(rows)?.mealTable ?? null, rows }), depots: depotsAtWork(rows) };
    },

    /** The people of each house who build for nothing, the founders first. @param {ReadonlyArray<object>} rows the hamlet's buildings */
    async amateursByHouse(rows) {
      const camp = foundersHouseOf(rows);
      const founders = camp ? [{ houseId: camp.instanceId, count: (await this.getFoundersByPost())[BUILDER_POST] }] : [];
      return [...founders, ...rows.filter(({ freeTime }) => freeTime?.build > 0).map(({ instanceId, freeTime }) => ({ houseId: instanceId, count: freeTime.build }))];
    },

    /**
     * The people of each house who gather wild food: the founders at that post, the citizens who do it of their free time.
     * @param {ReadonlyArray<object>} rows the hamlet's buildings
     * @returns {Promise<Map<string, number>>} by house
     */
    async foragersByHouse(rows) {
      const foragers = new Map(rows.filter(({ freeTime }) => freeTime?.forage > 0).map(({ instanceId, freeTime }) => [instanceId, freeTime.forage]));
      const camp = foundersHouseOf(rows);
      if (camp) foragers.set(camp.instanceId, (await this.getFoundersByPost())[FORAGER_POST]);
      return foragers;
    },

    /**
     * The people of each house who are ready to leave for an explorer's journey, those already away left out: the founders at that post, the citizens without a job who were asked to.
     * @param {ReadonlyArray<object>} rows the hamlet's buildings
     * @returns {Promise<Map<string, number>>} by house
     */
    async explorersByHouse(rows) {
      const ready = new Map(rows.filter(({ freeTime }) => freeTime?.explore > 0).map(({ instanceId, freeTime }) => [instanceId, freeTime.explore]));
      const camp = foundersHouseOf(rows);
      if (camp) ready.set(camp.instanceId, (await this.getFoundersByPost())[EXPLORER_POST] - awayFrom(camp));
      return ready;
    },

    /** Every construction company by each tile of its footprint (keyed "x,y"), with the level that says how it looks. */
    async getSiteCompanyTileIndex() {
      return employmentBuildingRepositoryImpl.indexSiteCompaniesByTile();
    },

    /** What the player changed in the active hamlet's plan, as it is kept (the city's export). */
    getStaffingChoices: () => ({ ...staffing.choices() }),

    /**
     * The tab of the board that speaks of a building: the residents' of a house, the staff's of a workplace. Null for a building nobody works at.
     * @param {string} buildingType
     * @returns {string | null}
     */
    getStaffingTab(buildingType) {
      const group = residentialGroupForType(buildingType);
      if (group) return group;
      // The central bank's posts are named among the founders.
      if (isAppointedWorkplace(buildingType)) return FOUNDERS_GROUP;
      const skill = getRequiredSkillForBuilding(buildingType);
      return skill === null ? null : tabForSkill(skill);
    },

    /**
     * The rule a type of workplace is staffed under; null for one the market does not staff (the central bank's posts are named).
     * @param {string} buildingType
     */
    getStaffingRule(buildingType) {
      return staffedTypes().includes(buildingType) ? staffingRuleOf(staffingPlan(), buildingType) : null;
    },

    /**
     * Changes the box or the open posts of a type of workplace, or of a founders' post, in memory: `applyStaffingPlan` keeps it and hires by it. Several quick changes are applied once.
     * @param {string} buildingType
     * @param {{ priority?: number, limit?: number | null }} change
     */
    changeStaffingRule(buildingType, change) {
      staffing.change(withStaffingRule(staffing.choices(), buildingType, change));
    },

    /** Keeps the plan on the hamlet's row and shares the workers out again under it. */
    async applyStaffingPlan() {
      await staffing.save();
      await this.distributeCityWorkers();
    },

    getSectorName(sector) {
      return getEmploymentSectorName(sector);
    },

    /**
     * The social groups that can staff a workplace, and from which house tier, read from the catalog: the
     * building's required skill (and level) against what each group's tiers grant. `groups` is empty for a
     * building that needs no skill; `openToAll` says every social group can staff it. Labels are presentation's job.
     * @param {string} buildingType
     * @returns {{ groups: Array<{ group: string, tier: number }>, openToAll: boolean }}
     */
    getStaffingGroups(buildingType) {
      const skillId = getRequiredSkillForBuilding(buildingType);
      const groups = skillId ? [...groupsProvidingSkill(skillId, getRequiredSkillLevelForBuilding(buildingType))] : [];
      return { groups, openToAll: groups.length > 0 && groups.length === allSocialGroups().length };
    },

    /**
     * Who would work where in another month, under today's staffing plan: the same distribution, which writes nothing.
     * @param {{ monthIndex: number }} params
     * @returns {Promise<{ assignments: Array<{ buildingId: string, workers: number }> }>}
     */
    async forecastWorkers({ monthIndex }) {
      const nothing = async () => {};
      const readOnly = {
        listLaborSources: () => employmentBuildingRepositoryImpl.listLaborSources(),
        listWorkplaces: () => employmentBuildingRepositoryImpl.listWorkplaces(),
        resetWorkplaceWorkers: nothing, saveOpenPosts: nothing, saveCrews: nothing, saveWorkers: nothing, saveAppointed: nothing, saveWorkerSources: nothing, saveFreeTime: nothing,
      };
      const forecast = new DistributeCityWorkers(readOnly, { citizenProvidesSkillAtLevel, citizens: { ...citizens, assign: nothing } });
      const { assignments } = await forecast.execute({ plan: staffingPlan(), freeTime: freeTimePlan(), sites: await openSites(), monthIndex, monthOpens: false });
      return { assignments };
    },

    /** Shares the workers of the active hamlet out over its workplaces, under its staffing plan. */
    async distributeCityWorkers() {
      const result = await distributeCityWorkersCommand.execute({
        plan: staffingPlan(),
        freeTime: freeTimePlan(),
        sites: await openSites(),
        monthIndex: resolveGetTimeInfo()(getSessionGameTime()).monthIndex,
        monthOpens: getSessionGameTime() % getDaysPerMonth() === 0,
      });
      lastLabourMarket = { rows: result.labourMarket };
      if (tickPerfEnabled()) {
        const { readMs, computeMs, writeMs, laborSources, workplaces, savedWorkplaces } = result.timings;
        console.info(
          `[tick-perf] employment.distribute read=${readMs.toFixed(1)}ms compute=${computeMs.toFixed(1)}ms write=${writeMs.toFixed(1)}ms`
            + ` houses=${laborSources} workplaces=${workplaces} saved=${savedWorkplaces}`,
        );
      }
      return result;
    },

    /**
     * The labour market the last worker distribution left: for each (skill, level) the workplaces ask for, the jobs, the ones filled, the
     * vacancies and the qualified citizens still idle. Null until a distribution has run (nothing is guessed before).
     * @returns {{ rows: Array<{ skill: string, level: number, jobs: number, filled: number, vacancies: number, idle: number }> } | null}
     */
    getLabourMarket() {
      return lastLabourMarket;
    },

    /** @returns {Promise<import('../contexts/employment/domain/computeCityEmploymentSummary.js').ReturnType<typeof import('../contexts/employment/domain/computeCityEmploymentSummary.js').computeCityEmploymentSummary>>} */
    async getCityEmploymentSummary() {
      return getCityEmploymentSummaryQuery.execute();
    },
  };
}

/** @type {ReturnType<typeof createEmploymentContext> | null} */
let sharedEmployment = null;

/**
 * @param {object} [deps]
 * @param {(house: { type?: string, level?: number }, skillKey: string, requiredLevel: number) => boolean} [deps.citizenProvidesSkillAtLevel]
 */
export function getOrCreateEmploymentContext(deps = {}) {
  if (!sharedEmployment) {
    sharedEmployment = createEmploymentContext(deps);
  }
  return sharedEmployment;
}

/** @internal Tests only */
export function resetEmploymentContextForTests() {
  sharedEmployment = null;
}
