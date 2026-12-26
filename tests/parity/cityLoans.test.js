import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { RecordLedgerEntry } from '../../src/contexts/accounting/application/commands/journal/RecordLedgerEntry.js';
import { RecordLoanInterestExpense } from '../../src/contexts/accounting/application/services/RecordLoanInterestExpense.js';
import { RecordLoanRepaymentExpense } from '../../src/contexts/accounting/application/services/RecordLoanRepaymentExpense.js';
import { RecordInfoLoanInstallment } from '../../src/contexts/accounting/application/services/RecordInfoLoanInstallment.js';
import { RecordLoanArrears } from '../../src/contexts/accounting/application/services/RecordLoanArrears.js';
import { RevalueMinimumWage } from '../../src/contexts/accounting/application/services/RevalueMinimumWage.js';
import { GameTreasuryRecording } from '../../src/contexts/accounting/application/services/game/GameTreasuryRecording.js';
import { entryLegsOf } from '../../src/contexts/accounting/domain/policies/EntryLegsPolicy.js';
import { loanInstallmentOf } from '../../src/contexts/accounting/domain/policies/LoanRatePolicy.js';
import { initLoansPopup, processLoanPayments } from '../../src/presentation/dom/compta/prets/PretsPanel.js';

/**
 * Drawn turns of loan installments paid by the JS, and drawn January revaluations of the minimum wage, for the Rust core to do again
 * (`anoria-rs/anoria-core/tests/city_loans.rs`). LOANS_OUT=<file> writes them.
 */
const file = process.env.LOANS_OUT;

function seeded(seed) {
  let state = seed;
  return (count) => {
    state = (state * 48271) % 2147483647;
    return state % count;
  };
}

(file ? describe : describe.skip)('the city loans and the minimum wage', () => {
  test('writes what drawn turns pay', async () => {
    const below = seeded(29);
    const lines = [];
    const keys = new Set();
    let turn = 0;
    const getTimeInfo = (at) => ({ year: Math.floor(at / 360), monthIndex: Math.floor(at / 30) % 12, month: `mois ${Math.floor(at / 30) % 12}` });
    const port = {
      hasBusinessKey: async (key) => keys.has(key),
      appendEntry: async (row) => {
        if (row.businessKey && keys.has(row.businessKey)) return { skipped: true };
        if (row.businessKey) keys.add(row.businessKey);
        lines.push(row.type.startsWith('info_') ? { ...row } : { ...row, legs: entryLegsOf(row).legs });
        return { skipped: false };
      },
    };
    // The State's cash: what its own lines put on and take off 515, in centimes.
    const stateCash = () =>
      lines
        .filter((line) => !line.accountBuildingId)
        .flatMap((line) => line.legs ?? [])
        .filter((leg) => leg.account === '515')
        .reduce((sum, leg) => sum + leg.debit - leg.credit, 0);
    const record = new RecordLedgerEntry(port, { getTimeInfo }, async () => stateCash(), () => 'h1');

    const interest = new RecordLoanInterestExpense(record);
    const repayment = new RecordLoanRepaymentExpense(record);
    const info = new RecordInfoLoanInstallment(record);
    const arrears = new RecordLoanArrears(record);
    const snapshot = { execute: async () => ({ turn, funds: stateCash() / 100 }) };
    const recording = new GameTreasuryRecording({
      getTreasurySnapshot: snapshot,
      commands: {
        recordLoanInterestExpense: (params) => interest.execute(params),
        recordLoanRepaymentExpense: (params) => repayment.execute(params),
        recordInfoLoanInstallment: (params) => info.execute(params),
        recordLoanInterestDue: (params) => arrears.due(params),
        recordLoanArrearsInterest: (params) => arrears.pay(params),
      },
    });
    let loans = [];
    initLoansPopup({
      accounting: {
        getActiveLoans: async () => loans,
        loanInstallmentOf,
        getTreasurySnapshot: () => snapshot.execute(),
        getSpendableFunds: async () => ({ funds: stateCash() / 100, blocked: 0 }),
        recordLoanInterest: (...args) => recording.recordLoanInterest(...args),
        recordLoanRepayment: (...args) => recording.recordLoanRepayment(...args),
        recordInfoLoanInstallment: (params) => recording.recordInfoLoanInstallment(params),
        recordLoanInterestDue: (...args) => recording.recordLoanInterestDue(...args),
        recordLoanArrearsInterest: (...args) => recording.recordLoanArrearsInterest(...args),
      },
      updateTreasuryDisplay: async () => {},
    });

    const steps = [];
    for (turn = 1; turn <= 400; turn++) {
      const funding = below(5) === 0 ? 1 + below(400) : 0;
      if (funding > 0) await record.execute({ turn, type: 'housing_tax', amount: funding, description: 'Fonds', businessKey: `funding:${turn}` });
      loans = Array.from({ length: below(4) }, (_, index) => {
        const total = (100 + below(2000)) + below(100) / 100;
        const interest = below(3) === 0 ? 0 : below(Math.floor(total / 3) * 100) / 100;
        const duration = 1 + below(300);
        return {
          id: `loan-${turn}-${index}`,
          type: ['bank', 'commercial', 'external'][below(3)],
          total,
          interest,
          interestRate: below(5) === 0 ? 0 : (1 + below(400)) / 1000,
          lateSurchargeRate: 0.03,
          turnsPerYear: [60, 360][below(2)],
          duration,
          // What is still owed (more than the schedule says when some is overdue), where the schedule stands (run out included), and the overdue interest.
          amount: (1 + below(Math.round((total - interest) * 100))) / 100,
          remainingTurns: [0, 1, duration, below(duration + 1)][below(4)],
          arrearsInterest: below(3) === 0 ? below(5000) / 100 : 0,
          lenderBuildingId: below(3) === 0 ? null : `bank-${below(2)}`,
        };
      });
      await processLoanPayments();
      steps.push({ turn, ...getTimeInfo(turn), funding, loans, lineCount: lines.length });
    }
    for (const type of ['loan_repayment', 'loan_repayment_received', 'loan_arrears_interest_paid', 'od_loan_interest_due', 'info_loan_repayment']) {
      expect(lines.some((line) => line.type === type)).toBe(true);
    }

    const wages = [];
    for (let index = 0; index < 200; index++) {
      const current = (1 + below(300000)) / 100;
      const cost = below(8) === 0 ? null : (1 + below(200000)) / 100;
      const ratio = (1 + below(200)) / 100;
      const result = await new RevalueMinimumWage({
        getSalarySettings: async () => ({ minimumWageMode: 'indexed', minimumWage: current, minimumWageBasketRatio: ratio }),
        getCostOfLiving: async () => ({ total: cost, missing: [] }),
        setMinimumWage: async () => {},
      }).execute();
      wages.push({ current, cost, ratio, to: result.revalued ? result.to : null });
    }

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ steps, lines, wages }));
  });
});
