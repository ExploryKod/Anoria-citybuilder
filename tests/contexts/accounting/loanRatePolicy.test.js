import { describe, test, expect } from '@jest/globals';
import { ratingMeasuresOf, sovereignRatingOf } from '../../../src/contexts/accounting/domain/policies/SovereignRatingPolicy.js';
import { benefactorOf } from '../../../src/contexts/accounting/domain/policies/BenefactorGiftPolicy.js';
import {
  capitalStatusOf,
  computeLoanRate,
  computeLoanInterestAmount,
  householdSavingsMoveOf,
  loanInstallmentOf,
  loanScheduleOf,
  policyRateStatusOf,
  savingsRateOf,
} from '../../../src/contexts/accounting/domain/policies/LoanRatePolicy.js';

// The rates of money all follow the policy rate in force, all per year (BankCatalog.js).
describe('the policy rate and the rates it gives', () => {
  test('the player\'s levers are in force only while a central bank stands with all its posts filled; otherwise the defaults are', () => {
    const status = (centralBanks) => policyRateStatusOf({ setRate: 0.05, defaultRate: 0.14, setReserveRatio: 0.5, defaultReserveRatio: 0.2, centralBanks });
    expect(status([])).toMatchObject({ available: false, rate: 0.14, reserveRatio: 0.2, reasons: ['noCentralBank'] });
    expect(status([{ named: 1, posts: 2 }])).toMatchObject({ available: false, rate: 0.14, reserveRatio: 0.2, reasons: ['notStaffed'] });
    expect(status([{ named: 2, posts: 2 }])).toMatchObject({ available: true, rate: 0.05, reserveRatio: 0.5, reasons: [] });
  });

  test('the savings rate is under the policy rate, never below zero; a loan\'s is above it, more for a worse rating', () => {
    expect(savingsRateOf(0.14)).toBeCloseTo(0.12);
    expect(savingsRateOf(0.01)).toBe(0);
    expect(computeLoanRate({ loanType: 'bank', ratingSpread: 0, policyRate: 0.14 })).toBeCloseTo(0.20);
    expect(computeLoanRate({ loanType: 'bank', ratingSpread: 0.1, policyRate: 0.14 })).toBeCloseTo(0.30);
    expect(() => computeLoanRate({ loanType: 'mortgage', ratingSpread: 0, policyRate: 0.14 })).toThrow();
  });

  const contract = (amount, yearlyRate, duration) => {
    const interest = computeLoanInterestAmount({ amount, yearlyRate, durationTurns: duration, turnsPerYear: 60 });
    return { id: 'l', total: amount + interest, interest, interestRate: yearlyRate, turnsPerYear: 60, lateSurchargeRate: 0.03, duration, amount, remainingTurns: duration, arrearsInterest: 0 };
  };

  test('a loan is repaid by a constant installment, its interest on the capital still owed', () => {
    const loan = contract(1000, 0.12, 60);
    const rows = loanScheduleOf(loan);
    expect(rows[0].interest).toBe(2);
    expect(rows.at(-1).balance).toBe(0);
    // The installment is the same at the start and in the middle (to the centime): the interest falls, the capital repaid grows.
    expect(rows[30].interest + rows[30].principal).toBeCloseTo(rows[0].interest + rows[0].principal, 2);
    expect(rows[30].interest).toBeLessThan(rows[0].interest);
    // A small loan over years still repays something every turn.
    expect(loanScheduleOf(contract(100, 0.25, 300)).every((row) => row.interest + row.principal > 0)).toBe(true);
  });

  // Regression: a loan unpaid until its schedule ran out left the list, and its debt was never claimed again.
  test('what is overdue stays owed past the schedule, with late interest', () => {
    const due = loanInstallmentOf({ ...contract(600, 0.12, 30), remainingTurns: 0, arrearsInterest: 12 });
    expect(due.arrearsPrincipal).toBe(600);
    expect(due.arrearsInterest).toBe(12);
    // 600 at 12 % a year over a 60-turn year, plus 3 points on the 612 overdue.
    expect(due.interest).toBe(1.51);
  });
});

// How the policy rate reaches the households: they keep a month to live on, and save a share of the rest that grows with what the savings pay.
describe('what a household does with its money', () => {
  const household = { income: 10000, spending: 8000, savings: 0 };

  test('it keeps a month of what it lives on, and saves more of the rest when the savings pay more', () => {
    // 300 in cash, a buffer of 100 (its income): 200 above it, of which 20 % + 2 × the rate.
    expect(householdSavingsMoveOf({ ...household, cash: 30000, savingsRate: 0 })).toEqual({ deposit: 4000, withdraw: 0 });
    expect(householdSavingsMoveOf({ ...household, cash: 30000, savingsRate: 0.12 })).toEqual({ deposit: 8800, withdraw: 0 });
    // A household with no income keeps what it spent the month before.
    expect(householdSavingsMoveOf({ income: 0, spending: 8000, savings: 0, cash: 8000, savingsRate: 0.12 })).toEqual({ deposit: 0, withdraw: 0 });
  });

  test('short of its buffer, it draws what it lacks on its savings, as far as they go', () => {
    expect(householdSavingsMoveOf({ ...household, cash: 4050, savings: 100000, savingsRate: 0.12 })).toEqual({ deposit: 0, withdraw: 6000 });
    expect(householdSavingsMoveOf({ ...household, cash: 0, savings: 2550, savingsRate: 0.12 })).toEqual({ deposit: 0, withdraw: 2500 });
  });
});

