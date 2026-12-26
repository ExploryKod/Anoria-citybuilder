import { describe, test, expect } from '@jest/globals';
import { RunDepartures } from '../../../src/contexts/housing/application/commands/departure/RunDepartures.js';
import { DEPARTURE_CAUSES } from '../../../src/shared/population/DepartureCauseCatalog.js';
import { rentArrearsMonthsByHouse, rentDebtsOf } from '../../../src/contexts/accounting/domain/policies/RentPolicy.js';

// A house that cannot pay its rent warns, then loses a group a month; the crisis is remembered as x/y and ends when the debt is paid.
class Repository {
  constructor(house) {
    this.house = house;
  }
  async findResidentialHouses() {
    return [this.house];
  }
  async findById() {
    return this.house;
  }
  async saveDepartures(_id, fields) {
    this.house = { ...this.house, ...fields };
  }
}

const due = (year, month, amount = 2) => ({ type: 'info_rent_due', year, month, amount, counterpartyBuildingId: 'h1' });
const paid = (year, month, amount) => ({ type: 'rent_paid', year, month, amount, accountBuildingId: 'h1' });

describe('the months a house ends in rent arrears', () => {
  test('counts the months in a row ending with a debt, and none once it is settled', () => {
    expect(rentArrearsMonthsByHouse([due(1, 1), due(1, 2)]).get('h1')).toBe(2);
    expect(rentArrearsMonthsByHouse([due(1, 1), due(1, 2), paid(1, 2, 2)]).get('h1')).toBe(2); // 2 still owed
    expect(rentArrearsMonthsByHouse([due(1, 1), due(1, 2), paid(1, 2, 4)]).has('h1')).toBe(false);
    expect(rentArrearsMonthsByHouse([due(1, 1), paid(1, 2, 2), due(1, 3)]).get('h1')).toBe(1);
  });

  test('a debt the owner wrote off (the house was emptied) is no longer a debt', () => {
    const writtenOff = { type: 'info_rent_written_off', year: 1, month: 3, amount: 4, counterpartyBuildingId: 'h1' };
    expect(rentArrearsMonthsByHouse([due(1, 1), due(1, 2), writtenOff]).has('h1')).toBe(false);
    expect(rentDebtsOf([due(1, 1), due(1, 2), writtenOff]).get('h1')).toBe(0);
  });
});

describe('the departures for an unpaid rent', () => {
  test('a first month of arrears warns, the second makes a group leave, and paying the debt ends the crisis', async () => {
    const repository = new Repository({ id: 'h1', pop: 12, departures: undefined });
    const run = new RunDepartures(repository);
    const judge = (monthKey, months) => run.executeMonth({ turn: 0, monthKey, signals: { rentUnpaid: new Map(months ? [['h1', months]] : []), mortgageUnpaid: new Map(), disappointed: new Map() } });

    await judge(10, 1);
    expect(repository.house.pop).toBe(12);
    expect(repository.house.departures.rentUnpaid).toMatchObject({ left: 0, of: 12, count: 1 });

    await judge(11, 2);
    expect(repository.house.pop).toBe(6);
    expect(repository.house.departures.rentUnpaid).toMatchObject({ left: 6, of: 12 });

    await judge(11, 2); // a month is judged once
    expect(repository.house.pop).toBe(6);

    await judge(12, 3);
    expect(repository.house.departures.rentUnpaid).toMatchObject({ left: 12, of: 12 });

    await judge(13, 0);
    expect(repository.house.departures).toEqual({});
    // The penalty: the catalog's delay before the house may grow back.
    const delay = DEPARTURE_CAUSES.rentUnpaid.repopulationDelay;
    expect(repository.house.repopulationBans).toEqual({ rentUnpaid: { until: 13 + delay, remaining: delay } });
    await judge(13 + delay - 1, 0);
    expect(repository.house.repopulationBans).toEqual({ rentUnpaid: { until: 13 + delay, remaining: 1 } });
    await judge(13 + delay, 0);
    expect(repository.house.repopulationBans).toEqual({});
  });

  test('a house that only got a warning serves no penalty once the rent is paid', async () => {
    const repository = new Repository({ id: 'h1', pop: 5 });
    const run = new RunDepartures(repository);
    await run.executeMonth({ turn: 0, monthKey: 10, signals: { rentUnpaid: new Map([['h1', 1]]), mortgageUnpaid: new Map(), disappointed: new Map() } });
    await run.executeMonth({ turn: 0, monthKey: 11, signals: { rentUnpaid: new Map(), mortgageUnpaid: new Map(), disappointed: new Map() } });
    expect(repository.house.repopulationBans).toEqual({});
  });

});
