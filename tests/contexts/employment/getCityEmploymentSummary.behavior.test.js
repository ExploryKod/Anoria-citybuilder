/**
 * Behavior tests — Employment: GetCityEmploymentSummary
 */

import { describe, test, expect, beforeEach } from '@jest/globals';
import { createEmploymentBuildingSnapshot } from '../../../src/contexts/employment/domain/EmploymentBuildingSnapshot.js';
import {
  workerPopFromHouse,
  citizenPopFromHouse,
  maxTotalPopForHouse,
} from '../../../src/contexts/employment/domain/policies/LaborPoolPolicy.js';
import { computeCityEmploymentSummary, openPostsInHamlet } from '../../../src/contexts/employment/domain/computeCityEmploymentSummary.js';
import { staffingPlanOf } from '../../../src/contexts/employment/domain/policies/StaffingPlanPolicy.js';
import { GetCityEmploymentSummary } from '../../../src/contexts/employment/application/queries/GetCityEmploymentSummary.js';
import {
  allSocialGroups,
  eligibleSectorsForGroup,
  residentialGroupForType,
} from '../../../src/contexts/employment/domain/catalogs/HouseGroupSectorEligibilityPolicy.js';

class InMemoryEmploymentBuildingRepository {
  constructor(buildings = []) {
    this.raw = new Map(buildings.map((b) => [b.id, { ...b }]));
  }

  async listAllSnapshots() {
    return [...this.raw.values()];
  }
}

function house(id, pop, roadCount = 1, type = 'House-Blue') {
  return createEmploymentBuildingSnapshot({
    id,
    type,
    pop,
    roadCount,
  });
}

function workplace(id, { workerNeed, sector, roadCount = 1, worker = 0, type = 'Farm-Wheat', workerSources = {} }) {
  return createEmploymentBuildingSnapshot({
    id,
    type,
    workerNeed,
    worker,
    sector,
    roadCount,
    workerSources,
  });
}

/** The summary of a hamlet under its staffing plan. */
function summaryOf(buildings, choices = {}) {
  return computeCityEmploymentSummary(buildings, openPostsInHamlet(buildings, staffingPlanOf(choices)));
}

