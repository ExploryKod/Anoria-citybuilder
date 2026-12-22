import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { newestFirst } from '../helpers/journalOrder.js';
import { RecordLedgerEntry } from '../../src/contexts/accounting/application/commands/journal/RecordLedgerEntry.js';
import { BankCompanyCredit } from '../../src/contexts/accounting/application/services/BankCompanyCredit.js';
import { BankRefinancing } from '../../src/contexts/accounting/application/services/BankRefinancing.js';
import { RecordHouseholdDeposit } from '../../src/contexts/accounting/application/services/RecordHouseholdDeposit.js';
import { RecordHouseholdWithdrawal } from '../../src/contexts/accounting/application/services/RecordHouseholdWithdrawal.js';
import { SettleBankDepositInterest } from '../../src/contexts/accounting/application/services/SettleBankDepositInterest.js';
import { SettleCompanyAid } from '../../src/contexts/accounting/application/services/SettleCompanyAid.js';
import { SettleHouseholdSavings } from '../../src/contexts/accounting/application/services/SettleHouseholdSavings.js';
import { depositBalanceOf, depositInterestsOf } from '../../src/contexts/accounting/domain/policies/DepositBalancePolicy.js';
import { entryLegsOf, isEcriture, cashChangeOfLegs } from '../../src/contexts/accounting/domain/policies/EntryLegsPolicy.js';
import { accountKeyOf, centralBankAccountOf } from '../../src/contexts/accounting/domain/policies/AccountKeyPolicy.js';
import { savingsRateOf } from '../../src/contexts/accounting/domain/policies/LoanRatePolicy.js';
import { LegsFold } from '../../src/contexts/accounting/domain/policies/LegsFold.js';

/**
 * Drawn months of a bank, its central bank, the households' savings and the companies the city helped, run by the JS services, for the Rust core to run again
 * (`anoria-rs/anoria-core/tests/bank.rs`). BANK_OUT=<file> writes them.
 */
const file = process.env.BANK_OUT;

function seeded(seed) {
  let state = seed;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return (state - 1) / 2147483646;
  };
  return { next, below: (count) => Math.floor(next() * count) };
}

const HOUSES = ['h01', 'h02', 'h03', 'h04', 'h05'];
const COMPANIES = ['c01', 'c02', 'c03', 'c04'];
const BANK = 'bk';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/;

