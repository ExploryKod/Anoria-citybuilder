/**
 * Behavior tests — the city ledger (livret) is read from the fold of the journal's legs: the money that moved the city's cash in a year, by M57 account.
 */

import { describe, test, expect } from '@jest/globals';
import { cityLedgerYearLinesFromCashFlows } from '../../../src/contexts/accounting/domain/policies/CityLedgerLineMappingPolicy.js';
import { financialStatusMessageForCityLedger } from '../../../src/contexts/accounting/domain/policies/CityLedgerFinancialStatusPolicy.js';
import { createEmptyCityLedgerYearLines } from '../../../src/contexts/accounting/domain/value-objects/CityLedgerYearLines.js';
import { GetCityLedgerYearComparison } from '../../../src/contexts/accounting/application/queries/city-ledger/GetCityLedgerYearComparison.js';
import { GetTreasuryBalance } from '../../../src/contexts/accounting/application/queries/treasury/GetTreasuryBalance.js';
import { LegsFold } from '../../../src/contexts/accounting/domain/policies/LegsFold.js';
import { buildYearClosingLine } from '../../../src/contexts/accounting/domain/policies/YearClosingPolicy.js';
import { booked } from '../../helpers/booked.js';

/** What moved the city's cash, by account, in centimes: the shape the fold gives. */
const flowsOf = (flows) => new Map(Object.entries(flows));

const line = (hamletId, year, type, amount) => booked({ hamletId, year, month: 1, turn: year * 12, type, amount, accountBuildingId: null });

/** The ports over a fold built from journal lines: the repository gives the fold, the treasury the cash of the same scope. */
function portsOf(lines, currentYear) {
  const fold = new LegsFold();
  for (const entry of lines) fold.add(entry);
  return {
    journal: { getLegsFold: async () => fold },
    treasury: {
      // The city is a State: its money is its account at its central bank (515).
      cashOf: async ({ hamletId = null, untilYear = null } = {}) => fold.balanceOf('515', { hamletId, accountKey: null, untilYear }) / 100,
    },
    time: { getTimeInfo: () => ({ year: currentYear }), currentTurn: () => currentYear * 12 },
  };
}

