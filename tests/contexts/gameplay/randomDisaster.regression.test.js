import { describe, test, expect } from '@jest/globals';
import { RandomEventsSimulationService } from '../../../src/contexts/gameplay/application/services/RandomEventsSimulationService.js';

// A disaster takes a house down as the player's demolition does (its books closed first): the old path only removed its row, and the deals, lots and accounts that
// named it stayed behind, so the trade cycle stopped on "house is not in the game" every month after (found by the reference bench, docs/perf.language.plan.md).
const house = { instanceId: 'house-1', type: 'House-Blue', x: 5, y: 13 };
const event = { name: 'Incendie', description: 'un incendie', cost: 100 };

function service({ refuse = null } = {}) {
  const calls = [];
  const simulation = new RandomEventsSimulationService({
    isEventsEnabled: () => true,
    getEventProbabilityPercent: () => 100,
    getDaysPerMonth: () => 5,
    listAllBuildingRows: async () => [house],
    bulldozeBuildingAtTile: async (params) => { calls.push(['bulldoze', params.meshInstanceId, params.x, params.y]); return refuse ? { refused: refuse } : { buildingId: 'House-Blue' }; },
    instanceIdFromHouseRow: (row) => row.instanceId,
    recordExceptionalRepairExpense: async (amount) => { calls.push(['expense', amount]); },
    getGameScene: () => null,
    getGameCity: () => null,
    getGameTime: () => 0,
    random: () => 0,
    notificationAdapter: { show: () => {} },
  });
  return { simulation, calls };
}

describe('a disaster destroys a house', () => {
  test('the house is demolished (its books closed) before the repairs are booked', async () => {
    const { simulation, calls } = service();
    expect(await simulation.triggerEvent(event, { size: 18, tiles: [] })).toBe(true);
    expect(calls).toEqual([['bulldoze', 'house-1', 5, 13], ['expense', 100]]);
  });

  test('a house the catalog says cannot be demolished is not destroyed, and nothing is booked', async () => {
    const { simulation, calls } = service({ refuse: 'building_undemolishable' });
    expect(await simulation.triggerEvent(event, { size: 18, tiles: [] })).toBe(false);
    expect(calls).toEqual([['bulldoze', 'house-1', 5, 13]]);
  });
});
