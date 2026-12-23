import { describe, test, expect } from '@jest/globals';
import { createEmploymentContext } from '../../../src/composition/createEmploymentContext.js';
import { DexieHamletStaffingRepository } from '../../../src/contexts/employment/infrastructure/dexie/DexieHamletStaffingRepository.js';
import { createEmploymentBuildingSnapshot } from '../../../src/contexts/employment/domain/EmploymentBuildingSnapshot.js';
import { useHamletForTests } from '../../../src/core/persistence/hamlet/hamletSession.js';

/** A fake `hamlets` table: rows by id, with the two calls the repository makes. */
function fakeDatabase(rows) {
  return {
    rows,
    hamlets: {
      get: async (id) => rows[id],
      update: async (id, patch) => { rows[id] = { ...rows[id], ...patch }; },
    },
  };
}

describe('Employment — the staffing plan is a hamlet\'s own', () => {
  test('a rule set in one hamlet is kept on its row, read back from it, and leaves the others alone', async () => {
    const database = fakeDatabase({ a: { id: 'a' }, b: { id: 'b' } });
    const open = () => {
      const staffingRepository = new DexieHamletStaffingRepository(database);
      return { staffingRepository, employment: createEmploymentContext({ employmentBuildingRepository: {}, staffingRepository }) };
    };
    const { employment, staffingRepository } = open();
    useHamletForTests('a');
    // Not read yet: it throws rather than answer the defaults.
    expect(() => employment.getStaffingRule('Farm-Wheat')).toThrow(/a is not loaded/);
    await employment.loadStaffingPlan('a');
    employment.changeStaffingRule('Farm-Wheat', { priority: 1 });
    employment.changeStaffingRule('Farm-Wheat', { limit: 2 });
    await staffingRepository.save();

    useHamletForTests('b');
    await employment.loadStaffingPlan('b');
    expect(employment.getStaffingRule('Farm-Wheat')).toEqual({ type: 'Farm-Wheat', priority: 3, limit: null });
    expect(database.rows.b).toEqual({ id: 'b' });

    useHamletForTests('a');
    const reopened = open().employment;
    await reopened.loadStaffingPlan('a');
    expect(reopened.getStaffingRule('Farm-Wheat')).toEqual({ type: 'Farm-Wheat', priority: 1, limit: 2 });
  });

  test('the figures of the tabs add up to the hamlet\'s', async () => {
    const at = (id, type, row) => createEmploymentBuildingSnapshot({ id, type, roadCount: 1, ...row });
    const buildings = [
      at('red', 'House-Red', { pop: 5, level: 1 }),
      at('blue', 'House-Blue', { pop: 4, level: 1 }),
      at('farm', 'Farm-Wheat', { workerNeed: 6, worker: 3, sector: 1, workerSources: { red: 3 } }),
      at('market', 'Market-Stall-Red', { workerNeed: 2, worker: 1, sector: 2, workerSources: { blue: 1 } }),
    ];
    const employment = createEmploymentContext({
      employmentBuildingRepository: { listAllSnapshots: async () => buildings },
      staffingRepository: new DexieHamletStaffingRepository(fakeDatabase({ a: { id: 'a' } })),
    });
    useHamletForTests('a');
    await employment.loadStaffingPlan('a');
    const { tabs } = await employment.getStaffingBoard();
    const figuresOf = (id) => tabs.find((tab) => tab.id === id).figures;
    expect(figuresOf('artisans')).toEqual({ workers: 3, vacancies: 3, unemployed: { count: 2, percentage: 40 } });
    expect(figuresOf('merchants')).toEqual({ workers: 1, vacancies: 1, unemployed: { count: 3, percentage: 75 } });
    const summary = await employment.getCityEmploymentSummary();
    expect([summary.totalAssigned, summary.lack, summary.unemployed]).toEqual([4, 4, 5]);
  });
});
