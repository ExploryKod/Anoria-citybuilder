import { describe, test, expect } from '@jest/globals';
import { WelcomeHouseGroups } from '../../../src/contexts/housing/application/commands/growth/WelcomeHouseGroups.js';
import { RunDepartures } from '../../../src/contexts/housing/application/commands/departure/RunDepartures.js';
import { DEPARTURE_CAUSES } from '../../../src/shared/population/DepartureCauseCatalog.js';
import { ARRIVAL_DELAY_DAYS, HOUSE_GROUP } from '../../../src/shared/population/HouseMovesCatalog.js';

// People come and go by group (docs/gameplay/PLAN_SETTLERS.plan.md): a house with room calls one, and loses one when nobody there has a paid job, or a meal, for too long.
class Repository {
  constructor(house) { this.house = { type: 'House-Red', level: 1, pop: 0, ...house, id: 'h1' }; }
  async findResidentialHouses() { return [this.house]; }
  async saveArrivals(_id, fields) { this.house = { ...this.house, ...fields }; }
  async saveDepartures(_id, fields) { this.house = { ...this.house, ...fields }; }
}

const welcome = (repository, turn) => new WelcomeHouseGroups(repository).execute({ turn });
const judge = (repository, turn, workplaceId = null) => new RunDepartures(repository, async () => new Map([['h1', [{ id: 'c1', workplaceId }]]])).executeDay({ turn });

describe('the groups that move in', () => {
  test('a new house without a road is filled at once, some days later', async () => {
    const repository = new Repository({ roadCount: 0 });
    for (let turn = 10; turn < 10 + ARRIVAL_DELAY_DAYS; turn += 1) await welcome(repository, turn);
    expect(repository.house.pop).toBe(0);
    await welcome(repository, 10 + ARRIVAL_DELAY_DAYS);
    expect(repository.house).toMatchObject({ pop: HOUSE_GROUP, arrivalDue: null, movedIn: { turn: 10 + ARRIVAL_DELAY_DAYS, count: HOUSE_GROUP } });
  });

  test('a house in distress, serving its penalty, or full calls nobody; the founders\' never does', async () => {
    for (const house of [
      { departures: { jobless: { left: 0, of: 6, count: 5, settledAt: 9 } } }, { repopulationBans: { hungry: { until: 30, remaining: 20 } } }, { pop: 6 }, { type: 'House-Mayor', pop: 1 },
    ]) {
      const repository = new Repository({ ...house, arrivalDue: null });
      await welcome(repository, 10);
      expect(repository.house.arrivalDue).toBeNull();
    }
  });
});

describe('the groups that move out', () => {
  const { jobless, hungry } = DEPARTURE_CAUSES;

  test('nobody has a paid job: a warning, then the group leaves and nobody comes for a while', async () => {
    const repository = new Repository({ pop: 6 });
    for (let turn = 0; turn < jobless.threshold; turn += 1) await judge(repository, turn);
    expect(repository.house).toMatchObject({ pop: 6, departures: { jobless: { left: 0, count: jobless.threshold - 1 } } });
    await judge(repository, jobless.threshold);
    expect(repository.house).toMatchObject({ pop: 0, movedOut: { count: 6, cause: 'jobless' }, joblessSince: null });
    await judge(repository, jobless.threshold + 1);
    expect(repository.house).toMatchObject({ departures: {}, repopulationBans: { jobless: { remaining: jobless.repopulationDelay } } });
  });

  test('one job in the house is enough to keep everyone', async () => {
    const repository = new Repository({ pop: 6 });
    for (let turn = 0; turn < 10; turn += 1) await judge(repository, turn);
    await judge(repository, 10, 'farm');
    expect(repository.house).toMatchObject({ pop: 6, joblessSince: null, departures: {} });
  });

  test('hunger makes a group leave, whoever works', async () => {
    const repository = new Repository({ pop: 12, level: 2, mealTable: { hunger: { c1: hungry.threshold } } });
    await judge(repository, 3, 'farm');
    expect(repository.house).toMatchObject({ pop: 12 - HOUSE_GROUP, movedOut: { turn: 3, count: HOUSE_GROUP, cause: 'hungry' } });
  });
});
