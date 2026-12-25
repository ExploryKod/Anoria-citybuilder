/**
 * Behavior tests — Accounting Phase 3½: RecordLedgerEntry (maintenance slice)
 */

import { rentalValueOf } from '../../../src/shared/population/rentalValue.js';
import { seedTestHamlet } from '../../helpers/testHamlet.js';
import Dexie from 'dexie';
import { TEST_HAMLET_ID } from '../../helpers/testHamlet.js';
import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import { JournalManager } from '../../../src/composition/accountingSessionJournal.js';
import { BudgetManager } from '../../../tests/helpers/testBudgetFacade.js';
import { resetSessionLedgerBufferForTests } from '../../../src/composition/accountingSessionJournal.js';
import {
  getOrCreateAccountingContext,
  resetAccountingContextForTests,
} from '../../../src/composition/createAccountingContext.js';
import { LegacyGameTimePort } from '../../../src/contexts/accounting/infrastructure/adapters/legacy/LegacyGameTimePort.js';
import { getTreasurySnapshot } from '../../../src/composition/accountingOps.js';
import { getSessionGameTime } from '../../../src/composition/sessionRuntime.js';

function createTestDb() {
  const testDb = new Dexie('testRecordLedgerEntryDb');
  testDb.version(1).stores({
    budget: 'name',
    journal: '++id, turn, date, type, amount, description',
    houses: 'name',
    hamlets: 'id',
  });
  return testDb;
}

class FixedGameTimePort extends LegacyGameTimePort {
  constructor() {
    super({
      currentTurn: () => getSessionGameTime(),
      getTimeInfo: () => ({
        year: 0,
        monthIndex: 5,
        month: 'Juin',
      }),
    });
  }
}

describe('Accounting — RecordLedgerEntry (maintenance slice)', () => {
  let testDb;
  let journalManager;
  let budgetManager;
  let accounting;

  beforeEach(async () => {
    resetSessionLedgerBufferForTests();
    resetAccountingContextForTests();

    testDb = createTestDb();
    await testDb.open();
    await seedTestHamlet(testDb);

    await testDb.budget.put({
      name: 'budget_current',
      turn: 30,
      income: 0,
      expenses: 0,
      dailyExpenses: 0,
      totalBuildingMaintenance: 0,
      netFlow: 0,
    });

    journalManager = new JournalManager();
    journalManager.db = testDb;

    budgetManager = new BudgetManager();
    budgetManager.db = testDb;
    budgetManager.journalManager = journalManager;

    accounting = getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });
    await journalManager.addJournalEntry(0, 'capital_funds', 1000, 'Capital de départ', null, { businessKey: 'capital_funds:0' });
  });

  afterEach(async () => {
    resetAccountingContextForTests();
    if (testDb) {
      await testDb.delete();
    }
  });

  test('records maintenance journal line and debits treasury once', async () => {
    const result = await accounting.recordMaintenanceExpense({
      turn: 30,
      amount: 11,
      description: 'Maintenance mensuelle - Juin 1',
    });

    expect(result).toEqual({
      recorded: true,
      skipped: false,
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'maintenance')).toHaveLength(1);
    expect(entries[0].amount).toBe(11);
    expect(entries[0].businessKey).toMatch(/^maintenance:[^:]+:0:5$/);

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(989);
    expect(budget.expenses).toBe(11);
    expect(budget.totalBuildingMaintenance).toBe(11);
  });

  test('skips duplicate maintenance for same civil month (single treasury debit)', async () => {
    await accounting.recordMaintenanceExpense({
      turn: 30,
      amount: 11,
      description: 'Maintenance mensuelle - Juin 1',
    });

    const second = await accounting.recordMaintenanceExpense({
      turn: 31,
      amount: 99,
      description: 'Maintenance mensuelle - Juin duplicate',
    });

    expect(second).toMatchObject({
      recorded: false,
      skipped: true,
      reason: 'duplicate_business_key',
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'maintenance')).toHaveLength(1);
    expect(entries[0].amount).toBe(11);

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(989);
    expect(budget.totalBuildingMaintenance).toBe(11);
  });
});

