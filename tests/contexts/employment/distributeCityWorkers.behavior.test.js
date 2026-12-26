/**
 * Behavior tests — Employment: DistributeCityWorkers
 *
 * Worker distribution is skill-based: each pass staffs workplaces that
 * require a given skill (at a given level) using citizens whose house
 * provides that skill. See WorkplaceSkillRequirementPolicy.js and Housing
 * GroupSkillPolicy (via composition).
 */

import { describe, test, expect, beforeEach } from '@jest/globals';
import { requiresRoad } from '../../../src/shared/building-catalog/resourceRoleQueries.js';
import { createEmploymentBuildingSnapshot } from '../../../src/contexts/employment/domain/EmploymentBuildingSnapshot.js';
import { houseCitizenHasSkillAtLevel } from '../../../src/contexts/housing/domain/policies/GroupSkillPolicy.js';
import { residentialGroupForType } from '../../../src/contexts/employment/domain/catalogs/HouseGroupSectorEligibilityPolicy.js';
import {
  hasRoadAccess,
  isEligibleWorkplace,
  isHouseType,
  isLaborSource,
  isRoadType,
  isWorkplace,
} from '../../../src/contexts/employment/domain/policies/BuildingRolePolicy.js';
import { staffingPlanOf } from '../../../src/contexts/employment/domain/policies/StaffingPlanPolicy.js';
import { freeTimePlanOf } from '../../../src/contexts/employment/domain/policies/FreeTimePolicy.js';
import { DistributeCityWorkers } from '../../../src/contexts/employment/application/commands/DistributeCityWorkers.js';

/** The plan of a hamlet whose player changed nothing. */
const plan = staffingPlanOf({});

class InMemoryEmploymentBuildingRepository {
  constructor(buildings = []) {
    this.raw = new Map(
      buildings.map((b) => [
        b.id,
        {
          ...b,
        },
      ]),
    );
  }

  async listLaborSources() {
    return [...this.raw.values()].filter((b) => isLaborSource(b));
  }

  async listWorkplaces() {
    return [...this.raw.values()].filter((b) => isWorkplace(b));
  }

  async resetWorkplaceWorkers() {
    for (const b of this.raw.values()) {
      if (isWorkplace(b)) {
        this.raw.set(b.id, { ...b, worker: 0 });
      }
    }
  }

  async saveWorkers(buildingId, workerCount) {
    const b = this.raw.get(buildingId);
    if (!b) return;
    this.raw.set(buildingId, { ...b, worker: workerCount });
  }

  async saveWorkerSources(buildingId, sources, absentSources) {
    const b = this.raw.get(buildingId);
    if (!b) return;
    this.raw.set(buildingId, { ...b, workerSources: sources, absentSources });
  }

  async saveOpenPosts(buildingId, workerNeed) {
    const b = this.raw.get(buildingId);
    if (!b) return;
    this.raw.set(buildingId, { ...b, workerNeed });
  }

  async saveFreeTime(houseId, freeTime) {
    this.raw.set(houseId, { ...this.raw.get(houseId), freeTime });
  }

  async saveAppointed(buildingId, appointedFrom) {
    const b = this.raw.get(buildingId);
    if (!b) return;
    this.raw.set(buildingId, { ...b, appointedFrom });
  }

  get(id) {
    return this.raw.get(id);
  }
}

/** The citizens port of the distribution when a test is not about who works where: nobody to name, so only the counts are distributed. */
const noCitizens = Object.freeze({ byHouse: async () => new Map(), statusOf: () => 'fit', assign: async () => {} });

/** A citizens port over a plain list, the way the registry serves it: by house in a stable order, with the changes it is told to write kept for the test to read. */
function citizensPort(byHouse, statusOf = () => 'fit') {
  const written = [];
  return {
    written,
    byHouse: async () => new Map(Object.entries(byHouse)),
    statusOf: (citizen) => (typeof statusOf === 'function' ? statusOf(citizen) : statusOf),
    assign: async (changes) => { written.push(...changes.map(({ citizen, workplaceId }) => [citizen.id, workplaceId])); },
  };
}

