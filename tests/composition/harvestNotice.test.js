import { describe, expect, test } from '@jest/globals';
import { missingHandsOf } from '../../src/composition/harvestNotice.js';
import { createEmploymentContext } from '../../src/composition/createEmploymentContext.js';
import { createEmploymentBuildingSnapshot } from '../../src/contexts/employment/domain/EmploymentBuildingSnapshot.js';

const JULY = 6;

describe('the hands a coming harvest will miss', () => {
  test('counts the posts left empty, by type of field, and leaves out a field whose first harvest is next year', () => {
    const rows = [
      { instanceId: 'w1', type: 'Farm-Wheat', firstHarvestYear: 1 },
      { instanceId: 'w2', type: 'Farm-Wheat', firstHarvestYear: 1 },
      { instanceId: 'w3', type: 'Farm-Wheat', firstHarvestYear: 2 },
      { instanceId: 'c1', type: 'Farm-Carrot', firstHarvestYear: 1 },
    ];
    const params = { rows, now: { year: 1, monthIndex: 5 }, monthIndex: JULY, year: 1 };
    expect(missingHandsOf({ ...params, assignments: [{ buildingId: 'w1', workers: 3 }, { buildingId: 'w2', workers: 1 }] })).toEqual([{ type: 'Farm-Wheat', missing: 2 }]);
    expect(missingHandsOf({ ...params, assignments: [{ buildingId: 'w1', workers: 3 }, { buildingId: 'w2', workers: 3 }] })).toEqual([]);
  });

  test('the forecast opens the seasonal posts of that month and writes nothing', async () => {
    const field = createEmploymentBuildingSnapshot({ id: 'w1', type: 'Farm-Wheat', workerNeed: 1, worker: 1, sector: 1, roadCount: 1 });
    const house = createEmploymentBuildingSnapshot({ id: 'h1', type: 'House-Red', pop: 5, roadCount: 1, level: 1 });
    // A repository that can only be read: a write would throw.
    const employment = createEmploymentContext({
      employmentBuildingRepository: { listLaborSources: async () => [house], listWorkplaces: async () => [field] },
      staffingRepository: { choices: () => ({}) },
      citizenProvidesSkillAtLevel: () => true,
      citizens: { byHouse: async () => new Map(), statusOf: () => 'fit', assign: async () => { throw new Error('written'); } },
      listSites: async () => [],
    });
    expect((await employment.forecastWorkers({ monthIndex: JULY })).assignments).toEqual([{ buildingId: 'w1', workers: 3 }]);
    expect((await employment.forecastWorkers({ monthIndex: 1 })).assignments).toEqual([{ buildingId: 'w1', workers: 1 }]);
  });
});