describe('Accounting — RecordLedgerEntry (construction slice)', () => {
  let testDb;
  let journalManager;
  let budgetManager;
  let accounting;

  beforeEach(async () => {
    resetSessionLedgerBufferForTests();
    resetAccountingContextForTests();

    testDb = createTestDb();
    await testDb.open();
    await seedTestHamlet(testDb);

    await testDb.budget.put({
      name: 'budget_current',
      turn: 12,
      income: 0,
      expenses: 0,
      dailyExpenses: 0,
      totalInvestments: 0,
      netFlow: 0,
    });

    journalManager = new JournalManager();
    journalManager.db = testDb;

    budgetManager = new BudgetManager();
    budgetManager.db = testDb;
    budgetManager.journalManager = journalManager;

    accounting = getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });
    await journalManager.addJournalEntry(0, 'capital_funds', 500, 'Capital de départ', null, { businessKey: 'capital_funds:0' });
  });

  afterEach(async () => {
    resetAccountingContextForTests();
    if (testDb) {
      await testDb.delete();
    }
  });

  test('records building purchase as investment (totalInvestments, not expenses)', async () => {
    const result = await accounting.recordConstructionExpense({
      turn: 12,
      amount: 20,
      description: 'Building: Farm-Carrot',
      buildingInstanceId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    });

    expect(result).toEqual({
      recorded: true,
      skipped: false,
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'construction')).toHaveLength(1);
    expect(entries[0].type).toBe('construction');
    expect(entries[0].businessKey).toBeUndefined();
    expect(entries[0].buildingInstanceId).toBe(
      'a1b2c3d4-e5f6-7890-abcd-ef1234567890'
    );

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(480);
    expect(budget.totalInvestments).toBe(20);
    expect(budget.expenses).toBe(0);
    expect(budget.dailyExpenses).toBe(0);
  });

  test('creates one journal line per placement (no businessKey dedup)', async () => {
    await accounting.recordConstructionExpense({
      turn: 12,
      amount: 20,
      description: 'Building: House-Blue',
    });
    await accounting.recordConstructionExpense({
      turn: 12,
      amount: 20,
      description: 'Building: House-Blue',
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'construction')).toHaveLength(2);

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(460);
    expect(budget.totalInvestments).toBe(40);
  });

  test('non-building reason debits regular expenses', async () => {
    await accounting.recordConstructionExpense({
      turn: 12,
      amount: 50,
      description: 'Grosse dépense',
    });

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(450);
    expect(budget.expenses).toBe(50);
    expect(budget.totalInvestments ?? 0).toBe(0);
  });

  test('BudgetManager.addConstructionExpense delegates to accounting BC', async () => {
    resetAccountingContextForTests();
    getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });

    const result = await budgetManager.addConstructionExpense(30, 'Building: House');

    expect(result.success).toBe(true);
    expect(result.budget.funds).toBe(470);
    expect(result.budget.totalInvestments).toBe(30);

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'construction')).toHaveLength(1);
  });
});

