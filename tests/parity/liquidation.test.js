import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { newestFirst } from '../helpers/journalOrder.js';
import { RecordLedgerEntry } from '../../src/contexts/accounting/application/commands/journal/RecordLedgerEntry.js';
import { BankRefinancing } from '../../src/contexts/accounting/application/services/BankRefinancing.js';
import { InjectCompanyAid } from '../../src/contexts/accounting/application/services/InjectCompanyAid.js';
import { LiquidateDemolishedBuilding } from '../../src/contexts/accounting/application/services/LiquidateDemolishedBuilding.js';
import { SellCityStake } from '../../src/contexts/accounting/application/services/SellCityStake.js';
import { RecordHouseholdWithdrawal } from '../../src/contexts/accounting/application/services/RecordHouseholdWithdrawal.js';
import { SettleStateArrears } from '../../src/contexts/accounting/application/services/SettleStateArrears.js';
import { buildingFinanceFigures, incomeStatementOf } from '../../src/contexts/accounting/domain/policies/BuildingFinancePolicy.js';
import { sharesHeldIn, aidEntriesOf } from '../../src/contexts/accounting/domain/policies/CompanyAidLedgerPolicy.js';
import { entryLegsOf, isEcriture, cashChangeOfLegs } from '../../src/contexts/accounting/domain/policies/EntryLegsPolicy.js';
import { accountKeyOf, centralBankAccountOf } from '../../src/contexts/accounting/domain/policies/AccountKeyPolicy.js';
import { depositBalanceOf } from '../../src/contexts/accounting/domain/policies/DepositBalancePolicy.js';
import { deriveLoanPortfolio } from '../../src/contexts/accounting/domain/policies/TreasuryFromJournalPolicy.js';
import { LegsFold } from '../../src/contexts/accounting/domain/policies/LegsFold.js';
import { getBuildingDefinition } from '../../src/shared/building-catalog/buildingCatalog.js';

/**
 * Drawn books of a small town, on which the JS services pay the State's arrears, put money into a company, sell a stake, demolish a building and read a year's
 * statements, for the Rust core to do the same (`anoria-rs/anoria-core/tests/liquidation.rs`). LIQUIDATION_OUT=<file> writes them.
 */
const file = process.env.LIQUIDATION_OUT;

function seeded(seed) {
  let state = seed;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return (state - 1) / 2147483646;
  };
  return { next, below: (count) => Math.floor(next() * count) };
}

const TYPES = { c01: 'Farm-Wheat', c02: 'Mine', bk: 'Bank', h01: 'House-Blue', h02: 'House-Red', own: 'House-Mayor' };
const COMPANIES = ['c01', 'c02', 'bk'];
const HOUSES = ['h01', 'h02'];
const ACCOUNTS = {
  c01: [{ accountKind: null, stockNature: 'merchandise' }],
  c02: [{ accountKind: null, stockNature: null }],
  bk: [{ accountKind: null, stockNature: null }],
  h01: [{ accountKind: 'entreprise:shop', stockNature: 'production' }],
  h02: [],
  own: [],
};

