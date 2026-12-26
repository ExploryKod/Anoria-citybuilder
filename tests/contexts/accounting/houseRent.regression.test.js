import { describe, test, expect } from '@jest/globals';
import { SettleHouseRents } from '../../../src/contexts/accounting/application/services/SettleHouseRents.js';
import { premisesRentOf, rentDebtsOf, rentOfMonth, rentQuoteOf } from '../../../src/contexts/accounting/domain/policies/RentPolicy.js';
import { buildingChargeLines } from '../../../src/contexts/accounting/domain/policies/ProducerChargePolicy.js';

// A business pays the owner a rent for its premises: a cooperative a share of its house, a company its building. The owner books the upkeep.
describe('the rent of premises', () => {
  test('a cooperative rents its share of the house\'s upkeep, less the subsidy, plus the owner\'s margin', () => {
    expect(premisesRentOf({ upkeep: 6, share: 0.3, subsidyRate: 0, margin: 0 })).toBe(1.8);
    expect(premisesRentOf({ upkeep: 6, share: 0.3, subsidyRate: 0.5, margin: 0 })).toBe(0.9);
  });

  test('a company\'s rent is its building\'s upkeep and the owner books that upkeep, so the owner is neutral', () => {
    const owner = { id: 'mayor', businessAccount: 'sci', rentMargin: 0 };
    const lines = buildingChargeLines({ id: 'farm', type: 'Farm-Wheat', maintenanceCost: 4, houseSubsidyRate: 0, owner });
    const amountOf = (kind, holder) => lines.find((line) => line.kind === kind && line.holder === holder)?.amount;
    expect(amountOf('premises_rent_paid', 'farm')).toBe(4);
    expect(amountOf('premises_rent_received', 'mayor')).toBe(4);
    expect(amountOf('maintenance', 'mayor')).toBe(4);
    expect(lines.some((line) => line.kind === 'maintenance' && line.holder === 'farm')).toBe(false);
  });
});

// The owner shares the upkeep it bears among its tenants by their rental value; the hamlet's rent control caps it, and what the cap leaves uncovered is the owner's loss.
describe('the rents the owner asks', () => {
  const tenants = [{ id: 'a', rentalValue: 600 }, { id: 'b', rentalValue: 600 }, { id: 'c', rentalValue: 1200 }];

  test('a house worth twice as much pays twice as much, and the total covers the upkeep', () => {
    expect(rentQuoteOf({ upkeepToCover: 40, tenants, margin: 0, yieldRate: 0, capRate: null })).toEqual({ rents: { a: 10, b: 10, c: 20 }, total: 40, breakEvenTotal: 40, capped: false, monthlyLoss: 0 });
    expect(rentQuoteOf({ upkeepToCover: 40, tenants, margin: 0.5, yieldRate: 0, capRate: null }).total).toBe(60);
    // Rounded up to the centime, so that it covers.
    expect(rentQuoteOf({ upkeepToCover: 10, tenants: tenants.slice(0, 2).concat({ id: 'd', rentalValue: 600 }), margin: 0, yieldRate: 0, capRate: null }).rents.a).toBe(3.34);
  });

  // The same city as in anoria-rs/anoria-core/tests/rents.rs.
  test('the rents and their cap are those of the server', () => {
    const city = { yieldRate: 0, upkeepToCover: 18.6 * 0.5, tenants, margin: 0, yieldRate: 0 };
    expect(rentQuoteOf({ ...city, capRate: null }).rents).toEqual({ a: 2.33, b: 2.33, c: 4.65 });
    expect(rentQuoteOf({ ...city, capRate: 0.04 }).rents).toEqual({ a: 2, b: 2, c: 4 });
  });

  test('a full subsidy leaves nothing to ask, and no tenant no rent', () => {
    expect(rentQuoteOf({ upkeepToCover: 0, tenants, margin: 0, yieldRate: 0, capRate: null }).total).toBe(0);
    expect(rentQuoteOf({ upkeepToCover: 12, tenants: [], margin: 0, yieldRate: 0, capRate: null })).toMatchObject({ rents: {}, total: 0 });
  });

  test('a year of rent stays under the cap, a share of the rental value, and the gap is the owner\'s monthly loss', () => {
    expect(rentQuoteOf({ upkeepToCover: 40, tenants, margin: 0, yieldRate: 0, capRate: 0.1 })).toEqual({ rents: { a: 5, b: 5, c: 10 }, total: 20, breakEvenTotal: 40, capped: true, monthlyLoss: 20 });
    expect(rentQuoteOf({ upkeepToCover: 40, tenants, margin: 0, yieldRate: 0, capRate: 0.2 })).toMatchObject({ total: 40, capped: false, monthlyLoss: 0 });
  });
});