describe('Employment — GetCityEmploymentSummary', () => {
  describe('LaborPoolPolicy', () => {
    test('regular houses: every resident is a citizen and a worker', () => {
      expect(citizenPopFromHouse('House-Blue', 5)).toBe(5);
      expect(workerPopFromHouse({ type: 'House-Blue', pop: 5 })).toBe(5);
    });

    test('a house holds at most 6 residents', () => {
      expect(maxTotalPopForHouse('House-Blue')).toBe(6);
    });

    test('house pop contributes full headcount regardless of level (eligibility is skill-driven, not gated here)', () => {
      expect(citizenPopFromHouse('House-Red', 6)).toBe(6);
      expect(workerPopFromHouse({ type: 'House-Red', pop: 6 })).toBe(6);
      // A `level` argument, if still passed by a caller, is accepted and ignored.
      expect(workerPopFromHouse({ type: 'House-Red', pop: 6 })).toBe(6);
    });
  });

  describe('HouseGroupSectorEligibilityPolicy', () => {
    test('maps each house color to its permanent social group', () => {
      expect(residentialGroupForType('House-Blue')).toBe('merchants');
      expect(residentialGroupForType('House-Red')).toBe('artisans');
      expect(residentialGroupForType('House-Purple')).toBe('scholars');
      expect(residentialGroupForType('Farm-Wheat')).toBeNull();
    });

    test('maps each social group to its eligible employment sectors', () => {
      expect(eligibleSectorsForGroup('artisans')).toEqual([1, 3, 4]);
      expect(eligibleSectorsForGroup('merchants')).toEqual([2]);
      expect(eligibleSectorsForGroup('scholars')).toEqual([6]);
      expect(eligibleSectorsForGroup('unknown-group')).toEqual([]);
    });

    test('exposes every social group (the administrators work in no sector)', () => {
      expect(allSocialGroups().sort()).toEqual(['administrators', 'artisans', 'merchants', 'scholars']);
      expect(eligibleSectorsForGroup('administrators')).toEqual([]);
    });
  });

  describe('computeCityEmploymentSummary', () => {
    test('worker pool excludes a house without a road, but the house still counts as population and unemployed', () => {
      const summary = summaryOf([
        house('h1', 5, 1),
        house('h2', 7, 1, 'House-Red'),
        house('h3', 4, 0), // no road: absent from workerPool (job-matching), present in totalPopulation/unemployed
      ]);

      expect(summary.workerPool).toBe(12); // 5 + 7 — h3 is unreachable by a workplace
      expect(summary).not.toHaveProperty('elitePool');
      expect(summary.totalPopulation).toBe(16); // 5 + 7 + 4 — a foyer is a foyer, road or not
      expect(summary.unemployed).toBe(16); // includes h3's 4 residents, unreachable by a job but still unemployed
      expect(summary.workerPool).toBeLessThan(summary.totalPopulation);
    });

    test('lack and understaffed: farms without road count; other workplaces need road', () => {
      const summary = summaryOf([
        house('h1', 2, 1),
        workplace('farm-no-road', {
          workerNeed: 3,
          sector: 1,
          worker: 0,
          roadCount: 0,
        }),
        workplace('mill-no-road', {
          workerNeed: 4,
          sector: 4,
          roadCount: 0,
          worker: 0,
          type: 'Windmill-001',
        }),
      ]);

      expect(summary.lack).toBe(3);
      expect(summary.understaffedBuildingIds).toEqual(['farm-no-road']);
      expect(summary.unemployed).toBe(2);
    });

    test('a post the player closed is no vacancy: it is told apart, by building', () => {
      const summary = summaryOf([workplace('farm', { workerNeed: 3, sector: 1, worker: 1 })], { 'Farm-Wheat': { priority: 3, limit: 2 } });
      expect(summary.lack).toBe(1);
      expect(summary.closedPostsById).toEqual({ farm: 1 });
      expect(summary.byType['Farm-Wheat']).toEqual({ buildings: 1, workerNeed: 3, open: 2, workers: 1 });
    });

    test('new farm without road absorbs unemployed workers', () => {
      const summary = summaryOf([
        house('h1', 4, 1),
        workplace('farm-a', { workerNeed: 3, sector: 1, worker: 3, roadCount: 0, workerSources: { h1: 3 } }),
      ]);
      expect(summary.unemployed).toBe(1);
      expect(summary.lack).toBe(0);

      const afterFarm = summaryOf([
        house('h1', 4, 1),
        workplace('farm-a', { workerNeed: 3, sector: 1, worker: 3, roadCount: 0, workerSources: { h1: 3 } }),
        workplace('farm-b', { workerNeed: 3, sector: 1, worker: 1, roadCount: 0, workerSources: { h1: 1 } }),
      ]);
      expect(afterFarm.unemployed).toBe(0);
      expect(afterFarm.lack).toBe(2);
    });

    test('unemployed = pool minus assigned on eligible workplaces', () => {
      const summary = summaryOf([
        house('h1', 10, 1),
        workplace('farm', { workerNeed: 3, sector: 1, worker: 2, workerSources: { h1: 2 } }),
        workplace('market', { workerNeed: 2, sector: 2, worker: 2, type: 'Market-Stall-Red', workerSources: { h1: 2 } }),
      ]);

      expect(summary.totalAssigned).toBe(4);
      expect(summary.unemployed).toBe(6);
      expect(summary.unemploymentPercentage).toBe(60);
    });

    test('bySector aggregates eligible workplaces (farms without road included)', () => {
      const summary = summaryOf([
        workplace('farm', { workerNeed: 3, sector: 1, worker: 1 }),
        workplace('market-no-road', {
          workerNeed: 5,
          sector: 2,
          roadCount: 0,
          worker: 0,
          type: 'Market-Stall-Red',
        }),
      ]);

      expect(summary.bySector[1]).toEqual({ workerNeed: 3, workers: 1, need: 2 });
      expect(summary.bySector[2]).toBeUndefined();
    });

    test('bySkill aggregates by the workplace\'s required skill (the work panel\'s per-tab rows)', () => {
      const summary = summaryOf([
        workplace('farm-a', { workerNeed: 3, sector: 1, worker: 1, type: 'Farm-Wheat' }),
        workplace('farm-b', { workerNeed: 3, sector: 1, worker: 2, type: 'Farm-Carrot' }),
        workplace('market-a', { workerNeed: 2, sector: 2, worker: 0, type: 'Market-Stall-Red' }),
      ]);

      // Farm-Wheat and Farm-Carrot both require 'fermier' — aggregated together.
      expect(summary.bySkill.fermier).toEqual({ workerNeed: 6, workers: 3, need: 3 });
      expect(summary.bySkill['vente-alimentaire']).toEqual({ workerNeed: 2, workers: 0, need: 2 });
      expect(summary.bySkill.medical).toBeUndefined();
    });

    test('byGroup breaks the pool/assignment down per social group (global aggregate unchanged)', () => {
      const summary = summaryOf([
        house('red-house', 5, 1, 'House-Red'), // artisans
        house('blue-house', 3, 1, 'House-Blue'), // commerçants
        workplace('farm', { workerNeed: 3, sector: 1, worker: 3, workerSources: { 'red-house': 3 } }), // artisans sector
        workplace('market', { workerNeed: 2, sector: 2, worker: 1, type: 'Market-Stall-Red', workerSources: { 'blue-house': 1 } }), // commerçants sector
      ]);

      expect(summary.byGroup['artisans']).toEqual({
        workerPool: 5,
        assigned: 3,
        seeking: 5,
        unemployed: 2,
        unemployedNoRoad: 0,
        poolByLevel: { 2: 5 },
      });
      expect(summary.byGroup.merchants).toEqual({
        workerPool: 3,
        assigned: 1,
        seeking: 3,
        unemployed: 2,
        unemployedNoRoad: 0,
        poolByLevel: { 2: 3 },
      });
      expect(summary.byGroup.scholars).toEqual({
        workerPool: 0,
        assigned: 0,
        seeking: 0,
        unemployed: 0,
        unemployedNoRoad: 0,
        poolByLevel: {},
      });

      // Global aggregate stays the flat sum, semantics untouched by the breakdown.
      expect(summary.workerPool).toBe(8);
      expect(summary.totalAssigned).toBe(4);
    });

    test('level 1 (autarkic) houses now count toward their group pool (headcount is skill-agnostic here)', () => {
      // computeCityEmploymentSummary's byGroup is a coarse, skill-agnostic
      // pool/assigned breakdown (see its own docstring) — it doesn't know a
      // level-1 house can only actually staff the water tank (sector 6), not this
      // farm (sector 1); DistributeCityWorkers is what enforces that via
      // skill matching, and is covered separately.
      const summary = summaryOf([
        createEmploymentBuildingSnapshot({
          id: 'red-house',
          type: 'House-Red',
          pop: 5,
          roadCount: 1,
          level: 1,
        }),
        workplace('farm', { workerNeed: 3, sector: 1 }),
      ]);

      expect(summary.byGroup['artisans']).toEqual({
        workerPool: 5,
        assigned: 0,
        seeking: 5,
        unemployed: 5,
        unemployedNoRoad: 0,
        poolByLevel: { 1: 5 },
      });
      expect(summary.workerPool).toBe(5);
    });

    // Regression: a class's rate used to leave out the houses no road reaches while the city's own counted them, so the figures did not agree.
    test('a class counts the residents of its houses no road reaches as out of work, like the city does, and says why', () => {
      const summary = summaryOf([
        house('red-connected', 4, 1, 'House-Red'),
        house('red-cut-off', 3, 0, 'House-Red'),
        house('blue-connected', 2, 1, 'House-Blue'),
        workplace('farm', { workerNeed: 4, sector: 1, worker: 4, workerSources: { 'red-connected': 4 } }),
      ]);

      expect(summary.byGroup.artisans).toMatchObject({ workerPool: 4, seeking: 7, unemployed: 3, unemployedNoRoad: 3 });
      expect(summary.byGroup.merchants).toMatchObject({ seeking: 2, unemployed: 2, unemployedNoRoad: 0 });
      // The classes add up to the city.
      expect(summary.unemployed).toBe(5);
      expect(summary.unemployed).toBe(Object.values(summary.byGroup).reduce((sum, stats) => sum + stats.unemployed, 0));
      expect(summary.causes.unemployedNoRoad).toBe(3);
    });
  });

  describe('GetCityEmploymentSummary query', () => {
    let repo;
    let query;

    beforeEach(() => {
      repo = new InMemoryEmploymentBuildingRepository([
        house('House-Blue-1-1', 8, 1),
        workplace('Farm-Wheat-2-2', { workerNeed: 3, sector: 1, worker: 1, workerSources: { 'House-Blue-1-1': 1 } }),
      ]);
      query = new GetCityEmploymentSummary(repo, () => staffingPlanOf({}));
    });

    test('delegates to repository single read', async () => {
      const summary = await query.execute();
      expect(summary.workerPool).toBe(8);
      expect(summary.totalAssigned).toBe(1);
      expect(summary.unemployed).toBe(7);
    });
  });
});