describe('the supervisor reads the bank\'s capital against its loans', () => {
  test('sound, warned, lending frozen, insolvent: well before the equity is below nothing', () => {
    expect(capitalStatusOf({ equity: 150, loans: 1000 }).status).toBe('sound');
    expect(capitalStatusOf({ equity: 100, loans: 1000 }).status).toBe('warning');
    expect(capitalStatusOf({ equity: 50, loans: 1000 }).status).toBe('frozen');
    expect(capitalStatusOf({ equity: -1, loans: 1000 }).status).toBe('insolvent');
    expect(capitalStatusOf({ equity: 0, loans: 0 })).toEqual({ status: 'sound', ratio: null });
  });
});

describe('the partner city that offers the gift', () => {
  test('only a city with no money left is offered one, by the first partner in the catalog\'s order', () => {
    const benefactors = ['olivea', 'silvania', 'briga'];
    expect(benefactorOf({ funds: 50, borrowingOpen: false, partnerIds: ['olivea'], benefactors })).toBeNull();
    expect(benefactorOf({ funds: 0, borrowingOpen: false, partnerIds: [], benefactors })).toBeNull();
    expect(benefactorOf({ funds: 0, borrowingOpen: false, partnerIds: ['briga', 'silvania'], benefactors })).toBe('silvania');
    // A State that can still borrow is not rescued from abroad.
    expect(benefactorOf({ funds: 0, borrowingOpen: true, partnerIds: ['olivea'], benefactors })).toBeNull();
  });
});

describe('the gift is offered only in the first years', () => {
  test('a city out of money is offered nothing once the first years are over', async () => {
    const { BenefactorGift } = await import('../../../src/contexts/accounting/application/services/BenefactorGift.js');
    const saved = [];
    const gift = (year) => new BenefactorGift({
      repository: { get: async () => null, save: async (row) => saved.push(row) },
      cityFunds: async () => 0,
      borrowingOpen: async () => false,
      catalog: { amount: 100, firstYears: 5, benefactors: ['olivea'] },
      getTimeInfo: () => ({ year }),
      cityName: () => 'Olivea',
    });
    expect(await gift(4).offerIfDue({ time: 1, partnerIds: ['olivea'] })).toEqual({ cityId: 'olivea', cityName: 'Olivea', amount: 100 });
    expect(await gift(5).offerIfDue({ time: 1, partnerIds: ['olivea'] })).toBeNull();
    expect(saved).toHaveLength(1);
  });
});

describe('the credit rating of a State', () => {
  const totals = (rows) => new Map(Object.entries(rows).map(([account, [debit, credit]]) => [account, { debit, credit }]));
  const loan = { id: 'l', total: 1010, interest: 10, interestRate: 0.02, turnsPerYear: 60, lateSurchargeRate: 0.03, duration: 60, amount: 1000, remainingTurns: 60, arrearsInterest: 0 };
  const rate = (review, loans = []) => sovereignRatingOf(ratingMeasuresOf({ review, today: { cityTotals: new Map(), loans }, turnsPerYear: 60 })).grade;

  test('a new city starts at BBB; a loan past its term and unpaid is a default', () => {
    expect(rate(null)).toBe('BBB');
    expect(rate(null, [{ ...loan, remainingTurns: 0 }])).toBe('D');
  });

  test('a city that holds more than it owes is rated above one that owes more than it produces', () => {
    const review = (cash, expenses, gdp) => ({
      cityTotals: totals({ 515: [cash * 100, 0] }),
      yearTotals: totals({ 73111: [0, 1000000], 6411: [expenses * 100, 0] }),
      loans: [{ ...loan, lenderBuildingId: 'bank' }],
      gdp,
    });
    expect(rate(review(5000, 9000, 4000))).toBe('AAA');
    expect(rate(review(0, 12000, 500))).toBe('CCC');
  });
});

describe('a loan from a partner city', () => {
  test('its rate is the external loan\'s, plus what the rating and its lender ask', () => {
    expect(computeLoanRate({ loanType: 'external', ratingSpread: 0, policyRate: 0.1 })).toBeCloseTo(0.17);
    expect(computeLoanRate({ loanType: 'external', ratingSpread: 0.03, policyRate: 0.1, lenderSpread: 0.03 })).toBeCloseTo(0.23);
  });
});
