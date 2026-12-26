import {
  hasRoadAccess,
  isEligibleWorkplace,
  isLaborSource,
} from '../../domain/policies/BuildingRolePolicy.js';
import { citizenPopFromHouse, workerPopFromHouse } from '../../domain/policies/LaborPoolPolicy.js';
import { getDefaultEmployees } from '../../domain/policies/BuildingEmploymentDefaults.js';
import { depotPlansOf, emptyCrewsOf } from '../../domain/policies/DepotStaffingPolicy.js';
import { openPostsOf } from '../../domain/policies/StaffingPlanPolicy.js';
import { allocateWorkers } from '../../domain/policies/WorkerAllocationPolicy.js';
import { workplacesOfHouse } from '../../domain/policies/WorkforceAssignmentPolicy.js';
import {
  allWorkplaceEmploymentSkills,
  getRequiredSkillForBuilding,
  getRequiredSkillLevelForBuilding,
  isAppointedWorkplace,
} from '../../domain/policies/WorkplaceSkillRequirementPolicy.js';
import { NO_FREE_TIME } from '../../domain/policies/FreeTimePolicy.js';
import { residentialGroupForType } from '../../domain/catalogs/HouseGroupSectorEligibilityPolicy.js';
import { postsNowOf } from '../../../../shared/building-catalog/openPosts.js';
import { awayFrom, travellerOf } from '../../../../shared/population/ExpeditionPolicy.js';
import { wouldWorkAs } from '../../../../shared/population/workforceQueries.js';
import { compareIds } from '../../../../shared/ordering/compareIds.js';

/** By house id, not in the order of the hires: a wage that does not divide evenly gives its last centime to the last house, here and on the server. */
const byHouse = (sources) => Object.fromEntries(Object.entries(sources).sort(([a], [b]) => compareIds(a, b)));
const totalByHouse = (parts) => {
  const total = {};
  for (const part of parts) for (const [house, count] of Object.entries(part)) total[house] = (total[house] ?? 0) + count;
  return total;
};
const headcount = (sources) => Object.values(sources).reduce((sum, count) => sum + count, 0);

/**
 * Command: the distribution of a hamlet's workers over its workplaces, started again from nobody each time.
 *
 * A workplace hires the citizens whose house provides the skill it asks (injected Housing port), under the player's staffing plan: the priority boxes, and how
 * many posts of each type are open (StaffingPlanPolicy.js, WorkerAllocationPolicy.js). A citizen holds one job at most: every hire drains the same count of
 * the house's workers, whatever the skill.
 */
export class DistributeCityWorkers {
  /**
   * @param {import('../ports/EmploymentBuildingRepository.js').EmploymentBuildingRepository} employmentBuildingRepository
   * @param {object} deps
   * @param {(house: { type?: string, level?: number }, skillKey: string, requiredLevel: number) => boolean} [deps.citizenProvidesSkillAtLevel]
   * @param {{
   *   byHouse: () => Promise<Map<string, ReadonlyArray<{ id: string, workplaceId: string | null, health: number, mentalHealth: number }>>>,
   *   statusOf: (citizen: object, houseType: string) => 'fit' | 'sick' | 'invalid',
   *   assign: (changes: ReadonlyArray<{ citizen: object, workplaceId: string | null }>) => Promise<void>,
   * }} deps.citizens the citizens of the hamlet by house in their stable order, what ails each (an invalid one holds no post), and where to write the workplace each now works at
   */
  constructor(employmentBuildingRepository, deps = {}) {
    if (!deps.citizens) throw new Error('[employment] the worker distribution needs the citizens: it names who works where');
    this.employmentBuildingRepository = employmentBuildingRepository;
    this.citizenProvidesSkillAtLevel = deps.citizenProvidesSkillAtLevel ?? (() => false);
    this.citizens = deps.citizens;
  }

