import { describe, test, expect } from '@jest/globals';
import {
  formatServiceLayoutHeader,
  formatServiceOverviewModel,
  formatServiceStaffModel,
} from '../../../../src/presentation/dom/info/presenters/formats/serviceInfoFormat.js';

const fakeEmployment = {
  getStaffingRule: (type) => ({ type, priority: 2, limit: null }),
  getSectorName: () => 'Services Publics',
  getStaffingGroups: () => ({ groups: [{ group: 'scholars', tier: 1 }], openToAll: false }),
};

function vmFor(buildingType, { roads = 1, worker = 0, workerNeed = 2 } = {}) {
  return {
    buildingType,
    anchorX: 3,
    anchorY: 4,
    buildingPop: 0,
    buildingRow: {
      roads,
      employees: { worker, worker_need: workerNeed, sector: 6 },
    },
    employment: fakeEmployment,
    wagePerWorker: 24,
    employerContributionRate: 0.25,
  };
}

describe('serviceInfoFormat — one generic format, driven entirely by catalog facts', () => {
  test('FireStation and Doctor get distinct, catalog-derived content with zero building-specific code', () => {
    const fire = formatServiceOverviewModel(vmFor('FireStation', { worker: 2 }));
    const doctor = formatServiceOverviewModel(vmFor('Doctor', { worker: 2 }));

    expect(fire.sections[0].title).toBe('État — Caserne de pompiers');
    expect(fire.sections[0].rows).toContainEqual({ label: 'Service rendu', value: 'Lutte contre le feu' });

    expect(doctor.sections[0].title).toBe('État — Cabinet médical');
    expect(doctor.sections[0].rows).toContainEqual({ label: 'Service rendu', value: 'Soins médicaux' });
  });

  test('header title comes from the catalog displayName, not the raw type id', () => {
    expect(formatServiceLayoutHeader(vmFor('FireStation')).title).toBe('Caserne de pompiers');
  });

  test('reports catalog reference facts only — road/staffing status moved to Messages, not repeated here', () => {
    const noRoad = formatServiceOverviewModel(vmFor('FireStation', { roads: 0, worker: 2 }));
    const understaffed = formatServiceOverviewModel(vmFor('FireStation', { roads: 1, worker: 0, workerNeed: 2 }));
    const staffed = formatServiceOverviewModel(vmFor('FireStation', { roads: 1, worker: 2, workerNeed: 2 }));

    // Same reference facts regardless of operational state — the row set
    // doesn't change with road/staffing, only the catalog-derived content.
    for (const model of [noRoad, understaffed, staffed]) {
      expect(model.sections[0].rows).toEqual([
        { label: 'Service rendu', value: 'Lutte contre le feu' },
        { label: 'Portée', value: 'illimitée' },
      ]);
    }
  });

  test('staff tab reports staffing numbers only — no "lack of personnel" banner (that\'s a Messages-tab complaint now)', () => {
    const understaffed = formatServiceStaffModel(vmFor('FireStation', { worker: 0, workerNeed: 2 }));

    // The label names the category the catalog expects, as its house is named in the catalog.
    expect(understaffed.sections[0].rows).toContainEqual({ label: 'Ouvriers · Savants', value: '0/2' });
    expect(understaffed.sections[0].banners).toBeUndefined();
  });

  test('staff tab tells the wage the labour market pays and, with workers, the monthly bill that is due even without a sale', () => {
    const staffed = formatServiceStaffModel(vmFor('FireStation', { worker: 2, workerNeed: 2 }));

    const labels = staffed.sections[0].rows.map((row) => row.label);
    expect(labels).toContain('Salaire (marché du travail)');
    const cost = staffed.sections[0].rows.find((row) => row.label === 'Coût des salariés').value;
    expect(cost).toMatch(/48/); // 2 workers at 24
    expect(cost).toMatch(/12/); // and the employer's 25 % on it
  });

  test('a view-model with no wagePerWorker throws instead of leaving the wage out', () => {
    const { wagePerWorker, ...withoutWage } = vmFor('FireStation', { worker: 1 });

    expect(() => formatServiceStaffModel(withoutWage)).toThrow(/wagePerWorker/);
  });

  test('a workplace every social category can fill just says "Employés"', () => {
    const vm = {
      ...vmFor('FireStation', { worker: 1, workerNeed: 2 }),
      employment: {
        ...fakeEmployment,
        getStaffingGroups: () => ({
          groups: [{ group: 'artisans', tier: 1 }, { group: 'merchants', tier: 1 }, { group: 'scholars', tier: 1 }],
          openToAll: true,
        }),
      },
    };

    expect(formatServiceStaffModel(vm).sections[0].rows).toContainEqual({ label: 'Employés', value: '1/2' });
  });
});
