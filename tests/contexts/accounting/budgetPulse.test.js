import { describe, expect, test } from '@jest/globals';
import { budgetPulseOf } from '../../../src/contexts/accounting/domain/policies/BudgetPulsePolicy.js';
import { EXPENSE_LINES, INCOME_LINES } from '../../../src/contexts/accounting/domain/policies/CityLedgerLineMappingPolicy.js';

const pulseOf = (moved, figures = {}) => {
  const lines = Object.fromEntries([...INCOME_LINES, ...EXPENSE_LINES].map((id) => [id, 0]));
  return budgetPulseOf({ lines: { ...lines, ...moved }, months: 12, cash: 100_000, loanDebt: 0, arrears: 0, ...figures });
};

describe('the health of the budget', () => {
  test('a loan or the founding money is no gain', () => {
    expect(pulseOf({ loanCapital: 50_000, initialFunds: 50_000, salary: 10_000 }).status).toBe('declining');
  });

  test('a construction alone is no danger, the same loss in wages is', () => {
    expect(pulseOf({ construction: 900_000 }).status).toBe('declining');
    expect(pulseOf({ salary: 900_000 }).status).toBe('critical');
  });

  test('a sum left unpaid is a danger even with a gain', () => {
    expect(pulseOf({ incomeTax: 50_000 }, { arrears: 1 }).status).toBe('critical');
  });
});
