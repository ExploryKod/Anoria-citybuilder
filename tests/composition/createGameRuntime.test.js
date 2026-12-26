/**
 * Branchement ECS — createGameRuntime (comportement du tick simulation)
 */

import { describe, test, expect } from '@jest/globals';
import { createGameRuntime } from '../../src/composition/createGameRuntime.js';
import { TimeManager } from '../../src/shared/time/TimeManager.js';
import { useLoseModeForTests } from '../../src/config/loseMode.js';

// The composition reads whether the game can be lost: the game loads it at boot.
useLoseModeForTests(true);

function fakeParcels() {
  let calls = 0;
  return {
    calls: () => calls,
    recalculateAllRoadAccess: {
      execute: async () => {
        calls += 1;
        return { processed: 0, updated: 0 };
      },
    },
  };
}

function fakeSupply() {
  let foodCalls = 0;
  return {
    foodCalls: () => foodCalls,
    runMonthlyResourceCycle: async () => {
      foodCalls += 1;
    },
    feedHouses: async () => {},
    // The housing pass runs with the supply read once (the real one keeps its rows for the pass): the double just runs the work.
    readOnce: async (work) => work(),
  };
}

function fakeHousing() {
  let growthCalls = 0;
  let evolutionCalls = 0;
  return {
    growthCalls: () => growthCalls,
    evolutionCalls: () => evolutionCalls,
    moveHouseGroups: async () => {
      growthCalls += 1;
      return { housesProcessed: 0, housesChanged: 0, changes: [] };
    },
    evolveAllHouseBuildings: async () => {
      evolutionCalls += 1;
      return { housesProcessed: 0, housesChanged: 0, changes: [] };
    },
    evolveHealthOfHouses: async () => ({ judged: 0 }),
  };
}

function fakeEmployment() {
  let redistributeCalls = 0;
  return {
    redistributeCalls: () => redistributeCalls,
    distributeCityWorkers: async () => {
      redistributeCalls += 1;
      return { assigned: 0, workplacesProcessed: 0 };
    },
    getCityEmploymentSummary: async () => ({ unemployed: 3 }),
  };
}

function fakeGameplay() {
  let eventCalls = 0;
  return {
    eventCalls: () => eventCalls,
    randomEventsSimulation: {
      simulate: async () => {
        eventCalls += 1;
      },
    },
    liquidateInsolventCompanies: { execute: async () => [] },
  };
}

function fakeIntelligence() {
  let newsCalls = 0;
  return {
    newsCalls: () => newsCalls,
    generateMonthlyNews: async () => {
      newsCalls += 1;
      return [];
    },
  };
}

function baseRuntimeDeps(overrides = {}) {
  return {
    construction: { workSites: async () => {}, deliverFinishedSites: async () => [] },
    parcels: fakeParcels(),
    supply: fakeSupply(),
    housing: fakeHousing(),
    employment: fakeEmployment(),
    gameplay: fakeGameplay(),
    intelligence: fakeIntelligence(),
    trade: { checkAndOpenNewRelations: async () => {}, runMonthlyCityTradeCycle: async () => [] },
    land: { runMonthlyLandPurchases: async () => {}, runMonthlyForestGrowth: async () => {}, runMonthlyWildFoodGrowth: async () => {} },
    getTimeInfo: (turn) => TimeManager.getTimeInfo(turn),
    toSupplySeason: () => 'summer',
    toSupplyMonth: () => 'july',
    ...overrides,
  };
}

describe('createGameRuntime', () => {
  test('enregistre tous les systèmes dans le pipeline simulation', () => {
    const runtime = createGameRuntime(baseRuntimeDeps());

    expect(runtime.pipeline.getGroupNames()).toEqual(['simulation']);
    expect(runtime.pipeline.getSystemNames('simulation')).toEqual([
      'parcels.roadAccess',
      'supply.monthlyResourceCycle',
      'supply.meals',
      'construction.sites',
      'housing.moves',
      'housing.evolution',
      'housing.health',
      'employment.redistribute',
      'gameplay.randomEvents',
      'gameplay.insolvency',
      'intelligence.monthlyNews',
      'commerce.checkNewRelations',
      'commerce.monthlyCityTrade',
      'land.monthlyPurchases',
      'construction.deliveries',
    ]);
    expect(runtime.world).toBeDefined();
  });

  test('runSimulation délègue aux BC du pipeline', async () => {
    const parcels = fakeParcels();
    const supply = fakeSupply();
    const housing = fakeHousing();
    const employment = fakeEmployment();
    const gameplay = fakeGameplay();
    const intelligence = fakeIntelligence();
    const runtime = createGameRuntime(
      baseRuntimeDeps({
        parcels,
        supply,
        housing,
        employment,
        gameplay,
        intelligence,
        // Jour 1 du mois → déclenche la génération mensuelle intelligence
        getTimeInfo: () => ({ dayInMonth: 1, monthIndex: 0 }),
      })
    );

    await runtime.runSimulation({
      time: 0,
      city: { size: 1, tiles: [[]] },
    });

    expect(parcels.calls()).toBe(1);
    expect(supply.foodCalls()).toBe(1);
    expect(housing.growthCalls()).toBe(1);
    expect(housing.evolutionCalls()).toBe(1);
    expect(employment.redistributeCalls()).toBe(1);
    expect(gameplay.eventCalls()).toBe(1);
    expect(intelligence.newsCalls()).toBe(1);
  });

  test('intelligence.monthlyNews ne tourne pas hors 1er jour du mois', async () => {
    const intelligence = fakeIntelligence();
    const runtime = createGameRuntime(
      baseRuntimeDeps({
        intelligence,
        getTimeInfo: () => ({ dayInMonth: 3, monthIndex: 0 }),
      })
    );

    await runtime.runSimulation({ time: 2, city: { size: 1, tiles: [[]] } });
    expect(intelligence.newsCalls()).toBe(0);
  });

  test('refuse un contexte invalide', () => {
    expect(() => createGameRuntime({})).toThrow(/parcels/);
    expect(() => createGameRuntime({ parcels: fakeParcels() })).toThrow(/supply/);
    expect(() =>
      createGameRuntime({ parcels: fakeParcels(), supply: fakeSupply() })
    ).toThrow(/housing/);
    expect(() =>
      createGameRuntime({
        parcels: fakeParcels(),
        supply: fakeSupply(),
        housing: fakeHousing(),
      })
    ).toThrow(/employment/);
    expect(() =>
      createGameRuntime({
        parcels: fakeParcels(),
        supply: fakeSupply(),
        housing: fakeHousing(),
        employment: fakeEmployment(),
      })
    ).toThrow(/gameplay/);
    expect(() =>
      createGameRuntime({
        parcels: fakeParcels(),
        supply: fakeSupply(),
        housing: fakeHousing(),
        employment: fakeEmployment(),
        gameplay: fakeGameplay(),
      })
    ).toThrow(/intelligence/);
  });
});