// Every house pays a rent to the owner each month; what it cannot pay stays a debt, derived from the journal, and is paid when it can.
describe('the rent of a month', () => {
  test('a house pays what it owes as far as its money goes, and the rest is its debt', () => {
    expect(rentOfMonth({ rent: 2, debt: 0, funds: 10 })).toEqual({ due: 2, paid: 2, debtAfter: 0 });
    expect(rentOfMonth({ rent: 2, debt: 0, funds: 0 })).toEqual({ due: 2, paid: 0, debtAfter: 2 });
    expect(rentOfMonth({ rent: 2, debt: 3, funds: 4 })).toEqual({ due: 2, paid: 4, debtAfter: 1 });
  });
});

function settleMonths(months, livedInSince = 0) {
  const journal = [];
  const service = new SettleHouseRents({
    getDaysPerMonth: () => 5,
    getTimeInfo: () => ({ year: 1, monthIndex: 0, month: 'Janvier' }),
    getRentalHouses: async () => ({ ownerId: 'mayor', ownerType: 'House-Mayor', ownerName: 'Fondateurs', tenants: [{ id: 'tenant', type: 'House-Red', name: 'Artisans', livedInSince }] }),
    getRentQuote: async () => ({ rents: { tenant: 2 } }),
    getHousingAidRate: async () => 0,
    // The business of the house rents its premises apart; it holds nothing here, so what it owes is only reported.
    getPremisesRent: async () => 0,
    businessFundsOf: async () => 0,
    getJournalEntries: async () => journal,
    fundsOf: async () => months.shift(),
    recordLedgerEntry: async (line) => {
      journal.push(line);
      return { recorded: true };
    },
  });
  return { service, journal };
}

describe('the settlement of the rents', () => {
  test('a rent the house cannot pay falls due and stays a debt; the next month it pays what it owes, the owner receiving the same amount', async () => {
    const { service, journal } = settleMonths([0, 10]);

    await service.execute({ time: 5, deliveredTime: 4 });
    expect(journal.map((line) => line.type)).toEqual(['info_rent_due']);
    expect(rentDebtsOf(journal).get('tenant')).toBe(2);

    await service.execute({ time: 10, deliveredTime: 9 });
    const paid = journal.find((line) => line.type === 'rent_paid');
    const received = journal.find((line) => line.type === 'rent_received');
    expect(paid).toMatchObject({ amount: 4, accountBuildingId: 'tenant', accountKind: 'particulier', counterpartyBuildingId: 'mayor' });
    expect(received).toMatchObject({ amount: 4, accountBuildingId: 'mayor', accountKind: 'entreprise:sci', counterpartyBuildingId: 'tenant' });
    expect(rentDebtsOf(journal).get('tenant')).toBe(0);
  });

  test('a household that moved in during the month owes its first rent for the next one', async () => {
    const { service, journal } = settleMonths([10], 3);
    await service.execute({ time: 5, deliveredTime: 4 });
    expect(journal).toEqual([]);
    await service.execute({ time: 10, deliveredTime: 9 });
    expect(journal.find((line) => line.type === 'rent_paid')).toMatchObject({ amount: 2 });
  });

  test('with no owner, no rent falls due', async () => {
    const journal = [];
    const service = new SettleHouseRents({
      getTimeInfo: () => ({ year: 1, monthIndex: 0, month: 'Janvier' }),
      getRentalHouses: async () => null,
      getRentQuote: async () => ({ rents: { tenant: 2 } }),
      getJournalEntries: async () => journal,
      fundsOf: async () => 10,
      recordLedgerEntry: async (line) => journal.push(line),
    });
    await service.execute({ time: 5, deliveredTime: 4 });
    expect(journal).toEqual([]);
  });
});

describe('what the owner lives on', () => {
  const tenants = [{ id: 'a', rentalValue: 600 }, { id: 'b', rentalValue: 1200 }];

  test('a share of the rental value is asked on top of the costs, and the rent control caps both', () => {
    expect(rentQuoteOf({ upkeepToCover: 0, tenants, margin: 0, yieldRate: 0.08, capRate: null })).toEqual({ rents: { a: 4, b: 8 }, total: 12, breakEvenTotal: 0, capped: false, monthlyLoss: 0 });
    expect(rentQuoteOf({ upkeepToCover: 3, tenants, margin: 0, yieldRate: 0.08, capRate: 0.04 })).toMatchObject({ rents: { a: 2, b: 4 }, capped: true, monthlyLoss: 0 });
  });
});
