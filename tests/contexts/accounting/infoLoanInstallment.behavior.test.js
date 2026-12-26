/**
 * Behavior tests — informative loan installments (`info_*` journal types).
 */

import Dexie from 'dexie';
import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import { JournalManager } from '../../../src/composition/accountingSessionJournal.js';
import { seedTestHamlet } from '../../helpers/testHamlet.js';
import { BudgetManager } from '../../../tests/helpers/testBudgetFacade.js';
import { resetSessionLedgerBufferForTests } from '../../../src/composition/accountingSessionJournal.js';
import {
  getOrCreateAccountingContext,
  resetAccountingContextForTests,
} from '../../../src/composition/createAccountingContext.js';
import { processLoanPayments, initLoansPopup } from '../../../src/presentation/dom/compta/prets/PretsPanel.js';
import { isInformativeJournalType } from '../../../src/contexts/accounting/domain/policies/journalAggregations.js';
import { buildInfoMovementBusinessKey } from '../../../src/contexts/accounting/domain/policies/LedgerInformativeTypePolicy.js';
import { assembleSessionApi } from '../../../src/composition/sessionApi.js';
import {
  bindSessionRuntime,
  resetSessionRuntimeForTests,
} from '../../../src/composition/sessionRuntime.js';
import {
  getOrCreateConstructionContext,
  resetConstructionContextForTests,
} from '../../../src/composition/createConstructionContext.js';
import { getOrCreateCityAssetsContext } from '../../../src/composition/createCityAssetsContext.js';
import { getTreasurySnapshot } from '../../../src/composition/accountingOps.js';

function createTestDb() {
  const testDb = new Dexie('testInfoLoanInstallmentDb');
  testDb.version(1).stores({
    budget: 'name',
    journal: '++id, turn, date, type, amount, description',
    houses: 'name',
    hamlets: 'id',
  });
  return testDb;
}

describe('Accounting — info loan installment (informative journal)', () => {
  let testDb;
  let journalManager;
  let budgetManager;
  let accounting;

  beforeEach(async () => {
    resetSessionLedgerBufferForTests();
    resetAccountingContextForTests();
    resetConstructionContextForTests();
    resetSessionRuntimeForTests();

    testDb = createTestDb();
    await testDb.open();

    await testDb.budget.put({ name: 'budget_current', turn: 10 });
    await seedTestHamlet(testDb);

    journalManager = new JournalManager();
    journalManager.db = testDb;

    // The treasury is the journal: 50 € of capital, plus a 1000 € loan draw that was spent.
    await journalManager.addJournalEntry(0, 'capital_funds', 50, 'Capital de départ', null, { businessKey: 'capital_funds:0' });
    await journalManager.addJournalEntry(0, 'loan_capital', 1000, 'Prêt', null, {
      loanId: 'loan_test_1',
      loan: { id: 'loan_test_1', type: 'bank', amount: 1000, total: 1100, interest: 100, interestRate: 0.6, turnsPerYear: 60, lateSurchargeRate: 0.03, duration: 10, remainingTurns: 10 },
    });
    await journalManager.addJournalEntry(0, 'exceptional_expenses', 1000, 'Dépense de test');

    budgetManager = new BudgetManager();
    budgetManager.db = testDb;
    budgetManager.journalManager = journalManager;

    accounting = getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
    });

    const construction = getOrCreateConstructionContext();
    const cityAssets = getOrCreateCityAssetsContext();
    const sessionApi = assembleSessionApi({ construction, accounting, cityAssets });
    bindSessionRuntime({ sessionApi });
    initLoansPopup({
      accounting: sessionApi.accounting,
      updateTreasuryDisplay: async () => {},
    });
  });

  afterEach(async () => {
    resetAccountingContextForTests();
    resetConstructionContextForTests();
    resetSessionRuntimeForTests();
    resetSessionLedgerBufferForTests();
    if (testDb) {
      await testDb.delete();
    }
  });

  test('uses explicit info_ type and info: business keys', async () => {
    const result = await accounting.recordInfoLoanInstallment({
      turn: 10,
      principalAmount: 100,
      loanId: 'loan_test_1',
      loanType: 'bank',
    });

    expect(result.recorded).toBe(true);

    const entries = await journalManager.getJournalEntries();
    const principal = entries.find((e) => e.type === 'info_loan_repayment');

    expect(principal.businessKey).toBe(
      buildInfoMovementBusinessKey('loan_repayment', 'loan_test_1', 10)
    );
    expect(principal.description.startsWith('[Informatif]')).toBe(true);
    expect(isInformativeJournalType('info_loan_repayment')).toBe(true);

    const budget = await getTreasurySnapshot();
    expect(budget.funds).toBe(50);
    expect(budget.expenses).toBe(1000);
  });

  test('skips duplicate info lines for same loan and turn', async () => {
    await accounting.recordInfoLoanInstallment({
      turn: 10,
      principalAmount: 100,
      loanId: 'loan_test_1',
      loanType: 'bank',
    });

    const second = await accounting.recordInfoLoanInstallment({
      turn: 10,
      principalAmount: 99,
      loanId: 'loan_test_1',
      loanType: 'bank',
    });

    expect(second.reason).toBe('duplicate_business_key');

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((e) => e.type === 'info_loan_repayment')).toHaveLength(1);
  });

  test('a turn the Treasury covers in part pays the interest first, then what capital it can', async () => {
    globalThis.window = globalThis.window ?? {};
    await processLoanPayments();

    const entries = await journalManager.getJournalEntries();
    expect(entries.find((e) => e.type === 'loan_interest').amount).toBe(10);
    expect(entries.find((e) => e.type === 'loan_repayment').amount).toBe(40);
    expect(entries.filter((e) => e.type === 'info_loan_repayment')).toHaveLength(1);

    const budget = await getTreasurySnapshot();
    expect(budget.funds).toBe(0);
    expect(budget.loans[0]).toMatchObject({ amount: 960, remainingTurns: 9, arrearsInterest: 0 });
  });

  test('a turn the Treasury cannot pay leaves the interest owed as a debt', async () => {
    globalThis.window = globalThis.window ?? {};
    await journalManager.addJournalEntry(0, 'exceptional_expenses', 50, 'Dépense de test');

    await processLoanPayments();

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((e) => e.type === 'loan_interest')).toHaveLength(0);
    expect(entries.find((e) => e.type === 'od_loan_interest_due').amount).toBe(10);
    expect(entries.filter((e) => e.type === 'info_loan_repayment')).toHaveLength(1);

    const budget = await getTreasurySnapshot();
    expect(budget.funds).toBe(0);
    expect(budget.loans[0]).toMatchObject({ amount: 1000, remainingTurns: 9, arrearsInterest: 10 });
  });
});