  /**
   * @param {object} params
   * @param {ReadonlyArray<import('../../domain/policies/StaffingPlanPolicy.js').StaffingRule>} params.plan the hamlet's staffing plan
   * @param {ReadonlyArray<import('../../domain/policies/FreeTimePolicy.js').FreeTimeRule>} params.freeTime what those who find no job do, by social category
   * @param {ReadonlyArray<{ skills: ReadonlyArray<string>, maxBuilders: number }>} params.sites what the construction sites that are not finished ask for
   * @param {number} params.monthIndex the month of the day, which opens the seasonal posts
   * @param {boolean} params.monthOpens the first day of a month, when the one before is paid
   * @returns {Promise<{
   *   availableWorkers: number,
   *   assignments: Array<{ buildingId: string, workers: number }>,
   *   labourMarket: Array<{ skill: string, level: number, jobs: number, filled: number, vacancies: number, idle: number }>,
   *   timings: object,
   * }>}
   */
  async execute({ plan, freeTime, sites, monthIndex, monthOpens } = {}) {
    if (!Array.isArray(freeTime)) throw new Error('[employment] the worker distribution needs the free activities of the hamlet');
    if (!Array.isArray(plan)) throw new Error('[employment] the worker distribution needs the staffing plan of the hamlet');
    if (!Array.isArray(sites) || typeof monthOpens !== 'boolean') throw new Error('[employment] the worker distribution needs the open construction sites and whether a month opens');
    if (!Number.isInteger(monthIndex)) throw new Error('[employment] the worker distribution needs the month of the day: the fields open their seasonal posts by it');
    const startedAt = performance.now();
    await this.employmentBuildingRepository.resetWorkplaceWorkers();

    const houses = await this.employmentBuildingRepository.listLaborSources();
    const inhabitants = houses.reduce((sum, house) => sum + house.pop, 0);
    const laborSources = houses.filter((building) => isLaborSource(building) && hasRoadAccess(building));
    const allWorkplaces = await this.employmentBuildingRepository.listWorkplaces();
    const provides = (house, skill, level) => this.citizenProvidesSkillAtLevel(house, skill, level) && wouldWorkAs(house, skill);
    const holdsSkill = (skill) => laborSources.some((house) => house.pop > 0 && provides(house, skill, 1));
    const depotPlans = depotPlansOf({ depots: allWorkplaces.filter((b) => b.crews && isEligibleWorkplace(b)), sites, isHeld: holdsSkill, monthOpens });
    const workplaces = allWorkplaces.filter((b) => isEligibleWorkplace(b)).map((workplace) => {
      const depot = depotPlans.get(workplace.id);
      return { ...workplace, workerNeed: depot ? depot.posts.reduce((sum, { need }) => sum + need, 0) : postsNowOf(workplace.type, { monthIndex, inhabitants }) };
    });
    // The posts of the day are the row's: what the building makes, and what the player reads, follow them.
    const postsBefore = new Map(allWorkplaces.map(({ id, workerNeed }) => [id, workerNeed]));
    for (const { id, workerNeed } of workplaces) {
      if (!depotPlans.has(id) && postsBefore.get(id) !== workerNeed) await this.employmentBuildingRepository.saveOpenPosts(id, workerNeed);
    }
    // A construction company no road reaches has nobody left.
    for (const { id, type } of allWorkplaces.filter((b) => b.crews && !depotPlans.has(b.id))) {
      await this.employmentBuildingRepository.saveCrews(id, { ...emptyCrewsOf(type), workerNeed: getDefaultEmployees(type).worker_need });
    }
    // The posts filled by appointment (the central bank) are no part of the labour market: the market staffs the others.
    const marketWorkplaces = workplaces.filter((workplace) => !isAppointedWorkplace(workplace.type));
    const appointedWorkplaces = workplaces.filter((workplace) => isAppointedWorkplace(workplace.type));

    const readDoneAt = performance.now();

    // The citizens, by house: the invalid among them hold no post, so they are no part of the pool (the social security pays them a pension).
    const citizensByHouse = await this.citizens.byHouse();
    // An explorer on his journey is paid by the city and holds no post either.
    const statusIn = (citizen, building) => (travellerOf(building) === citizen.id ? 'invalid' : this.citizens.statusOf(citizen, building.type));
    const invalidCountOf = (building) => (citizensByHouse.get(building.id) ?? []).filter((citizen) => statusIn(citizen, building) === 'invalid').length;

    // The workers each house can still give, drained by every hire. A house no road reaches can still gather and build of its free time.
    const homes = houses.filter(isLaborSource);
    const available = new Map(
      homes.map((building) => [building.id, Math.max(0, workerPopFromHouse(building) - invalidCountOf(building))]),
    );
    const totalAvailableWorkers = laborSources.reduce((sum, { id }) => sum + available.get(id), 0);

    const qualifyingSources = (skillKey, level) =>
      laborSources.filter((building) => provides(building, skillKey, level));

    // The appointed posts first: the house that grants the skill names its residents to them, whoever they are (they look for no job, so they are not in
    // the pool above), a resident taking at most one post. A house with fewer residents than posts leaves the rest empty: the building is then closed.
    const appointableById = new Map(laborSources.map((building) => [building.id, citizenPopFromHouse(building.type, building.pop)]));
    const appointedFromById = new Map();
    for (const workplace of appointedWorkplaces) {
      let missing = workplace.workerNeed;
      const named = {};
      for (const building of qualifyingSources(getRequiredSkillForBuilding(workplace.type), getRequiredSkillLevelForBuilding(workplace.type))) {
        if (missing <= 0) break;
        const take = Math.min(appointableById.get(building.id) ?? 0, missing);
        if (take <= 0) continue;
        appointableById.set(building.id, (appointableById.get(building.id) ?? 0) - take);
        named[building.id] = take;
        missing -= take;
      }
      appointedFromById.set(workplace.id, named);
    }

    const openPosts = openPostsOf(marketWorkplaces, plan);
    // The posts of one trade in one workplace; a construction company has several, filled in its order (the organisers first).
    const crews = [...marketWorkplaces].sort((a, b) => (a.id < b.id ? -1 : 1)).flatMap(({ id, type }) => {
      const level = getRequiredSkillLevelForBuilding(type);
      const depot = depotPlans.get(id);
      if (!depot) return [{ id, workplaceId: id, type, skill: getRequiredSkillForBuilding(type), level, open: openPosts.get(id) }];
      let left = openPosts.get(id);
      return depot.posts.map(({ role, skill, need }) => {
        const open = Math.min(need, left);
        left -= open;
        return { id: `${id}#${role}:${skill}`, workplaceId: id, type, role, skill, level, need, open };
      });
    });
    // Those on a journey already count among the explorers the player asked for.
    const awayOf = (group) => homes.filter((house) => residentialGroupForType(house.type) === group).reduce((sum, house) => sum + awayFrom(house), 0);
    const placesOf = ({ activity, group, limit }) => (limit === null ? Infinity : Math.max(0, limit - (activity === 'explore' ? awayOf(group) : 0)));
    const freeCrews = freeTime.map((rule) => ({ id: rule.type, workplaceId: null, type: rule.type, skill: null, activity: rule.activity, group: rule.group, open: placesOf(rule), rotates: true }));
    const connected = new Set(laborSources.map(({ id }) => id));
    const sourcesByCrew = allocateWorkers({
      crews: [...crews, ...freeCrews],
      plan: [...plan, ...freeTime],
      houses: homes,
      available,
      canStaff: (house, crew) => (crew.skill === null
        // The rich neither gather nor build.
        ? !house.wealthy && residentialGroupForType(house.type) === crew.group
        : connected.has(house.id) && provides(house, crew.skill, 1)),
    });

    // The persons: how many of each house work at each workplace is known; who they are is told here, fit first (WorkforceAssignmentPolicy.js). Only the citizens whose
    // workplace changed are written.
    const laborSourceById = new Map(homes.map((building) => [building.id, building]));
    const workplaceOfCrew = new Map(crews.map(({ id, workplaceId }) => [id, workplaceId]));
    const workplaceChanges = [];
    // Of the workers assigned, the sick ones are at home: counted exactly here, by workplace and source house, for whoever reads the staff that actually works.
    const absentByCrew = new Map();
    for (const [houseId, citizens] of citizensByHouse) {
      const building = laborSourceById.get(houseId);
      const assignment = building
        ? workplacesOfHouse(
          citizens,
          (citizen) => statusIn(citizen, building),
          [...crews, ...freeCrews].map(({ id }) => ({ workplaceId: id, workers: sourcesByCrew.get(id)[houseId] ?? 0 })).filter((share) => share.workers > 0),
        )
        : new Map(citizens.map((citizen) => [citizen.id, null]));
      for (const citizen of citizens) {
        const crewId = assignment.get(citizen.id);
        const workplaceId = workplaceOfCrew.get(crewId) ?? null;
        if (citizen.workplaceId !== workplaceId) workplaceChanges.push({ citizen, workplaceId });
        if (crewId !== null && this.citizens.statusOf(citizen, building.type) === 'sick') {
          const absent = absentByCrew.get(crewId) ?? {};
          absent[houseId] = (absent[houseId] ?? 0) + 1;
          absentByCrew.set(crewId, absent);
        }
      }
    }
    await this.citizens.assign(workplaceChanges);

    const writeStartedAt = performance.now();
    for (const home of homes) {
      const doing = { ...NO_FREE_TIME };
      // The sick stay at home.
      for (const { id, activity } of freeCrews) doing[activity] += (sourcesByCrew.get(id)[home.id] ?? 0) - (absentByCrew.get(id)?.[home.id] ?? 0);
      if (Object.keys(doing).some((activity) => doing[activity] !== home.freeTime?.[activity])) await this.employmentBuildingRepository.saveFreeTime(home.id, doing);
    }
    let savedWorkplaces = 0;
    for (const [buildingId, named] of appointedFromById) {
      if (headcount(named) === 0) continue;
      await this.employmentBuildingRepository.saveWorkers(buildingId, headcount(named));
      // Named, not hired: the trace is kept apart from the jobs the houses' workers hold
      await this.employmentBuildingRepository.saveAppointed(buildingId, named);
      savedWorkplaces += 1;
    }
    const assignments = [];
    for (const { id: buildingId } of marketWorkplaces) {
      const own = crews.filter((crew) => crew.workplaceId === buildingId);
      const depot = depotPlans.get(buildingId);
      if (depot) {
        await this.employmentBuildingRepository.saveCrews(buildingId, {
          crews: own.map(({ id, role, skill, need }) => ({ role, skill, posts: need, sources: byHouse(sourcesByCrew.get(id)), absent: byHouse(absentByCrew.get(id) ?? {}) })),
          crewFloor: depot.crewFloor,
          crewLevel: depot.level,
          workerNeed: depot.posts.reduce((sum, { need }) => sum + need, 0),
        });
      }
      const sources = totalByHouse(own.map(({ id }) => sourcesByCrew.get(id)));
      const workers = headcount(sources);
      if (workers === 0) continue;
      await this.employmentBuildingRepository.saveWorkers(buildingId, workers);
      await this.employmentBuildingRepository.saveWorkerSources(buildingId, byHouse(sources), byHouse(totalByHouse(own.map(({ id }) => absentByCrew.get(id) ?? {}))));
      assignments.push({ buildingId, workers });
      savedWorkplaces += 1;
    }
    const writeDoneAt = performance.now();

    // The labour market this pass left, one reading per (skill, level) the workplaces ask for: the open posts, the ones filled, the vacancies, and the
    // qualified citizens still without a job. The wages are settled on it (accounting's AdjustWageRates), so a skill whose posts are all closed has no market.
    const labourMarket = [];
    // Whoever gathers or builds of his free time is out of work all the same.
    for (const { id } of freeCrews) for (const [house, count] of Object.entries(sourcesByCrew.get(id))) available.set(house, available.get(house) + count);
    for (const skillKey of allWorkplaceEmploymentSkills()) {
      const ofSkill = crews.filter((crew) => crew.skill === skillKey);
      for (const level of new Set(ofSkill.map((crew) => crew.level))) {
        const atLevel = ofSkill.filter((crew) => crew.level === level);
        const jobs = atLevel.reduce((sum, crew) => sum + crew.open, 0);
        if (jobs === 0) continue;
        const filled = atLevel.reduce((sum, crew) => sum + headcount(sourcesByCrew.get(crew.id)), 0);
        const idle = qualifyingSources(skillKey, level).reduce((sum, house) => sum + available.get(house.id), 0);
        labourMarket.push({ skill: skillKey, level, jobs, filled, vacancies: jobs - filled, idle });
      }
    }

    const finishedAt = performance.now();

    // Measurement only (milliseconds): what the pass spent reading the repository, computing, and writing it back, and on how much.
    // `computeMs` is the allocation up to the writes plus the labour-market reading after them.
    const timings = {
      readMs: readDoneAt - startedAt,
      computeMs: writeStartedAt - readDoneAt + (finishedAt - writeDoneAt),
      writeMs: writeDoneAt - writeStartedAt,
      laborSources: laborSources.length,
      workplaces: workplaces.length,
      savedWorkplaces,
    };

    return { availableWorkers: totalAvailableWorkers, assignments, labourMarket, timings };
  }
}