function citizen(id, { health = 80, mentalHealth = 70, workplaceId = null } = {}) {
  return { id, health, mentalHealth, workplaceId };
}

function house(id, pop, roadCount = 1, type = 'House-Red', level = 2) {
  return createEmploymentBuildingSnapshot({
    id,
    type,
    pop,
    roadCount,
    level,
  });
}

function workplace(id, { workerNeed, sector, roadCount = 1, worker = 0, type = 'Farm-Wheat' }) {
  return createEmploymentBuildingSnapshot({
    id,
    type,
    workerNeed,
    worker,
    sector,
    roadCount,
  });
}

/**
 * Wires Housing skill rules into Employment (same as composition root —
 * see createHousingContext.js's citizenProvidesSkillAtLevel). The house's
 * real tier (1-5) is passed straight through, NOT collapsed to "1 or 2":
 * a skill level granted only from tier 5 onward (e.g. `medical` 2) must
 * stay reachable.
 */
function citizenProvidesSkillAtLevel(house, skillKey, requiredLevel) {
  return houseCitizenHasSkillAtLevel(
    { level: house.level ?? 2, residentialGroup: residentialGroupForType(house.type) },
    skillKey,
    requiredLevel,
  );
}

describe('Employment — DistributeCityWorkers', () => {
  describe('domain policies', () => {
    test('building roles', () => {
      expect(isHouseType('House-Red')).toBe(true);
      expect(isRoadType('roads')).toBe(true);
      expect(isLaborSource({ type: 'House-Red' })).toBe(true);
      expect(isWorkplace({ type: 'Farm-Wheat', workerNeed: 3 })).toBe(true);
      expect(isWorkplace({ type: 'House-Red', workerNeed: 0 })).toBe(false);
      expect(isWorkplace({ type: 'roads', workerNeed: 0 })).toBe(false);
      // The road need is the catalog's call: fields declare `requiresRoad: false`, a market does not
      expect(requiresRoad('Farm-Wheat')).toBe(false);
      expect(requiresRoad('Market-Stall-Red')).toBe(true);
      expect(isEligibleWorkplace({ type: 'Farm-Wheat', workerNeed: 3, roadCount: 0 })).toBe(true);
      expect(isEligibleWorkplace({ type: 'Market-Stall-Red', workerNeed: 2, roadCount: 0 })).toBe(false);
      expect(hasRoadAccess({ roadCount: 1 })).toBe(true);
      expect(hasRoadAccess({ roadCount: 0 })).toBe(false);
    });
  });

  describe('DistributeCityWorkers — fermier skill (artisans)', () => {
    let repo;
    let useCase;

    beforeEach(() => {
      repo = new InMemoryEmploymentBuildingRepository([
        house('House-Red-1-1', 5, 1),
        house('House-Red-2-2', 3, 0),
        workplace('Farm-Wheat-3-3', { workerNeed: 3, sector: 1, worker: 9 }),
        workplace('Windmill-001-5-5', {
          workerNeed: 4,
          sector: 4,
          roadCount: 1,
          type: 'Windmill-001',
        }),
      ]);
      useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });
    });

    test('houses with roads contribute pop; without roads do not', async () => {
      const result = await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });
      expect(result.availableWorkers).toBe(5);
    });

    test('artisans only staff farms, not windmills', async () => {
      const result = await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });
      expect(result.assignments.find((a) => a.buildingId === 'Windmill-001-5-5')).toBeUndefined();
      expect(repo.get('Windmill-001-5-5').worker).toBe(0);
      expect(repo.get('Farm-Wheat-3-3').worker).toBe(3);
    });

    test('farms without road access receive workers', async () => {
      repo = new InMemoryEmploymentBuildingRepository([
        house('House-Red-1-1', 4, 1),
        workplace('Farm-Wheat-0-0', { workerNeed: 3, sector: 1, roadCount: 0 }),
      ]);
      useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });

      const result = await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });
      expect(result.assignments).toEqual([{ buildingId: 'Farm-Wheat-0-0', workers: 3 }]);
    });

    test('level 1 artisan houses staff fermier-gated farms: the village farms from its first house', async () => {
      repo = new InMemoryEmploymentBuildingRepository([
        house('House-Red-1-1', 5, 1, 'House-Red', 1),
        workplace('Farm-Wheat-a', { workerNeed: 3, sector: 1 }),
      ]);
      useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });

      const result = await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });
      // Tier 1 grants 'fermier': the farm is staffed from the first level.
      expect(result.availableWorkers).toBe(5);
      expect(result.assignments).toEqual([{ buildingId: 'Farm-Wheat-a', workers: 3 }]);
      expect(repo.get('Farm-Wheat-a').worker).toBe(3);
    });

    test('the pass leaves the labour market of each skill and level: the jobs, the ones filled, the vacancies, the qualified citizens still idle', async () => {
      repo = new InMemoryEmploymentBuildingRepository([
        house('House-Red-1-1', 2, 1, 'House-Red', 1),
        workplace('Farm-Wheat-a', { workerNeed: 3, sector: 1 }),
      ]);
      useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });

      const { labourMarket } = await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      // 3 farm jobs, 2 qualified citizens: both work, one job stays vacant, nobody is idle.
      expect(labourMarket).toEqual([{ skill: 'fermier', level: 1, jobs: 3, filled: 2, vacancies: 1, idle: 0 }]);
    });
  });

  describe('DistributeCityWorkers — skill isolation between groups', () => {
    test('each group staffs its mapped workplace; the water tank is the savants\' (hydraulique, from their first tier)', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([
        house('House-Red-1-1', 5, 1, 'House-Red'),
        house('House-Blue-2-2', 6, 1, 'House-Blue'),
        house('House-Purple-3-3', 4, 1, 'House-Purple'),
        workplace('Farm-Wheat-a', { workerNeed: 3, sector: 1 }),
        workplace('Market-Stall-b', { workerNeed: 2, sector: 2, type: 'Market-Stall-Red' }),
        workplace('Windmill-c', { workerNeed: 4, sector: 2, type: 'Windmill-001' }),
        workplace('WaterTank-d', { workerNeed: 2, sector: 6, type: 'WaterTank' }),
      ]);
      const useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });

      const result = await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(result.availableWorkers).toBe(15);
      expect(repo.get('Farm-Wheat-a').worker).toBe(3);
      // A small town: the market and the granary open one post each, the others come with the inhabitants.
      expect(repo.get('Market-Stall-b').worker).toBe(1);
      expect(repo.get('Windmill-c').worker).toBe(1);
      // The water tank is staffed by the savants' own tier-1 skill, so the first level can already run it.
      expect(repo.get('WaterTank-d').worker).toBe(2);
    });

    test('surplus artisans cannot staff commerçant workplaces', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([
        house('House-Red-1-1', 10, 1, 'House-Red'),
        house('House-Blue-2-2', 1, 1, 'House-Blue'),
        workplace('Farm-Wheat-a', { workerNeed: 3, sector: 1 }),
        workplace('Market-Stall-b', { workerNeed: 5, sector: 2, type: 'Market-Stall-Red' }),
      ]);
      const useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });

      await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(repo.get('Farm-Wheat-a').worker).toBe(3);
      expect(repo.get('Market-Stall-b').worker).toBe(1);
    });

    test('a skill shared by two groups lets both staff the same workplace', async () => {
      // No group pre-filter — citizenProvidesSkillAtLevel alone decides
      // eligibility, so a skill catalog that grants 'fermier' to more than
      // one group (not the case in production data today, but a supported
      // shape) must let both groups' houses staff a fermier-requiring
      // workplace.
      const sharedSkill = (house, skillKey) =>
        skillKey === 'fermier' && (house.type === 'House-Red' || house.type === 'House-Blue');

      const repo = new InMemoryEmploymentBuildingRepository([
        house('House-Red-1-1', 2, 1, 'House-Red'),
        house('House-Blue-2-2', 1, 1, 'House-Blue'),
        workplace('Farm-Wheat-a', { workerNeed: 3, sector: 1 }),
      ]);
      const useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel: sharedSkill, citizens: noCitizens });

      const result = await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(result.availableWorkers).toBe(3);
      expect(repo.get('Farm-Wheat-a').worker).toBe(3);
    });
  });

  describe('DistributeCityWorkers — the whole house pool is hireable', () => {
    test('a 12-pop house can staff all twelve, with enough job slots for all of them', async () => {
      // Civil servants were removed (2026-10-10, "suppress it for now"): nothing is set aside before hiring
      // anymore — a house's whole worker pool is hireable (see HouseResidentsPolicy/HouseholdPublicPayPolicy,
      // which now split residents into workers and unemployed only).
      const repo = new InMemoryEmploymentBuildingRepository([
        house('House-Red-1-1', 12, 1, 'House-Red'),
        ...['a', 'b', 'c', 'd', 'e'].map((each) => workplace(`Farm-Wheat-${each}`, { workerNeed: 3, sector: 1 })),
      ]);
      const useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });

      const result = await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(result.availableWorkers).toBe(12);
      expect(result.assignments.reduce((sum, { workers }) => sum + workers, 0)).toBe(12);
    });
  });

  describe('DistributeCityWorkers — cold-start deadlock regression', () => {
    test('a single tier-1 savants house can staff the water tank from turn one, with no other building placed', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([
        house('House-Purple-1-1', 5, 1, 'House-Purple', 1),
        workplace('WaterTank-x', { workerNeed: 2, sector: 6, type: 'WaterTank' }),
      ]);
      const useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });

      const result = await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(result.availableWorkers).toBe(5);
      expect(result.assignments).toEqual([{ buildingId: 'WaterTank-x', workers: 2 }]);
      expect(repo.get('WaterTank-x').worker).toBe(2);
    });
  });

  describe('DistributeCityWorkers — skill levels (medical: Doctor vs Hospital)', () => {
    test('a level-2 citizen can also fill a level-1 job, spending the higher-level job first', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([
        house('House-Purple-hi', 6, 1, 'House-Purple', 5), // tier 5: medical level 2
        workplace('Doctor-a', { workerNeed: 2, sector: 6, type: 'Doctor' }),
        workplace('Hospital-a', { workerNeed: 4, sector: 6, type: 'Hospital' }),
      ]);
      const useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });

      await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      // 6 citizens total: Hospital (level 2, processed first) takes its
      // full deficit of 4, leaving exactly 2 for Doctor (level 1).
      expect(repo.get('Hospital-a').worker).toBe(4);
      expect(repo.get('Doctor-a').worker).toBe(2);
    });

    test('a level-1-only citizen cannot staff a level-2 job, even with a surplus', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([
        house('House-Purple-lo', 2, 1, 'House-Purple', 2), // tier 2: medical level 1 only
        house('House-Purple-hi', 2, 1, 'House-Purple', 5), // tier 5: medical level 2
        workplace('Doctor-a', { workerNeed: 2, sector: 6, type: 'Doctor' }),
        workplace('Hospital-a', { workerNeed: 4, sector: 6, type: 'Hospital' }),
      ]);
      const useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });

      await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      // Hospital (level 2) can only draw from the level-2 house: its 2 citizens. It keeps two posts
      // empty, and the level-1-only house fills the Doctor's instead of them.
      expect(repo.get('Hospital-a').worker).toBe(2);
      expect(repo.get('Doctor-a').worker).toBe(2);
    });
  });

  describe('DistributeCityWorkers — the School is staffable BEFORE tier 5 (no tier-gate deadlock)', () => {
    test('tier-5 coverage needs a running School, so tier-4 scholars (education level 1) must be able to staff it', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([
        house('House-Purple-lo', 8, 1, 'House-Purple', 4), // tier 4: the highest tier reachable without a School
        workplace('School-a', { workerNeed: 3, sector: 6, type: 'School' }),
      ]);
      const useCase = new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens });

      await useCase.execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(repo.get('School-a').worker).toBe(3);
    });
  });

  describe('DistributeCityWorkers — the staffing plan', () => {
    const distribute = async (buildings, choices) => {
      const repo = new InMemoryEmploymentBuildingRepository(buildings);
      const result = await new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens }).execute({ plan: staffingPlanOf(choices), freeTime: freeTimePlanOf(choices), sites: [], monthIndex: 6, monthOpens: false });
      return { ...result, workersOf: (id) => repo.get(id).worker };
    };
    const wheat = workplace('Farm-Wheat-a', { workerNeed: 3, sector: 1, type: 'Farm-Wheat' });
    const olive = workplace('Farm-Olive-a', { workerNeed: 3, sector: 1, type: 'Farm-Olive' });
    const workshop = workplace('Factory-Plate-a', { workerNeed: 3, sector: 3, type: 'Factory-Plate' });
    const box = (priority, limit = null) => ({ priority, limit });

    // Regression: only the trades were ranked, so two workplaces of one trade could not be told apart.
    test('two types that ask the same skill are served in the order of their boxes', async () => {
      // In July: three posts at the wheat, whose harvest it is, one at the olives.
      const buildings = [house('H', 3), wheat, olive];
      const wheatFirst = await distribute(buildings, { 'Farm-Wheat': box(1) });
      expect([wheatFirst.workersOf('Farm-Wheat-a'), wheatFirst.workersOf('Farm-Olive-a')]).toEqual([3, 0]);
      const oliveFirst = await distribute(buildings, { 'Farm-Olive': box(1) });
      expect([oliveFirst.workersOf('Farm-Wheat-a'), oliveFirst.workersOf('Farm-Olive-a')]).toEqual([2, 1]);
    });

    test('the types of one box share the workers', async () => {
      const shared = await distribute([house('H', 2), wheat, olive], {});
      expect([shared.workersOf('Farm-Wheat-a'), shared.workersOf('Farm-Olive-a')]).toEqual([1, 1]);
    });

    // Regression: the farm took the level 2 residents, and the workshop stayed empty beside idle farm hands.
    test('a post is filled from the lowest house that can fill it', async () => {
      const both = await distribute([house('A-high', 3, 1, 'House-Red', 2), house('B-low', 3, 1, 'House-Red', 1), wheat, workshop], { 'Farm-Wheat': box(1) });
      expect([both.workersOf('Farm-Wheat-a'), both.workersOf('Factory-Plate-a')]).toEqual([3, 2]);
    });

    test('a limit closes posts over all the buildings of the type, leaves the workers to the others, and makes no vacancy', async () => {
      const second = workplace('Farm-Wheat-b', { workerNeed: 3, sector: 1, type: 'Farm-Wheat' });
      const limited = await distribute([house('H', 6), wheat, second, olive], { 'Farm-Wheat': box(1, 4) });
      expect(['Farm-Wheat-a', 'Farm-Wheat-b', 'Farm-Olive-a'].map(limited.workersOf)).toEqual([3, 1, 1]);
      expect(limited.labourMarket).toEqual([expect.objectContaining({ skill: 'fermier', jobs: 5, filled: 5, vacancies: 0 })]);
    });
  });

  describe('who works where (the citizens)', () => {
    const status = { c1: 'sick', c2: 'invalid' };
    const residents = [citizen('c1', { health: 30 }), citizen('c2'), citizen('c3', { health: 60 }), citizen('c4', { health: 90 }), citizen('c5', { health: 75 })];

    test('the fit are hired first, the sick only when needed, the invalid never; only the changes are written', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([house('H1', 5, 1), workplace('Farm-Wheat-a', { workerNeed: 3, sector: 1 })]);
      const port = citizensPort({ H1: residents }, (c) => status[c.id] ?? 'fit');
      await new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: port }).execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(repo.get('Farm-Wheat-a').worker).toBe(3);
      expect(Object.fromEntries(port.written)).toEqual({ c3: 'Farm-Wheat-a', c4: 'Farm-Wheat-a', c5: 'Farm-Wheat-a' });
    });

    test('the sick who had to be hired are counted absent, by workplace and source house', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([house('H1', 3, 1), workplace('Farm-Wheat-a', { workerNeed: 3, sector: 1 })]);
      const port = citizensPort({ H1: [citizen('c1', { health: 30 }), citizen('c2'), citizen('c3')] }, (c) => (c.id === 'c1' ? 'sick' : 'fit'));
      await new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: port }).execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(repo.get('Farm-Wheat-a').workerSources).toEqual({ H1: 3 });
      expect(repo.get('Farm-Wheat-a').absentSources).toEqual({ H1: 1 });
    });

    test('a house without road access employs nobody: its workers lose their post', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([house('H1', 2, 0), workplace('Farm-Wheat-a', { workerNeed: 3, sector: 1 })]);
      const port = citizensPort({ H1: [citizen('c1', { workplaceId: 'Farm-Wheat-a' }), citizen('c2')] });
      await new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: port }).execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(Object.fromEntries(port.written)).toEqual({ c1: null });
    });

    test('a resident who works already at the right place is not written again', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([house('H1', 1, 1), workplace('Farm-Wheat-a', { workerNeed: 3, sector: 1 })]);
      const port = citizensPort({ H1: [citizen('c1', { workplaceId: 'Farm-Wheat-a' })] });
      await new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: port }).execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(port.written).toEqual([]);
    });

    test('no citizens port: the distribution refuses to run', () => {
      expect(() => new DistributeCityWorkers(new InMemoryEmploymentBuildingRepository([]), { citizenProvidesSkillAtLevel })).toThrow(/citizens/);
    });
  });

  // The central bank's two posts are filled by appointment, from the administrators' house: its residents look for no job, so they are no part of the
  // labour market, yet they staff the bank; they are named apart (`appointedFrom`), never in the jobs the houses' workers hold (`workerSources`).
  describe('appointed posts (the central bank)', () => {
    const mayorHouse = (pop) => house('House-Mayor-1', pop, 1, 'House-Mayor', 1);
    const centralBank = () => workplace('CentralBank-1', { workerNeed: 2, sector: 6, type: 'CentralBank' });

    test('two administrators are named to the two posts, whatever the labour market does', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([mayorHouse(4), centralBank()]);
      await new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens }).execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(repo.get('CentralBank-1').worker).toBe(2);
      expect(repo.get('CentralBank-1').appointedFrom).toEqual({ 'House-Mayor-1': 2 });
      // named, not hired: the house has no job in its workers' record, and the market counts no vacancy of the bank
      expect(repo.get('CentralBank-1').workerSources).toEqual({});
    });

    test('a house with a single administrator leaves a post empty', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([mayorHouse(1), centralBank()]);
      await new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens }).execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(repo.get('CentralBank-1').worker).toBe(1);
    });

    test('no house of administrators, no post filled: the bank stays closed (the other categories do not fill it)', async () => {
      const repo = new InMemoryEmploymentBuildingRepository([house('House-Red-1-1', 6, 1, 'House-Red'), centralBank()]);
      await new DistributeCityWorkers(repo, { citizenProvidesSkillAtLevel, citizens: noCitizens }).execute({ plan, freeTime: freeTimePlanOf({}), sites: [], monthIndex: 6, monthOpens: false });

      expect(repo.get('CentralBank-1').worker).toBe(0);
    });
  });
});
