import { describe, test, expect } from '@jest/globals';
import { WelcomeHouseGroups } from '../../../src/contexts/housing/application/commands/growth/WelcomeHouseGroups.js';
import { RunDepartures } from '../../../src/contexts/housing/application/commands/departure/RunDepartures.js';
import { SendExplorers } from '../../../src/contexts/housing/application/commands/growth/SendExplorers.js';
import { EXPEDITION_DAYS, EXPEDITION_REACH_DAYS, FAME_PER_PARTNER, PRESTIGE_LEVELS } from '../../../src/shared/population/ImmigrationCatalog.js';
import { DEPARTURE_CAUSES } from '../../../src/shared/population/DepartureCauseCatalog.js';
import { ARRIVAL_DELAY_DAYS, HOUSE_GROUP } from '../../../src/shared/population/HouseMovesCatalog.js';

// People come and go by group (docs/gameplay/PLAN_SETTLERS.plan.md): a house with room gets one when somebody has heard of the city, and loses one when nobody there has a paid job, or a meal, for too long.
class Repository {
  constructor(house) { this.house = { type: 'House-Red', level: 1, pop: 0, ...house, id: 'h1' }; }
  async findResidentialHouses() { return [this.house]; }
  async saveArrivals(_id, fields) { this.house = { ...this.house, ...fields }; }
  async saveDepartures(_id, fields) { this.house = { ...this.house, ...fields }; }
}

/** Several houses, each kept by its id. */
class Town {
  constructor(houses) { this.houses = new Map(houses.map((house) => [house.id, { level: 1, ...house }])); }
  async findResidentialHouses() { return [...this.houses.values()]; }
  async saveArrivals(id, fields) { this.houses.set(id, { ...this.houses.get(id), ...fields }); }
}

// Enough partners to be known whatever the population.
const KNOWN = Math.ceil(PRESTIGE_LEVELS[0].fame / FAME_PER_PARTNER);
const nobody = async () => new Map();
const welcome = (repository, turn, partners = 0, citizens = nobody) => new WelcomeHouseGroups(repository, citizens).execute({ turn, partners });
const judge = (repository, turn, workplaceId = null) => new RunDepartures(repository, async () => new Map([['h1', [{ id: 'c1', workplaceId }]]])).executeDay({ turn });

describe('the groups that move in', () => {
  const { everyDays } = PRESTIGE_LEVELS[0];

  test('nobody comes to a city nobody has heard of; a known one gets a group now and then, some days after it booked', async () => {
    const unknown = new Repository({});
    for (let turn = 0; turn <= 5 * everyDays; turn += 1) await welcome(unknown, turn);
    expect(unknown.house).toMatchObject({ pop: 0 });
    expect(unknown.house.booking ?? null).toBeNull();

    const known = new Repository({ roadCount: 0 });
    await welcome(known, everyDays, KNOWN);
    const due = everyDays + ARRIVAL_DELAY_DAYS;
    expect(known.house).toMatchObject({ pop: 0, booking: { due, count: HOUSE_GROUP, by: 'renown' } });
    for (let turn = everyDays + 1; turn <= due; turn += 1) await welcome(known, turn, KNOWN);
    expect(known.house).toMatchObject({ pop: HOUSE_GROUP, booking: null, livedInSince: due, movedIn: { turn: due, count: HOUSE_GROUP } });
  });

  test('a house in distress, serving its penalty, or full takes nobody; the founders\' never does', async () => {
    for (const house of [
      { departures: { jobless: { left: 0, of: 6, count: 5, settledAt: 9 } } }, { repopulationBans: { hungry: { until: 30, remaining: 20 } } }, { pop: 6 }, { type: 'House-Mayor', pop: 1 },
    ]) {
      const repository = new Repository({ ...house, booking: null });
      await welcome(repository, everyDays, KNOWN);
      expect(repository.house.booking).toBeNull();
    }
  });

  test('a city that attracts keeps a list, and a house that stands is filled from it the same day', async () => {
    const level = 4;
    const { fame, everyDays: often } = PRESTIGE_LEVELS[level - 1];
    const fed = { taken: 1, demand: 1 };
    const citizens = async () => new Map([['b', Array.from({ length: 6 }, () => ({ health: 100, workplaceId: 'farm' }))]]);
    const town = new Town([{ id: 'a', type: 'House-Mayor', pop: 6 }, { id: 'b', type: 'House-Red', pop: 6, lastConsumption: fed }]);
    const partners = Math.ceil(fame / FAME_PER_PARTNER);
    await welcome(town, often, partners, citizens);
    expect(town.houses.get('a').applicants).toEqual({ artisans: 1 });
    town.houses.set('c', { id: 'c', type: 'House-Red', level: 1, pop: 0 });
    await welcome(town, often + 1, partners, citizens);
    expect(town.houses.get('c')).toMatchObject({ pop: HOUSE_GROUP });
    expect(town.houses.get('a').applicants).toEqual({});
  });
});

describe('the explorer', () => {
  const start = { a: { id: 'a', type: 'House-Mayor', pop: 6 }, b: { id: 'b', type: 'House-Red', pop: 0 } };
  const send = (town, turn, { food = true, money = true } = {}) => new SendExplorers({
    repository: town,
    citizensByHouse: async () => new Map([['a', [{ id: 'sick', workplaceId: null }, { id: 'fit', workplaceId: null }]]]),
    isFit: ({ id }) => id === 'fit',
    explorersByHouse: async () => new Map([['a', town.houses.get('a').expedition ? 0 : 1]]),
    packProvisions: async () => (food ? { mealTable: 'packed' } : null),
    pay: async () => money,
  }).execute({ turn });

  test('he leaves with his provisions, books the place when he arrives, and comes home', async () => {
    const town = new Town([start.a, start.b]);
    await send(town, 10);
    expect(town.houses.get('a')).toMatchObject({ mealTable: 'packed', expedition: { citizenId: 'fit', left: 10, found: null } });
    await send(town, 10 + EXPEDITION_REACH_DAYS);
    expect(town.houses.get('b').booking).toMatchObject({ by: 'explorer', count: HOUSE_GROUP, due: 10 + EXPEDITION_REACH_DAYS + ARRIVAL_DELAY_DAYS });
    expect(town.houses.get('a').expedition.found).toBe(true);
    await send(town, 10 + EXPEDITION_DAYS);
    // Home again, and no place left to offer.
    expect(town.houses.get('a')).toMatchObject({ expedition: null, expeditionWait: 'home' });
  });

  test('he waits while there is no provision, no pay or no place, and says which', async () => {
    for (const [options, houses, wait] of [[{ food: false }, [start.a, start.b], 'food'], [{ money: false }, [start.a, start.b], 'money'], [{}, [start.a], 'home']]) {
      const town = new Town(houses);
      await send(town, 10, options);
      expect(town.houses.get('a')).toMatchObject({ expeditionWait: wait });
      expect(town.houses.get('a').expedition ?? null).toBeNull();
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
