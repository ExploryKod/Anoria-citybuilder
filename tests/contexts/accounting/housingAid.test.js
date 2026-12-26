import { describe, test, expect } from '@jest/globals';
import { SettleHouseRents } from '../../../src/contexts/accounting/application/services/SettleHouseRents.js';
import { rentDebtsOf } from '../../../src/contexts/accounting/domain/policies/RentPolicy.js';
import { housingAffordabilityOf } from '../../../src/contexts/accounting/domain/policies/HousingAidPolicy.js';
import { cityAidBoardOf } from '../../../src/contexts/accounting/domain/policies/CityAidBoardPolicy.js';

async function settle({ aidRate, funds, treasuryEmpty = false }) {
  const journal = [];
  const { stateUnpaid } = await new SettleHouseRents({
    getDaysPerMonth: () => 5,
    getTimeInfo: () => ({ year: 1, monthIndex: 0, month: 'Janvier' }),
    getRentalHouses: async () => ({ ownerId: 'mayor', ownerType: 'House-Mayor', ownerName: 'Fondateurs', tenants: [{ id: 'tenant', type: 'House-Red', name: 'Artisans', livedInSince: 0 }] }),
    getRentQuote: async () => ({ rents: { tenant: 2 } }),
    getHousingAidRate: async () => aidRate,
    getPremisesRent: async () => 0,
    businessFundsOf: async () => 0,
    getJournalEntries: async () => journal,
    fundsOf: async () => funds,
    recordLedgerEntry: async (line) => {
      if (treasuryEmpty && line.type === 'housing_aid') return { recorded: false, reason: 'treasury_insufficient' };
      journal.push(line);
      return { recorded: true };
    },
  }).execute({ time: 5, deliveredTime: 4 });
  return { journal, stateUnpaid, amounts: Object.fromEntries(journal.map((line) => [line.type, line.amount])) };
}

// The city pays its share of the rent to the owner; the house owes the rest only, whatever the state of the Treasury.
describe('the housing aid', () => {
  test('the owner gets the whole rent, part from the city, part from the house', async () => {
    const { amounts } = await settle({ aidRate: 0.75, funds: 10 });
    expect(amounts).toEqual({ housing_aid: 1.5, housing_aid_received: 1.5, info_rent_due: 0.5, rent_paid: 0.5, rent_received: 0.5 });
  });

  test('an empty Treasury makes the city a debtor, never the house', async () => {
    const { journal, amounts, stateUnpaid } = await settle({ aidRate: 1, funds: 0, treasuryEmpty: true });
    expect(amounts).toEqual({ od_state_arrears_housing_aid: 2 });
    expect(stateUnpaid).toEqual({ housing_aid: 2 });
    expect(rentDebtsOf(journal).get('tenant') ?? 0).toBe(0);
  });

  test('a house must have been able to pay in every month looked at', () => {
    const { ready, shortAt } = housingAffordabilityOf({
      rents: { a: 4, b: 4, c: 4, d: 4 },
      margins: [new Map([['a', 500], ['b', 400], ['c', 400], ['d', 900]]), new Map([['a', 400], ['b', 400], ['c', 400], ['d', 250]])],
    });
    expect([ready, shortAt(0), shortAt(0.5), shortAt(1)]).toEqual([true, 1, 0, 0]);
  });
});

test('the board of the city\'s aids counts what was paid and what was owed instead, and tells how long the Treasury lasts', () => {
  const line = (type, amount, change, turn = 60) => ({ type, amount, turn, accountBuildingId: null, legs: [{ account: '515', debit: Math.max(0, change), credit: Math.max(0, -change) }] });
  const board = cityAidBoardOf({
    turn: 65, days: 30, treasury: 100,
    entries: [line('housing_aid', 30, -3000), { ...line('od_state_arrears_housing_aid', 5, 0), legs: [{ account: '401', debit: 0, credit: 500 }] }, line('payroll_tax', 10, 1000), line('housing_aid', 99, -9900, 30)],
  });
  expect(board).toMatchObject({ total: 35, income: 10, spending: 30, monthsLeft: 5 });
});