describe('Accounting — RecordLedgerEntry (housing_tax slice)', () => {
  let testDb;
  let journalManager;
  let budgetManager;
  let accounting;

  beforeEach(async () => {
    resetSessionLedgerBufferForTests();
    resetAccountingContextForTests();

    testDb = createTestDb();
    await testDb.open();
    await seedTestHamlet(testDb);

    await testDb.budget.put({
      name: 'budget_current',
      turn: 10,
      income: 0,
      expenses: 0,
      dailyIncome: 0,
      totalTaxes: 0,
      netFlow: 0,
    });

    journalManager = new JournalManager();
    journalManager.db = testDb;

    budgetManager = new BudgetManager();
    budgetManager.db = testDb;
    budgetManager.journalManager = journalManager;

    accounting = getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });
    await journalManager.addJournalEntry(0, 'capital_funds', 200, 'Capital de départ', null, { businessKey: 'capital_funds:0' });
  });

  afterEach(async () => {
    resetAccountingContextForTests();
    if (testDb) {
      await testDb.delete();
    }
  });

  test('records housing tax journal line and credits treasury once per year', async () => {
    const taxBreakdown = {
      'House-Blue': 300,
      'House-Red': 400,
      total: 700,
      population: 7,
    };

    const result = await accounting.recordHousingTaxIncome({
      turn: 10,
      amount: 700,
      description: 'Taxe d’habitation (7 hab.) - Novembre',
      taxYear: 0,
      taxBreakdown,
    });

    expect(result).toEqual({
      recorded: true,
      skipped: false,
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'housing_tax')).toHaveLength(1);
    expect(entries[0].businessKey).toMatch(/^housing_tax:.+:0$/);

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(900);
    expect(budget.income).toBe(900);
    expect(budget.totalTaxes).toBe(700);
    expect(budget.lastTaxYear).toBe(0);
    expect(budget.taxBreakdown).toEqual(taxBreakdown);
  });

  test('skips duplicate housing tax for same civil year', async () => {
    await accounting.recordHousingTaxIncome({
      turn: 10,
      amount: 700,
      description: 'Taxe d’habitation (7 hab.) - Novembre',
      taxYear: 0,
    });

    const second = await accounting.recordHousingTaxIncome({
      turn: 11,
      amount: 999,
      description: 'Taxe d’habitation duplicate',
      taxYear: 0,
    });

    expect(second).toMatchObject({
      recorded: false,
      skipped: true,
      reason: 'duplicate_business_key',
    });

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(900);
    expect(budget.totalTaxes).toBe(700);
  });

  test('BudgetManager.addTaxes delegates to accounting BC', async () => {
    resetAccountingContextForTests();
    getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });

    // Force a rate that taxes each of the two houses 350€ (700€ in all), independent of the real default. `addTaxes`
    // builds a fresh accounting context per call (see accountingOps.js
    // collectHousingTax), so the rate must be set on the hamlet's row
    // source of truth rather than injected via context deps.
    await testDb.hamlets.update(TEST_HAMLET_ID, { housingTaxRate: 350 / rentalValueOf('House-Blue', 2), employmentStaffing: { 'founder-forager': { priority: 3, limit: null }, 'founder-collector': { priority: 1, limit: null } } });

    // level: 2 — level 1 (autarkic) houses are tax-exempt, see HousingTaxPolicy.
    // The mayor's house holds the tax collector skill (tier 1, so tax-exempt itself): without it nobody collects.
    await testDb.houses.bulkPut([
      { id: 'house-mayor', name: 'House-Mayor', type: 'House-Mayor', hamletId: TEST_HAMLET_ID, pop: 1, level: 1 },
      { id: 'house-blue-0-0', name: 'House-Blue-0-0', type: 'House-Blue', hamletId: TEST_HAMLET_ID, pop: 3, level: 2 },
      { id: 'house-red-1-1', name: 'House-Red-1-1', type: 'House-Red', hamletId: TEST_HAMLET_ID, pop: 4, level: 2 },
    ]);

    try {
      const budget = await budgetManager.addTaxes(10);

      expect(budget.totalTaxes).toBe(700);
      expect(budget.funds).toBe(900);
      expect(budget.lastTaxYear).toBe(0);

      const entries = await journalManager.getJournalEntries();
      expect(entries.filter((entry) => entry.type === 'housing_tax')).toHaveLength(1);
    } finally {
      await testDb.hamlets.update(TEST_HAMLET_ID, { housingTaxRate: 0.2 });
    }
  });
});