(file ? describe : describe.skip)('the month of the bank', () => {
  test('writes what drawn months settle', async () => {
    const draw = seeded(41);
    const cents = (most) => (draw.below(most * 100) + 1) / 100;
    const pick = (list) => list[draw.below(list.length)];
    const lines = [];
    const keys = new Set();
    const fold = new LegsFold();
    const getTimeInfo = (turn) => ({ year: Math.floor(turn / 360), monthIndex: Math.floor(turn / 30) % 12, month: `mois ${Math.floor(turn / 30) % 12}` });
    const port = {
      hasBusinessKey: async (key) => keys.has(key),
      appendEntry: async (row) => {
        if (row.businessKey && keys.has(row.businessKey)) return { skipped: true };
        const legs = isEcriture(row.type) ? entryLegsOf(row).legs : null;
        if (row.businessKey) keys.add(row.businessKey);
        const line = { ...row, hamletId: 'h1', legs };
        lines.push(line);
        fold.add(line);
        return { skipped: false };
      },
    };
    const cashOf = (accountKey) => lines.filter((line) => line.legs && accountKeyOf(line) === accountKey).reduce((sum, line) => sum + cashChangeOfLegs(line.legs), 0);
    const record = new RecordLedgerEntry(port, { getTimeInfo }, async () => cashOf(null), () => 'h1');
    const recordLedgerEntry = (params) => record.execute(params);
    const names = new Map([...HOUSES, ...COMPANIES, BANK].map((id) => [id, `Bâtiment ${id}`]));
    const central = centralBankAccountOf('h1');

    const months = [];
    for (let index = 0; index < 72; index += 1) {
      const time = (index + 1) * 30;
      const bank = index < 5 || index === 30 ? null : BANK;
      const rates = {
        rate: pick([0, 0.05, 0.14, 0.3]), reserveRatio: pick([0, 0.1, 0.35, 0.8]), refinancingAvailable: draw.below(4) !== 0, frozen: draw.below(8) === 0,
        payoutRate: pick([0, 0.3, 0.55, 1]),
      };

      // What happened since the last month.
      const events = [];
      const send = async (type, params) => {
        const event = { type, amount: cents(100), description: `${type} ${index}`, ...params };
        await recordLedgerEntry({ turn: time, ...event });
        events.push(event);
      };
      if (index === 0 || draw.below(10) === 0) await send('capital_funds', { amount: cents(3000) });
      if (draw.below(5) === 0) await send('maintenance', { amount: cents(200) });
      for (const id of COMPANIES) {
        if (draw.below(2) === 0) await send('producer_revenue', { accountBuildingId: id });
        // Every so often a company is emptied: it then owes its interest.
        const held = cashOf(id);
        if (held > 0 && draw.below(4) === 0) await send('maintenance', { accountBuildingId: id, amount: held / 100, businessKey: `m:${id}:${index}` });
      }
      for (const id of HOUSES) {
        const personal = { accountBuildingId: id, accountKind: 'particulier' };
        if (draw.below(3) !== 0) await send('household_wage', { ...personal, amount: cents(300) });
        if (draw.below(2) === 0) await send('service_purchase', { ...personal, amount: cents(150) });
        if (draw.below(12) === 0) await send('od_payable_premises_rent', { ...personal, counterpartyBuildingId: 'c01' });
        if (draw.below(8) === 0) await send('premises_rent_debt_paid', { ...personal, counterpartyBuildingId: 'c01' });
        if (bank && draw.below(25) === 0) await send('od_deposit_lost', { ...personal, counterpartyBuildingId: bank, amount: 1 });
      }
      if (bank && draw.below(4) === 0) await send('producer_revenue', { accountBuildingId: bank, amount: cents(60) });
      // Loans of the bank: what it can pledge.
      if (bank && draw.below(5) === 0) await send('loan_capital_lent', { accountBuildingId: bank, amount: cents(6000) });
      // And now and then it is repaid: its reserves come back.
      if (bank && draw.below(12) === 0) await send('loan_repayment_received', { accountBuildingId: bank, amount: cents(6000) });
      const aided = pick(COMPANIES);
      if (draw.below(4) === 0) {
        await send('aid_loan_received', { accountBuildingId: aided, loan: { interestRate: pick([0, 0.04, 0.12]), interestStartsAfterMonths: draw.below(6) } });
      }
      if (draw.below(5) === 0) await send('company_capital_received', { accountBuildingId: aided });
      if (draw.below(6) === 0) await send('shareholder_capital_received', { accountBuildingId: aided, shares: cents(80) });
      if (draw.below(10) === 0) await send('stake_sold', { counterpartyBuildingId: aided, shares: cents(20) });
      if (draw.below(2) === 0) await send('stake_bought',{ accountBuildingId: pick(HOUSES), accountKind: 'particulier', counterpartyBuildingId: aided, shares: cents(20) });
      if (draw.below(30) === 0) await send('od_aid_loan_abandoned', { accountBuildingId: aided, amount: cents(30) });

      const common = { requireActiveHamletId: () => 'h1', getTimeInfo, recordLedgerEntry, getLegsFold: async () => fold, findBankBuildingId: async () => bank };
      const refinancing = new BankRefinancing({
        ...common,
        findCentralBankId: async () => central,
        getPolicyRateStatus: async () => rates,
        getCapitalStatus: async () => ({ status: rates.frozen ? 'frozen' : 'sound' }),
      });
      const needs = new Map(COMPANIES.map((id) => [id, cents(80)]));
      const companies = [...COMPANIES, BANK].map((buildingId) => ({ buildingId, name: names.get(buildingId) }));
      const credit = new BankCompanyCredit({
        ...common,
        coverBankShortfall: (params) => refinancing.coverShortfall(params),
        getPolicyRateStatus: async () => rates,
        monthlyNeedOf: async (id) => needs.get(id),
        listCompanies: async () => companies,
        cashOf: async (id) => cashOf(id) / 100,
      });
      const lends = [];
      for (const id of COMPANIES) {
        if (draw.below(3) !== 0) continue;
        const shortfall = draw.below(20000);
        lends.push({ company: id, shortfall, need: needs.get(id), borrowed: await credit.lend({ time, companyId: id, shortfall }) });
      }

      await new SettleBankDepositInterest({
        getTimeInfo, recordLedgerEntry,
        listBuildings: async () => [...names.keys()].map((id) => ({ id, type: id })),
        listDepositInterests: async (year, annualRate) => depositInterestsOf(newestFirst(lines), { year, annualRate }),
        getDepositBalance: async (houseId, bankId) => depositBalanceOf(lines, houseId, bankId),
        getDepositInterestRate: async () => savingsRateOf(rates.rate),
        getBuildingDisplayName: (type) => names.get(type),
      }).execute({ time, deliveredTime: time - 1 });
      await credit.settleMonth({ time });
      await new SettleCompanyAid({
        ...common,
        listCompanies: async () => companies,
        getJournalEntries: async () => newestFirst(lines),
        companyFundsOf: async (id) => cashOf(id) / 100,
        getCompanyAidPolicy: async () => ({ dividendPayoutRate: rates.payoutRate }),
      }).execute({ time });

      const deposit = new RecordHouseholdDeposit({ recordLedgerEntry, fundsOf: async (id) => cashOf(`${id}/particulier`) / 100 });
      const withdrawal = new RecordHouseholdWithdrawal({ recordLedgerEntry, depositBalanceOf: async (houseId, bankId) => depositBalanceOf(lines, houseId, bankId) });
      await new SettleHouseholdSavings({
        ...common,
        listHouseholds: async () => HOUSES.map((houseId) => ({ houseId })),
        getSavingsRate: async () => savingsRateOf(rates.rate),
        cashOf: async (id) => cashOf(`${id}/particulier`) / 100,
        getJournalEntries: async () => newestFirst(lines),
        recordDeposit: (params) => deposit.execute(params),
        recordWithdrawal: (params) => withdrawal.execute(params),
      }).execute({ time });
      await refinancing.settleMonth({ time });

      months.push({
        written: { turn: time, ...getTimeInfo(time) }, delivered: { turn: time - 1, ...getTimeInfo(time - 1) }, events, bank, rates, lends, lineCount: lines.length,
      });
    }

    // The JS draws a random id for the two lines of a flow: the Rust core names it by the turn and the place of the first line.
    const flows = new Map();
    lines.forEach((line, at) => {
      if (!UUID.test(line.transactionId ?? '')) return;
      if (!flows.has(line.transactionId)) flows.set(line.transactionId, `${line.turn}#${at}`);
      line.transactionId = flows.get(line.transactionId);
    });

    // The drawn months must reach every branch they are meant to compare.
    const reached = new Set(lines.map((line) => line.type));
    for (const type of [
      'aid_interest_paid', 'aid_loan_repaid', 'state_dividend_paid', 'private_dividend_paid', 'deposit', 'withdrawal', 'od_deposit_interest_credited',
      'bank_credit_received', 'bank_credit_interest_paid', 'od_bank_credit_interest_capitalised', 'bank_credit_repaid', 'refinancing_received', 'marginal_received',
      'refinancing_interest_paid', 'od_refinancing_interest_capitalised', 'od_marginal_interest_capitalised', 'marginal_repaid', 'refinancing_repaid',
      'od_reserves_interest_received', 'deposit_guarantee_premium', 'central_bank_profit_received', 'od_treasury_founding', 'od_treasury_inflow', 'od_treasury_outflow',
      'od_bank_cash_to_reserves', 'od_bank_reserves_to_cash', 'od_deposits_up', 'od_deposits_down', 'od_reserves_held_up', 'od_reserves_held_down',
      'od_foreign_reserves_in', 'od_foreign_reserves_out',
    ]) {
      expect([type, reached.has(type)]).toEqual([type, true]);
    }

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ months, lines }));
  });
});
