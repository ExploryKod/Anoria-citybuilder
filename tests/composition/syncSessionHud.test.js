import { describe, expect, test, jest } from '@jest/globals';

jest.unstable_mockModule('../../src/composition/hudPopulationAggregates.js', () => ({
  laborSlotFromStats: (stats = {}) => {
    const lack = stats.lack ?? 0;
    if (lack > 0) {
      return { mode: 'lack', display: String(lack), count: lack };
    }
    return {
      mode: 'unemployment',
      display: `${stats.unemploymentPercentage ?? 0}%`,
      count: stats.unemployed ?? 0,
    };
  },
  mapEmploymentGroupsForHud: (byGroup = {}, bySkill = {}) => {
    const groups = ['artisans', 'merchants', 'scholars'];
    const skills = { artisans: ['fermier'], merchants: ['vente-alimentaire'], scholars: ['hydraulique'] };
    return Object.fromEntries(
      groups.map((group) => {
        const stats = byGroup[group] ?? { workerPool: 0, assigned: 0, unemployed: 0 };
        const workerPool = stats.workerPool ?? 0;
        const unemployed = stats.unemployed ?? 0;
        let lack = 0;
        for (const skill of skills[group]) {
          lack += bySkill[skill]?.need ?? 0;
        }
        return [
          group,
          {
            workerPool,
            assigned: stats.assigned ?? 0,
            unemployed,
            unemploymentPercentage: workerPool > 0 ? Math.round((unemployed / workerPool) * 100) : 0,
            lack,
          },
        ];
      })
    );
  },
  getHudPopulationScopeSnapshot: jest.fn(async (scope) => {
    if (scope === 'country') {
      return {
        totalPop: 10,
        popByGroup: { artisans: 6, merchants: 4, scholars: 0 },
        fedPopulation: 8,
        famishedPopulation: 2,
        disettePopulation: 1,
        penuriePopulation: 1,
        hungerRisk: { disette: 0, penurie: 2 },
        employment: {
          unemployed: 3,
          unemploymentPercentage: 30,
          lack: 1,
          byGroup: {
            artisans: { workerPool: 6, assigned: 4, unemployed: 2 },
            merchants: { workerPool: 4, assigned: 2, unemployed: 2 },
            scholars: { workerPool: 0, assigned: 0, unemployed: 0 },
          },
          bySkill: {
            fermier: { need: 1 },
            'vente-alimentaire': { need: 0 },
          },
        },
      };
    }
    return {
      totalPop: 4,
      popByGroup: { artisans: 3, merchants: 1, scholars: 0 },
      fedPopulation: 3,
      famishedPopulation: 1,
      disettePopulation: 0,
      penuriePopulation: 1,
      hungerRisk: { disette: 1, penurie: 0 },
      employment: {
        unemployed: 1,
        unemploymentPercentage: 25,
        lack: 0,
        byGroup: {
          artisans: { workerPool: 3, assigned: 2, unemployed: 1 },
          merchants: { workerPool: 1, assigned: 0, unemployed: 1 },
          scholars: { workerPool: 0, assigned: 0, unemployed: 0 },
        },
        bySkill: {},
      },
    };
  }),
}));

jest.unstable_mockModule('../../src/composition/hudResourceAggregates.js', () => ({
  getHudResourceScopeSnapshot: jest.fn(async (scope) => {
    if (scope === 'country') {
      return {
        city: { wheat: 8, carrot: 1, cabbage: 0 },
        cityTotal: 9,
      };
    }
    return {
      city: { wheat: 5, carrot: 0, cabbage: 0 },
      cityTotal: 5,
    };
  }),
  getHudNatureResourceScopeSnapshot: jest.fn(async (scope) => {
    if (scope === 'country') {
      return { nature: { wood: 3, stone: 1 }, natureCapacity: { wood: 9 } };
    }
    return { nature: { wood: 1, stone: 0 }, natureCapacity: { wood: 4 } };
  }),
}));

const { syncSessionHud } = await import('../../src/composition/syncSessionHud.js');

describe('syncSessionHud', () => {
  test('pop rail uses country totals with active hamlet breakdown', async () => {
    const updatePopulationTotals = jest.fn();
    const updateFamishedPopulation = jest.fn();
    const updateGroupHud = jest.fn();
    const updateResourcesHud = jest.fn();

    await syncSessionHud({
      housing: {},
      employment: { getCityEmploymentSummary: async () => ({}) },
      gameUI: {
        updateFamishedPopulation,
        updateDeaths: () => {},
        updateFunds: () => {},
        updatePopulationTotals,
        updateGroupHud,
        updateResourcesHud,
      },
      includeEmployment: true,
    });

    expect(updateFamishedPopulation).toHaveBeenCalledWith({ fed: 8, disette: 1, penurie: 1 }, { fed: 3, disette: 0, penurie: 1 });
    // The workers' head figure is the sum of the per-class worker rows (6 + 4 + 0 for the country, 3 + 1 + 0 for the hamlet).
    expect(updatePopulationTotals).toHaveBeenCalledWith(10, 10, { totalPop: 4, workersCount: 4 });
    expect(updateGroupHud).toHaveBeenCalledWith(
      expect.objectContaining({
        popCountry: { artisans: 6, merchants: 4, scholars: 0 },
        popHamlet: { artisans: 3, merchants: 1, scholars: 0 },
        workersCountry: { administrators: 0, artisans: 6, merchants: 4, scholars: 0 },
        workersHamlet: { administrators: 0, artisans: 3, merchants: 1, scholars: 0 },
        laborCountry: { unemployed: 3, unemploymentPercentage: 30, lack: 1 },
        laborHamlet: { unemployed: 1, unemploymentPercentage: 25, lack: 0 },
      })
    );
    expect(updateGroupHud.mock.calls[0][0].groupsCountry.artisans.lack).toBe(1);
    expect(updateGroupHud.mock.calls[0][0].groupsHamlet.artisans.lack).toBe(0);
    expect(updateResourcesHud).toHaveBeenCalledWith({
      cityCountry: { wheat: 8, carrot: 1, cabbage: 0 },
      cityHamlet: { wheat: 5, carrot: 0, cabbage: 0 },
      natureCountry: { wood: 3, stone: 1 },
      natureHamlet: { wood: 1, stone: 0 },
      natureCapacityCountry: { wood: 9 },
      natureCapacityHamlet: { wood: 4 },
      season: 'winter',
    });
  });
});