describe('Accounting — RecordLedgerEntry (loans slice)', () => {
  let testDb;
  let journalManager;
  let budgetManager;
  let accounting;

  beforeEach(async () => {
    resetSessionLedgerBufferForTests();
    resetAccountingContextForTests();

    testDb = createTestDb();
    await testDb.open();
    await seedTestHamlet(testDb);

    await testDb.budget.put({
      name: 'budget_current',
      turn: 5,
      income: 0,
      expenses: 0,
      loans: [],
      netFlow: 0,
    });

    journalManager = new JournalManager();
    journalManager.db = testDb;

    budgetManager = new BudgetManager();
    budgetManager.db = testDb;
    budgetManager.journalManager = journalManager;

    accounting = getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });
    await journalManager.addJournalEntry(0, 'capital_funds', 500, 'Capital de départ', null, { businessKey: 'capital_funds:0' });
  });

  afterEach(async () => {
    resetAccountingContextForTests();
    if (testDb) {
      await testDb.delete();
    }
  });

  test('records loan capital as income (one line per draw)', async () => {
    const result = await accounting.recordLoanCapitalIncome({
      turn: 5,
      amount: 1000,
      description: 'Prêt court terme contracté (10 tours)',
      loanId: 'loan_test_1',
      loan: { id: 'loan_test_1', remainingTurns: 10 },
    });

    expect(result).toEqual({
      recorded: true,
      skipped: false,
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'loan_capital')).toHaveLength(1);
    expect(entries[0].businessKey).toBe('loan_capital:loan_test_1');

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(1500);
    expect(budget.income).toBe(1500);
  });

  test('skips duplicate loan capital for same loanId', async () => {
    await accounting.recordLoanCapitalIncome({
      turn: 5,
      amount: 1000,
      description: 'Prêt contracté',
      loanId: 'loan_test_1',
      loan: { id: 'loan_test_1', remainingTurns: 10 },
    });

    const second = await accounting.recordLoanCapitalIncome({
      turn: 6,
      amount: 9999,
      description: 'Duplicate contract',
      loanId: 'loan_test_1',
      loan: { id: 'loan_test_1', remainingTurns: 10 },
    });

    expect(second.reason).toBe('duplicate_business_key');

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(1500);
    expect(budget.income).toBe(1500);
  });

  test('records loan interest and repayment as separate expense lines', async () => {
    await accounting.recordLoanCapitalIncome({
      turn: 5,
      amount: 1000,
      description: 'Prêt contracté',
      loanId: 'loan_1',
      loan: { id: 'loan_1', remainingTurns: 10 },
    });

    await accounting.recordLoanInterestExpense({
      turn: 6,
      amount: 20,
      description: 'Intérêts prêt court (loan_1)',
      loanId: 'loan_1',
    });

    await accounting.recordLoanRepaymentExpense({
      turn: 6,
      amount: 80,
      description: 'Remboursement prêt court (loan_1)',
      loanId: 'loan_1',
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'loan_interest')).toHaveLength(1);
    expect(entries.filter((entry) => entry.type === 'loan_repayment')).toHaveLength(1);

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(1400);
    expect(budget.expenses).toBe(100);
    expect(budget.totalLoanInterest).toBe(20);
    expect(budget.totalLoanInterestExpenses).toBe(20);
    expect(budget.totalLoanRepayments).toBe(80);
  });

  test('skips duplicate loan interest for same loanId and turn', async () => {
    await accounting.recordLoanCapitalIncome({
      turn: 5,
      amount: 1000,
      description: 'Prêt contracté',
      loanId: 'loan_1',
      loan: { id: 'loan_1', remainingTurns: 10 },
    });

    await accounting.recordLoanInterestExpense({
      turn: 6,
      amount: 20,
      description: 'Intérêts prêt',
      loanId: 'loan_1',
    });

    const second = await accounting.recordLoanInterestExpense({
      turn: 6,
      amount: 99,
      description: 'Duplicate interest',
      loanId: 'loan_1',
    });

    expect(second.reason).toBe('duplicate_business_key');

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(1480);
    expect(budget.totalLoanInterest).toBe(20);
  });

  test('allows loan interest on next turn for same loan', async () => {
    await accounting.recordLoanCapitalIncome({
      turn: 5,
      amount: 1000,
      description: 'Prêt contracté',
      loanId: 'loan_1',
      loan: { id: 'loan_1', remainingTurns: 10 },
    });

    await accounting.recordLoanInterestExpense({
      turn: 6,
      amount: 20,
      description: 'Intérêts tour 6',
      loanId: 'loan_1',
    });

    await accounting.recordLoanInterestExpense({
      turn: 7,
      amount: 18,
      description: 'Intérêts tour 7',
      loanId: 'loan_1',
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'loan_interest')).toHaveLength(2);
  });

  test('BudgetManager.addLoan delegates journal + treasury and keeps loan portfolio', async () => {
    resetAccountingContextForTests();
    getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });

    const loanData = {
      id: 'loan_test_1',
      amount: 1000,
      total: 1100,
      duration: 10,
      remainingTurns: 10,
    };

    const budget = await budgetManager.addLoan(
      1000,
      'Prêt court terme contracté (10 tours)',
      loanData
    );

    expect(budget.funds).toBe(1500);
    expect(budget.income).toBe(1500);
    expect(budget.loans).toHaveLength(1);
    expect(budget.loanDebt).toBe(1000);

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'loan_capital')).toHaveLength(1);
    expect(entries[0].businessKey).toBe('loan_capital:loan_test_1');
  });

  test('BudgetManager.repayLoan skips portfolio update when installment is duplicate', async () => {
    await budgetManager.addLoan(1000, 'Prêt court terme contracté', { id: 'loan_test_1', remainingTurns: 10, amount: 1000 });
    await budgetManager.repayLoan(100, 'Remboursement prêt court (loan_test_1)', 'loan_test_1');

    const budgetAfterSecond = await budgetManager.repayLoan(100, 'Remboursement duplicate', 'loan_test_1');

    expect(budgetAfterSecond.loans[0].amount).toBe(900);
    expect(budgetAfterSecond.totalLoanRepayments).toBe(100);
  });

  test('BudgetManager.repayLoan delegates and updates active loan', async () => {
    await budgetManager.addLoan(1000, 'Prêt court terme contracté', { id: 'loan_test_1', remainingTurns: 10, amount: 1000 });

    const budget = await budgetManager.repayLoan(100, 'Remboursement prêt court (loan_test_1)', 'loan_test_1');

    expect(budget.funds).toBe(1400);
    expect(budget.totalLoanRepayments).toBe(100);
    expect(budget.loans[0].amount).toBe(900);
    expect(budget.loanDebt).toBe(900);
  });
});