(file ? describe : describe.skip)('arrears, aid, stakes, liquidation and statements', () => {
  test('writes what drawn books give', async () => {
    const draw = seeded(77);
    const cents = (most) => (draw.below(most * 100) + 1) / 100;
    const pick = (list) => list[draw.below(list.length)];
    const names = Object.fromEntries(Object.entries(TYPES).map(([id, type]) => [id, getBuildingDefinition(type).displayName]));
    const central = centralBankAccountOf('h1');
    const reached = new Set();
    const cases = [];

    for (let number = 0; number < 300; number += 1) {
      const turn = 360 + draw.below(12) * 30;
      const lines = [];
      const keys = new Set();
      const fold = new LegsFold();
      const getTimeInfo = (at) => ({ year: Math.floor(at / 360), monthIndex: Math.floor(at / 30) % 12, month: `mois ${Math.floor(at / 30) % 12}` });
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
      // All of a liquidation's lines, or none.
      const inJournalBatch = async (work) => {
        const held = lines.length;
        try {
          return await work();
        } catch (error) {
          lines.splice(held);
          keys.clear();
          fold.clear();
          for (const line of lines) {
            if (line.businessKey) keys.add(line.businessKey);
            fold.add(line);
          }
          throw error;
        }
      };
      const cashOf = (accountKey) => lines.filter((line) => line.legs && accountKeyOf(line) === accountKey).reduce((sum, line) => sum + cashChangeOfLegs(line.legs), 0);
      const record = new RecordLedgerEntry(port, { getTimeInfo }, async () => cashOf(null), () => 'h1');
      const recordLedgerEntry = (params) => record.execute(params);

      const events = [];
      const send = async (type, params = {}) => {
        const event = { type, amount: cents(100), description: `${type} ${events.length}`, ...params };
        await recordLedgerEntry({ turn, ...event });
        events.push(event);
      };
      const sometimes = async (odds, type, params) => {
        if (draw.below(odds) === 0) await send(type, typeof params === 'function' ? params() : params);
      };
      const of = (id) => ({ accountBuildingId: id });
      const personal = (id) => ({ accountBuildingId: id, accountKind: 'particulier' });
      const shop = { accountBuildingId: 'h01', accountKind: 'entreprise:shop' };

      const bank = draw.below(8) === 0 ? null : 'bk';
      await send('capital_funds', { amount: draw.below(4) === 0 ? cents(20) : cents(2000) });
      for (const id of COMPANIES) {
        await sometimes(1, 'producer_revenue', { ...of(id), amount: cents(300) });
        await sometimes(3, 'maintenance', { ...of(id), businessKey: `m:${id}` });
        await sometimes(3, 'company_capital_received', of(id));
        await sometimes(3, 'shareholder_capital_received', () => ({ ...of(id), shares: cents(80) }));
        await sometimes(4, 'stake_sold', () => ({ counterpartyBuildingId: id, shares: cents(10) }));
        await sometimes(3, 'aid_loan_received', { ...of(id), loan: { interestRate: 0.04, interestStartsAfterMonths: 2 } });
        await sometimes(6, 'aid_loan_repaid', { ...of(id), amount: cents(30) });
        await sometimes(3, 'od_payable_wage', { ...of(id), counterpartyBuildingId: pick(HOUSES) });
        await sometimes(4, 'od_payable_contribution', of(id));
        await sometimes(5, 'od_payable_corporate_tax', of(id));
        await sometimes(4, 'od_payable_premises_rent', { ...of(id), counterpartyBuildingId: 'own' });
        await sometimes(4, 'producer_wage', of(id));
        await sometimes(4, 'employer_contribution', of(id));
        await sometimes(4, 'service_sales', of(id));
        await sometimes(5, 'corporate_tax', of(id));
        await sometimes(6, 'od_stock_up_merchandise', of(id));
        if (id !== 'bk' && bank) {
          await sometimes(3, 'bank_credit_received', of(id));
          await sometimes(8, 'bank_credit_interest_paid', of(id));
        }
      }
      // The house's business, and what it owes.
      await sometimes(1, 'producer_revenue', { ...shop, amount: cents(200) });
      await sometimes(3, 'producer_wage', shop);
      await sometimes(4, 'enterprise_participation', shop);
      await sometimes(4, 'od_payable_wage', { ...shop, counterpartyBuildingId: 'h02' });
      await sometimes(5, 'od_payable_premises_rent', { ...shop, counterpartyBuildingId: 'own' });
      await sometimes(6, 'od_stock_up_production', shop);
      for (const id of HOUSES) {
        // A payslip with what it keeps back.
        if (draw.below(2) === 0) {
          const gross = 2000 + draw.below(20000);
          const contribution = draw.below(gross / 10);
          const tax = draw.below(gross / 10);
          await send('household_wage', {
            ...personal(id), amount: gross / 100, counterpartyBuildingId: 'c01',
            legs: [
              { account: '512', debit: gross - contribution - tax, credit: 0 },
              { account: '431', debit: contribution, credit: 0 },
              { account: '4421', debit: tax, credit: 0 },
              { account: '421', debit: 0, credit: gross },
            ].filter((leg) => leg.debit > 0 || leg.credit > 0),
          });
        }
        await sometimes(4, 'household_benefit', personal(id));
        await sometimes(5, 'household_dividend', personal(id));
        await sometimes(5, 'income_tax', personal(id));
        await sometimes(5, 'income_tax_refund', personal(id));
        if (draw.below(2) === 0) {
          // Some savings are beyond the cap the city guarantees.
          const amount = cents(draw.below(4) === 0 ? 2000 : 200);
          await send('deposit', { ...personal(id), amount, counterpartyBuildingId: 'bk' });
          await send('deposit_received', { ...of('bk'), amount, counterpartyBuildingId: id });
        }
      }
      await sometimes(2, 'loan_capital_lent', { ...of('bk'), amount: cents(600) });
      await sometimes(3, 'refinancing_received', { ...of('bk'), amount: cents(200), counterpartyBuildingId: central });
      await sometimes(3, 'marginal_received', { ...of('bk'), amount: cents(200), counterpartyBuildingId: central });
      for (let loan = 0; loan < 2; loan += 1) {
        if (draw.below(3) !== 0) continue;
        const amount = draw.below(400) + 1;
        await send('loan_capital', { amount, loanId: `loan-${loan}`, loan: { id: `loan-${loan}`, lenderBuildingId: pick(['bk', 'bk', null]) ?? undefined, remainingTurns: 10 } });
        if (draw.below(2) === 0) await send('od_loan_interest_due', { amount: draw.below(20) + 1, loanId: `loan-${loan}` });
      }
      for (const kind of ['salary', 'unemployment_benefit', 'sickness_benefit', 'service_subsidy', 'housing_aid']) {
        const creditor = kind === 'housing_aid' ? 'own' : kind === 'service_subsidy' ? pick(['c01', 'c02', 'gone']) : pick(['h01', 'h02', 'gone']);
        await sometimes(3, `od_state_arrears_${kind}`, { counterpartyBuildingId: creditor, amount: cents(150) });
      }

      const demolished = bank ? pick(['c01', 'c02', 'bk', 'bk', 'h01', 'h02', 'own']) : pick(['c01', 'c02', 'h01', 'h02', 'own']);
      const standing = Object.keys(TYPES);
      const common = { requireActiveHamletId: () => 'h1', getTimeInfo, recordLedgerEntry, getJournalEntries: async () => newestFirst(lines), getLegsFold: async () => fold };
      const listBuildings = async () => standing.map((id) => ({ id, type: TYPES[id] }));
      const ops = [];
      // A payment the State cannot make stops the player's action.
      const attempted = async (work) => {
        try {
          return { result: await work() };
        } catch (error) {
          if (!error.message.includes('Trésor')) throw error;
          return { failed: true };
        }
      };

      await new SettleStateArrears({
        ...common, stateCash: async () => cashOf(null), listBuildings, getBuildingDisplayName: (type) => getBuildingDefinition(type).displayName,
      }).execute({ time: turn });
      ops.push({ op: 'arrears', lineCount: lines.length });

      const companyId = pick(COMPANIES);
      const form = pick(['shareholder', 'loan', 'participation']);
      const amount = cents(draw.below(6) === 0 ? 5000 : 200);
      const aided = await attempted(() => new InjectCompanyAid({
        ...common,
        listCompanies: async () => COMPANIES.map((buildingId) => ({ buildingId, name: names[buildingId], x: 0, y: 0 })),
        getCompanyAidPolicy: async () => ({ loanInterestRate: 0.05, interestStartsAfterMonths: 3 }),
      }).execute({ buildingId: companyId, amount, form, time: turn }));
      ops.push({ op: 'aid', companyId, amount, form, failed: aided.failed ?? false, lineCount: lines.length });

      const sold = pick(COMPANIES);
      const held = Math.max(0, sharesHeldIn(aidEntriesOf(lines), sold).city);
      const shares = held > 0 && draw.below(4) !== 0 ? Math.max(0.01, Math.floor(held * draw.next() * 100) / 100) : cents(200);
      const savings = bank ? depositBalanceOf(lines, 'h02', bank) : 0;
      const buyer = draw.below(5) === 0 ? null : savings > 0 && draw.below(2) === 0 ? { id: 'h02', accountKind: 'particulier', bankId: bank } : { id: 'own', accountKind: 'entreprise:rental' };
      if (buyer?.id === 'own' && draw.below(3) !== 0) await send('producer_revenue', { accountBuildingId: 'own', accountKind: 'entreprise:rental', amount: cents(3000) });
      const sale = await new SellCityStake({
        ...common, getLegsFold: async () => fold, isCompany: async () => true,
        listBuyers: async () => (buyer ? [{ ...buyer, money: buyer.bankId ? savings : cashOf(`${buyer.id}/${buyer.accountKind}`) / 100 }] : []),
        // The flow's id is drawn at random in the game: the core's own is written instead.
        recordWithdrawal: (params, flow = `${turn}#${lines.length}`) => new RecordHouseholdWithdrawal({ recordLedgerEntry: (line) => recordLedgerEntry({ ...line, transactionId: flow }), depositBalanceOf: async (house, at) => depositBalanceOf(lines, house, at) }).execute(params),
      }).execute({ buildingId: sold, shares, buyerId: buyer?.id, time: turn });
      // The revenue that gave the buyer its money comes after the aid: it is replayed at that place.
      ops.push({ op: 'sale', companyId: sold, shares, buyer, funded: events.at(-1)?.accountBuildingId === 'own' ? events.at(-1) : null, result: sale.sold ? 'sold' : sale.reason, lineCount: lines.length });

      const stockValue = cents(500);
      const refinancing = new BankRefinancing({
        ...common, findBankBuildingId: async () => bank, findCentralBankId: async () => central,
        getPolicyRateStatus: async () => ({ rate: 0.14, reserveRatio: 0.1, refinancingAvailable: true }), getCapitalStatus: async () => ({ status: 'sound' }),
      });
      const cityLoans = deriveLoanPortfolio(newestFirst(lines)).loans.filter((loan) => loan.lenderBuildingId === demolished).map((loan) => ({ loanId: loan.id, amount: loan.amount, arrearsInterest: loan.arrearsInterest }));
      const liquidated = await attempted(() => new LiquidateDemolishedBuilding({
        ...common, inJournalBatch, listBuildings,
        getAccountsOf: async (id) => ACCOUNTS[id],
        cashOf: async (id, accountKind) => cashOf(accountKey(id, accountKind)) / 100,
        valueStock: async () => [{ value: stockValue }],
        getOwner: async () => ({ id: 'own', businessAccount: 'entreprise:rental' }),
        findBankBuildingId: async () => bank,
        findCentralBankId: async () => central,
        bankBooks: refinancing,
      }).execute({ buildingId: demolished, turn }));
      ops.push({
        op: 'liquidation', building: demolished, accounts: ACCOUNTS[demolished], stockValue, cityLoans, failed: liquidated.failed ?? false,
        abandoned: liquidated.result?.abandoned ?? [], lineCount: lines.length,
      });

      const year = getTimeInfo(turn).year;
      const households = HOUSES.map((houseId) => {
        const figures = buildingFinanceFigures(lines, houseId, { year, accountKind: 'particulier', salesNature: null });
        const income = figures.wagesReceived + figures.publicWageReceived + figures.benefitReceived + figures.participationReceived + figures.dividendReceived - figures.employeeContributionPaid;
        return { houseId, income, withheld: Math.round((figures.incomeTax - figures.incomeTaxRefunded) * 100) / 100 };
      });
      const companies = [...COMPANIES.map((id) => [id, null]), ['h01', 'entreprise:shop']].map(([buildingId, accountKind]) => {
        const statement = incomeStatementOf(lines, buildingId, { year, accountKind, salesNature: 'merchandise' });
        return { buildingId, accountKind, result: statement.results.current, tax: statement.sections.find((section) => section.id === 'profitTax').total };
      });

      for (const line of lines) {
        reached.add(line.type);
        // A city loan's contract is the loan screen's: the core only keeps which loan a line repays.
        if (line.type === 'loan_capital') line.loan = null;
      }
      cases.push({ turn, month: getTimeInfo(turn), bank, events: events.map((event) => (event.type === 'loan_capital' ? { ...event, loan: null } : event)), ops, households, companies, lines });
    }

    // The drawn books must reach every branch they are meant to compare.
    for (const type of [
      'state_arrears_paid_salary', 'od_state_arrears_abandoned_salary', 'service_subsidy_received', 'shareholder_capital_paid', 'aid_loan_paid', 'company_capital_paid',
      'stake_bought', 'od_abandoned_wage', 'wage_guarantee', 'od_bad_debt_premises_rent', 'wage_debt_paid', 'premises_rent_debt_received', 'liquidation_stock_sale',
      'od_stock_down_merchandise', 'loan_repayment', 'od_bank_credit_abandoned', 'bank_credit_repaid', 'od_sight_deposits_released', 'withdrawal', 'deposit_guarantee',
      'od_deposit_lost', 'marginal_repaid', 'od_marginal_abandoned', 'od_refinancing_abandoned', 'aid_loan_repayment_received', 'od_aid_loan_loss',
      'state_arrears_paid_housing_aid', 'od_stake_gain', 'od_stake_loss', 'od_stake_left', 'od_stake_returned', 'liquidation_surplus_received', 'od_holding_written_off', 'od_reserves_overdraft_abandoned',
    ]) {
      expect([type, reached.has(type)]).toEqual([type, true]);
    }
    expect(cases.some((book) => book.ops.some((op) => op.failed))).toBe(true);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ names, cases }));
  });
});

/** @returns {string} the account key of a building's account */
function accountKey(buildingId, accountKind) {
  return accountKeyOf({ accountBuildingId: buildingId, accountKind });
}
