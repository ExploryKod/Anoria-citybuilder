import {
  hasRoadAccess,
  isEligibleWorkplace,
  isLaborSource,
} from '../../domain/policies/BuildingRolePolicy.js';
import { citizenPopFromHouse, workerPopFromHouse } from '../../domain/policies/LaborPoolPolicy.js';
import { openPostsOf } from '../../domain/policies/StaffingPlanPolicy.js';
import { allocateWorkers } from '../../domain/policies/WorkerAllocationPolicy.js';
import { workplacesOfHouse } from '../../domain/policies/WorkforceAssignmentPolicy.js';
import {
  allWorkplaceEmploymentSkills,
  getRequiredSkillForBuilding,
  getRequiredSkillLevelForBuilding,
  isAppointedWorkplace,
} from '../../domain/policies/WorkplaceSkillRequirementPolicy.js';
import { compareIds } from '../../../../shared/ordering/compareIds.js';

/** By house id, not in the order of the hires: a wage that does not divide evenly gives its last centime to the last house, here and on the server. */
const byHouse = (sources) => Object.fromEntries(Object.entries(sources).sort(([a], [b]) => compareIds(a, b)));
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
   * @returns {Promise<{
   *   availableWorkers: number,
   *   assignments: Array<{ buildingId: string, workers: number }>,
   *   labourMarket: Array<{ skill: string, level: number, jobs: number, filled: number, vacancies: number, idle: number }>,
   *   timings: object,
   * }>}
   */
  async execute({ plan } = {}) {
    if (!Array.isArray(plan)) throw new Error('[employment] the worker distribution needs the staffing plan of the hamlet');
    const startedAt = performance.now();
    await this.employmentBuildingRepository.resetWorkplaceWorkers();

    const laborSources = (await this.employmentBuildingRepository.listLaborSources()).filter(
      (building) => isLaborSource(building) && hasRoadAccess(building),
    );
    const workplaces = (await this.employmentBuildingRepository.listWorkplaces()).filter(
      (b) => isEligibleWorkplace(b),
    );
    // The posts filled by appointment (the central bank) are no part of the labour market: the market staffs the others.
    const marketWorkplaces = workplaces.filter((workplace) => !isAppointedWorkplace(workplace.type));
    const appointedWorkplaces = workplaces.filter((workplace) => isAppointedWorkplace(workplace.type));

    const readDoneAt = performance.now();

    // The citizens, by house: the invalid among them hold no post, so they are no part of the pool (the social security pays them a pension).
    const citizensByHouse = await this.citizens.byHouse();
    const invalidCountOf = (building) => (citizensByHouse.get(building.id) ?? []).filter((citizen) => this.citizens.statusOf(citizen, building.type) === 'invalid').length;

    // The workers each house can still give, drained by every hire.
    const available = new Map(
      laborSources.map((building) => [building.id, Math.max(0, workerPopFromHouse(building.type, building.pop, building.level) - invalidCountOf(building))]),
    );
    const totalAvailableWorkers = [...available.values()].reduce((sum, count) => sum + count, 0);

    const qualifyingSources = (skillKey, level) =>
      laborSources.filter((building) => this.citizenProvidesSkillAtLevel(building, skillKey, level));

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
    const sourcesById = allocateWorkers({
      workplaces: marketWorkplaces,
      openPosts,
      plan,
      houses: laborSources,
      available,
      canStaff: (house, type) => this.citizenProvidesSkillAtLevel(house, getRequiredSkillForBuilding(type), getRequiredSkillLevelForBuilding(type)),
    });

    // The persons: how many of each house work at each workplace is known; who they are is told here, fit first (WorkforceAssignmentPolicy.js). Only the citizens whose
    // workplace changed are written.
    const laborSourceById = new Map(laborSources.map((building) => [building.id, building]));
    const marketWorkplaceIds = marketWorkplaces.map((workplace) => workplace.id);
    const workplaceChanges = [];
    // Of the workers assigned, the sick ones are at home: counted exactly here, by workplace and source house, for whoever reads the staff that actually works.
    const absentById = new Map();
    for (const [houseId, citizens] of citizensByHouse) {
      const building = laborSourceById.get(houseId);
      // A house outside the labour market (no road, or one that looks for no job) has nobody employed.
      const assignment = building
        ? workplacesOfHouse(
          citizens,
          (citizen) => this.citizens.statusOf(citizen, building.type),
          marketWorkplaceIds.map((workplaceId) => ({ workplaceId, workers: sourcesById.get(workplaceId)[houseId] ?? 0 })).filter((share) => share.workers > 0),
        )
        : new Map(citizens.map((citizen) => [citizen.id, null]));
      for (const citizen of citizens) {
        const workplaceId = assignment.get(citizen.id);
        if (citizen.workplaceId !== workplaceId) workplaceChanges.push({ citizen, workplaceId });
        if (workplaceId !== null && this.citizens.statusOf(citizen, building.type) === 'sick') {
          const absent = absentById.get(workplaceId) ?? {};
          absent[houseId] = (absent[houseId] ?? 0) + 1;
          absentById.set(workplaceId, absent);
        }
      }
    }
    await this.citizens.assign(workplaceChanges);

    const writeStartedAt = performance.now();
    let savedWorkplaces = 0;
    for (const [buildingId, named] of appointedFromById) {
      if (headcount(named) === 0) continue;
      await this.employmentBuildingRepository.saveWorkers(buildingId, headcount(named));
      // Named, not hired: the trace is kept apart from the jobs the houses' workers hold
      await this.employmentBuildingRepository.saveAppointed(buildingId, named);
      savedWorkplaces += 1;
    }
    const assignments = [];
    for (const [buildingId, sources] of sourcesById) {
      const workers = headcount(sources);
      if (workers === 0) continue;
      await this.employmentBuildingRepository.saveWorkers(buildingId, workers);
      await this.employmentBuildingRepository.saveWorkerSources(buildingId, byHouse(sources), byHouse(absentById.get(buildingId) ?? {}));
      assignments.push({ buildingId, workers });
      savedWorkplaces += 1;
    }
    const writeDoneAt = performance.now();

    // The labour market this pass left, one reading per (skill, level) the workplaces ask for: the open posts, the ones filled, the vacancies, and the
    // qualified citizens still without a job. The wages are settled on it (accounting's AdjustWageRates), so a skill whose posts are all closed has no market.
    const labourMarket = [];
    for (const skillKey of allWorkplaceEmploymentSkills()) {
      const skillWorkplaces = marketWorkplaces.filter((workplace) => getRequiredSkillForBuilding(workplace.type) === skillKey);
      for (const level of new Set(skillWorkplaces.map((w) => getRequiredSkillLevelForBuilding(w.type)))) {
        const atLevel = skillWorkplaces.filter((w) => getRequiredSkillLevelForBuilding(w.type) === level);
        const jobs = atLevel.reduce((sum, w) => sum + openPosts.get(w.id), 0);
        if (jobs === 0) continue;
        const filled = atLevel.reduce((sum, w) => sum + headcount(sourcesById.get(w.id)), 0);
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
