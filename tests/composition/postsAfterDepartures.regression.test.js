import { beforeEach, describe, expect, jest, test } from '@jest/globals';

// Regression: on the first day of a month, a resident driven away by the rent (or killed in a collapse) kept their post until the next day. Their house then counted more
// workers than residents, which stopped the HUD, the dépêches and the delivery of the finished sites.
let departed;
let collapsed;
const distributeCityWorkers = jest.fn(async () => {});
const from = (name, context) => jest.unstable_mockModule(`../../src/composition/${name}.js`, () => ({ [`getOrC${name.slice(1)}`]: () => context }));

const accounting = {
  processTurnBudget: async () => ({ monthSettled: true }),
  processHostedTurn: async () => ({ monthSettled: true }),
  getRentArrearsMonths: async () => new Map(),
  getMortgageMissedMonths: async () => new Map(),
  writeOffVacantRentDebts: async () => {},
  offerBenefactorGift: async () => null,
  getCityBorrowing: async () => ({ criteria: [], reviewed: false }),
  getBankSolvency: async () => null,
  getHousingAidRate: async () => 0,
};
from('createAccountingContext', accounting);
from('createConstructionContext', { bindSceneBuildingGrid: () => {} });
from('createHousingContext', { runMonthlyDepartures: async () => ({ departed, houses: departed }) });
from('createEmploymentContext', { distributeCityWorkers });
from('createGameplayContext', { wearBuildings: { execute: async () => ({ collapsed, failed: [] }) } });
from('createIntelligenceContext', {});
from('createCityAssetsContext', {});
from('createSupplyContext', {});
jest.unstable_mockModule('../../src/composition/harvestNotice.js', () => ({ announceHarvestHands: async () => {} }));
jest.unstable_mockModule('../../src/composition/gameTimeBridge.js', () => ({ resolveGetTimeInfo: () => () => ({ year: 1, monthIndex: 4 }) }));
jest.unstable_mockModule('../../src/contexts/geography/infrastructure/dexie/DexieCityTradeRepository.js', () => ({
  DexieCityTradeRepository: class { getActiveRelations = async () => []; },
}));
const { processGameTurnBudget } = await import('../../src/composition/runGameTurnEconomy.js');

describe('the posts of those who leave when the month closes', () => {
  beforeEach(() => { distributeCityWorkers.mockClear(); });

  test.each([
    ['somebody left for the rent', 1, [], false, 1],
    ['a building collapsed', 0, [{ instanceId: 'a', name: 'a', deaths: 1 }], true, 1],
    ['nobody left', 0, [], false, 0],
  ])('%s', async (_case, left, fallen, hosted, times) => {
    [departed, collapsed] = [left, fallen];
    await processGameTurnBudget({ city: {}, buildings: [], time: 200, totalPop: 5, hosted: hosted && { day: {} } });
    expect(distributeCityWorkers).toHaveBeenCalledTimes(times);
  });
});