describe('Accounting — RecordLedgerEntry (commerce slice)', () => {
  let testDb;
  let journalManager;
  let budgetManager;
  let accounting;

  beforeEach(async () => {
    resetSessionLedgerBufferForTests();
    resetAccountingContextForTests();

    testDb = createTestDb();
    await testDb.open();
    await seedTestHamlet(testDb);

    await testDb.budget.put({
      name: 'budget_current',
      turn: 3,
      income: 0,
      expenses: 0,
      dailyExpenses: 0,
      dailyIncome: 0,
      totalImports: {},
      totalExports: {},
      netFlow: 0,
    });

    journalManager = new JournalManager();
    journalManager.db = testDb;

    budgetManager = new BudgetManager();
    budgetManager.db = testDb;
    budgetManager.journalManager = journalManager;

    accounting = getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });
    await journalManager.addJournalEntry(0, 'capital_funds', 200, 'Capital de départ', null, { businessKey: 'capital_funds:0' });
  });

  afterEach(async () => {
    resetAccountingContextForTests();
    if (testDb) {
      await testDb.delete();
    }
  });

  test('records import expense with dynamic journal type and partnerId', async () => {
    const result = await accounting.recordCommerceImportExpense({
      turn: 3,
      amount: 15,
      description: 'Import wheat',
      productId: 'wheat',
      partnerId: 'city_savana',
    });

    expect(result).toEqual({
      recorded: true,
      skipped: false,
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'import_wheat')).toHaveLength(1);
    expect(entries[0].type).toBe('import_wheat');
    expect(entries[0].partnerId).toBe('city_savana');
    expect(entries[0].businessKey).toBeUndefined();

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(185);
    expect(budget.expenses).toBe(15);
    expect(budget.totalImports.wheat).toBe(15);
  });

  test('records export income with dynamic journal type', async () => {
    await accounting.recordCommerceExportIncome({
      turn: 3,
      amount: 25,
      description: 'Export wood',
      productId: 'wood',
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries[0].type).toBe('export_wood');

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(225);
    expect(budget.income).toBe(225);
    expect(budget.totalExports.wood).toBe(25);
  });

  test('creates one journal line per commerce transaction', async () => {
    await accounting.recordCommerceImportExpense({
      turn: 3,
      amount: 5,
      description: 'Import wheat 1',
      productId: 'wheat',
    });
    await accounting.recordCommerceImportExpense({
      turn: 3,
      amount: 5,
      description: 'Import wheat 2',
      productId: 'wheat',
    });

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((entry) => entry.type === 'import_wheat')).toHaveLength(2);

    const budget = (await getTreasurySnapshot());
    expect(budget.totalImports.wheat).toBe(10);
  });

  test('BudgetManager.addImportExpense delegates to accounting BC', async () => {
    resetAccountingContextForTests();
    getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });

    const budget = await budgetManager.addImportExpense(
      5,
      'Import blé (1 panier × 5€)',
      'wheat',
      'city_savana'
    );

    expect(budget.funds).toBe(195);
    expect(budget.totalImports.wheat).toBe(5);

    const entries = await journalManager.getJournalEntries();
    expect(entries[0].type).toBe('import_wheat');
    expect(entries[0].partnerId).toBe('city_savana');
  });

  test('BudgetManager.addExportIncome delegates to accounting BC', async () => {
    resetAccountingContextForTests();
    getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });

    const budget = await budgetManager.addExportIncome(
      15,
      'Export blé (1 panier × 15€)',
      'wheat'
    );

    expect(budget.funds).toBe(215);
    expect(budget.totalExports.wheat).toBe(15);

    const entries = await journalManager.getJournalEntries();
    expect(entries.some((entry) => entry.type === 'export_wheat')).toBe(true);
  });
});