describe('Accounting — city ledger', () => {
  describe('CityLedgerLineMappingPolicy', () => {
    test('aggregates what moved the city\'s cash, by M57 account, into the lines of the ledger', () => {
      const flows = flowsOf({
        1021: { in: 20000, out: 0 },
        73111: { in: 5000, out: 0 },
        7348: { in: 1500, out: 0 },
        2131: { in: 0, out: 3000 },
        607: { in: 0, out: 500 },
        6156: { in: 0, out: 1000 },
      });

      const lines = cityLedgerYearLinesFromCashFlows(1, flows, { balanceForYear: 220, previousNetFlow: 0 });

      expect(lines.initialFunds).toBe(200);
      expect(lines.incomeTax).toBe(50);
      expect(lines.exports).toBe(15);
      expect(lines.totalIncome).toBe(265);
      expect(lines.construction).toBe(30);
      expect(lines.imports).toBe(5);
      expect(lines.maintenance).toBe(10);
      expect(lines.totalExpenses).toBe(45);
      expect(lines.balance).toBe(220);
    });

    test('the contributions come in on the health fund (431); the sickness allowance goes out of it, the unemployment benefit out of the unemployment fund (4378)', () => {
      const flows = flowsOf({ 73111: { in: 5000, out: 0 }, 6411: { in: 0, out: 10000 }, 431: { in: 2000, out: 1500 }, 4378: { in: 0, out: 4000 } });

      const lines = cityLedgerYearLinesFromCashFlows(1, flows, { balanceForYear: 10, previousNetFlow: 0 });

      expect(lines.salary).toBe(100);
      expect(lines.socialContributions).toBe(20);
      expect(lines.sicknessBenefit).toBe(15);
      expect(lines.unemploymentBenefit).toBe(40);
      expect(lines.totalExpenses).toBe(155);
    });

    // Regression: the city giving back an income-tax advance leaves its treasury; the ledger shows it as a smaller income tax, so its totals agree with the treasury.
    test('an income tax refund reduces the income tax line, and a construction refund the constructions, so the ledger agrees with the treasury', () => {
      const flows = flowsOf({ 738: { in: 10000, out: 0 }, 7398: { in: 0, out: 2000 }, 2131: { in: 500, out: 3000 } });

      const lines = cityLedgerYearLinesFromCashFlows(1, flows, { balanceForYear: 80, previousNetFlow: 0 });

      expect(lines.payrollTax).toBe(80);
      expect(lines.totalIncome).toBe(80);
      expect(lines.construction).toBe(25);
    });

    test('money that moved against an account no line of the ledger takes is an error, never left out', () => {
      expect(() => cityLedgerYearLinesFromCashFlows(1, flowsOf({ 9999: { in: 100, out: 0 } }), { balanceForYear: 0, previousNetFlow: 0 })).toThrow(/9999/);
    });
  });

  describe('CityLedgerFinancialStatusPolicy', () => {
    test('financial status message from year line balances', () => {
      const thisYear = { ...createEmptyCityLedgerYearLines(1), balance: 100 };
      const lastYear = { ...createEmptyCityLedgerYearLines(0), balance: 50 };

      expect(financialStatusMessageForCityLedger(thisYear, lastYear).type).toBe('success');
    });
  });

  describe('GetCityLedgerYearComparison', () => {
    test('assembles the comparison from the fold: the lines of each year, its cash, the result carried from the year before', async () => {
      const { journal, treasury, time } = portsOf(
        [line('h1', 0, 'capital_funds', 475), line('h1', 1, 'housing_tax', 10), line('h1', 2, 'housing_tax', 25)],
        2
      );

      const result = await new GetCityLedgerYearComparison(journal, treasury, time).execute();

      expect(result.thisYear.balance).toBe(510);
      expect(result.thisYear.incomeTax).toBe(25);
      expect(result.lastYear.incomeTax).toBe(10);
      expect(result.lastYear.balance).toBe(485);
      expect(result.thisYear.carryForwardIncome).toBe(10);
      expect(result.debt).toBe(0);
    });

    // Regression: the capital of a cooperative (261) read as a construction, and the aid to the rents (65741) as the upkeep of the houses. Before and after a purge.
    test('payments that share an account are shown under their own name, and still add up to the cash', async () => {
      const paid = [['construction', 30], ['company_capital_paid', 4], ['subsidy_housing', 12], ['housing_aid', 7], ['wage_guarantee', 5]].map(([type, amount]) => line('h1', 0, type, amount));
      paid.push(booked({ ...paid[0], amount: 10, legs: [{ account: '261', debit: 1000, credit: 0 }, { account: '515', debit: 0, credit: 1000 }] }));
      const closed = buildYearClosingLine({ year: 0, hamletId: 'h1', accountBuildingId: null, accountKind: null, lines: paid, getTimeInfo: () => ({ monthIndex: 0 }) });
      for (const lines of [paid, [closed]]) {
        const { journal, treasury, time } = portsOf(lines, 0);
        const { thisYear } = await new GetCityLedgerYearComparison(journal, treasury, time).execute();
        expect(thisYear).toMatchObject({ construction: 40, companyFunding: 4, housingSubsidy: 12, housingAid: 7, guarantees: 5, totalExpenses: 68, balance: -68 });
      }
    });

    test('debt on comparison when the cash is negative', async () => {
      const { journal, treasury, time } = portsOf([line('h1', 0, 'construction', 50)], 0);

      const result = await new GetCityLedgerYearComparison(journal, treasury, time).execute();

      expect(result.debt).toBe(50);
    });

    test('each hamlet shows only its own lines and cash; hamlets add up to the whole city', async () => {
      const { journal, treasury, time } = portsOf(
        [line('h1', 0, 'housing_tax', 100), line('h1', 0, 'construction', 30), line('h2', 0, 'housing_tax', 40), line('h2', 0, 'maintenance', 10)],
        0
      );
      const query = new GetCityLedgerYearComparison(journal, treasury, time);

      const h1 = await query.execute({ hamletId: 'h1' });
      const h2 = await query.execute({ hamletId: 'h2' });
      const city = await query.execute();

      expect(h1.thisYear.incomeTax).toBe(100);
      expect(h1.thisYear.construction).toBe(30);
      expect(h1.thisYear.balance).toBe(70);
      expect(h2.thisYear.incomeTax).toBe(40);
      expect(h2.thisYear.maintenance).toBe(10);
      expect(h2.thisYear.balance).toBe(30);

      for (const field of ['incomeTax', 'construction', 'maintenance', 'totalIncome', 'totalExpenses', 'netFlow']) {
        expect(h1.thisYear[field] + h2.thisYear[field]).toBe(city.thisYear[field]);
      }
      expect(h1.thisYear.balance + h2.thisYear.balance).toBe(city.thisYear.balance);
    });
  });

  describe('GetTreasuryBalance', () => {
    test('returns the cash of the fold', async () => {
      const query = new GetTreasuryBalance({ cashOf: async () => 1234 });
      expect(await query.execute()).toBe(1234);
    });
  });
});