describe('Accounting — RecordLedgerEntry (misc operational slice)', () => {
  let testDb;
  let journalManager;
  let budgetManager;
  let accounting;

  beforeEach(async () => {
    resetSessionLedgerBufferForTests();
    resetAccountingContextForTests();

    testDb = createTestDb();
    await testDb.open();
    await seedTestHamlet(testDb);

    await testDb.budget.put({
      name: 'budget_current',
      turn: 2,
      income: 0,
      expenses: 0,
      netFlow: 0,
    });

    journalManager = new JournalManager();
    journalManager.db = testDb;

    budgetManager = new BudgetManager();
    budgetManager.db = testDb;
    budgetManager.journalManager = journalManager;

    accounting = getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });
    await journalManager.addJournalEntry(0, 'capital_funds', 200, 'Capital de départ', null, { businessKey: 'capital_funds:0' });
  });

  afterEach(async () => {
    resetAccountingContextForTests();
    if (testDb) {
      await testDb.delete();
    }
  });

  test('skips duplicate capital funds line', async () => {
    await accounting.recordCapitalFundsIncome({
      turn: 0,
      amount: 200,
      description: 'Capital de départ: 200€',
    });

    const second = await accounting.recordCapitalFundsIncome({
      turn: 0,
      amount: 999,
      description: 'Duplicate capital',
    });

    expect(second.reason).toBe('duplicate_business_key');
    expect(await journalManager.getJournalEntries()).toHaveLength(1);
  });

  test('records exceptional expense and debits treasury', async () => {
    await accounting.recordExceptionalExpense({
      turn: 2,
      amount: 50,
      description: 'Incendie: Réparation - Maison détruite',
    });

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(150);
    expect(budget.expenses).toBe(50);

    const entries = await journalManager.getJournalEntries();
    expect(entries[0].type).toBe('exceptional_expenses');
  });

  test('records commercial route fee once per partner', async () => {
    await accounting.recordCommercialRouteExpense({
      turn: 2,
      amount: 150,
      description: 'Route commerciale - Juin 0 JC',
      partnerId: 'city_savana',
    });

    const second = await accounting.recordCommercialRouteExpense({
      turn: 3,
      amount: 150,
      description: 'Duplicate route',
      partnerId: 'city_savana',
    });

    expect(second.reason).toBe('duplicate_business_key');

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(50);
    expect(budget.expenses).toBe(150);

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((e) => e.type === 'commercial_route')).toHaveLength(1);
    expect(entries[0].partnerId).toBe('city_savana');
  });

  test('records construction refund and restores treasury investments', async () => {
    await accounting.recordConstructionExpense({
      turn: 2,
      amount: 80,
      description: 'Building: House',
      buildingInstanceId: 'house-1',
    });

    await accounting.recordConstructionRefundIncome({
      turn: 2,
      amount: 80,
      description: 'Refund for failed House',
      buildingInstanceId: 'house-1',
    });

    const budget = (await getTreasurySnapshot());
    expect(budget.funds).toBe(200);
    expect(budget.totalInvestments).toBe(0);
    expect(budget.income).toBe(200);

    const entries = await journalManager.getJournalEntries();
    expect(entries.some((e) => e.type === 'construction_refund')).toBe(true);
  });

  test('BudgetManager.addExceptionalExpense delegates to accounting BC', async () => {
    resetAccountingContextForTests();
    getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });

    const budget = await budgetManager.addExceptionalExpense(40, 'Réparation');

    expect(budget.funds).toBe(160);
    expect(budget.expenses).toBe(40);
  });

  test('BudgetManager.initialize records capital via accounting BC', async () => {
    resetAccountingContextForTests();
    getOrCreateAccountingContext({
      db: testDb,
      journalManager,
      budgetManager,
      gameTimePort: new FixedGameTimePort(),
    });

    await budgetManager.initialize(200);

    const entries = await journalManager.getJournalEntries();
    expect(entries.filter((e) => e.type === 'capital_funds')).toHaveLength(1);
  });
});
