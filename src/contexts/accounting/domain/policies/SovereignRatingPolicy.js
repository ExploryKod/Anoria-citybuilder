import { RATING_GRADES, STARTING_GRADE } from '../catalogs/SovereignRatingCatalog.js';
import { net, publicDebtOf } from './HamletEconomyPolicy.js';
import { loanInstallmentOf } from './LoanRatePolicy.js';

const indexOfGrade = (grade) => {
  const index = RATING_GRADES.findIndex((candidate) => candidate.grade === grade);
  if (index < 0) throw new Error(`[rating] "${grade}" is not a rating (${RATING_GRADES.map((candidate) => candidate.grade).join(', ')})`);
  return index;
};

/** @param {string} grade @returns {{ grade: string, spread: number | null, maxMonths: number }} */
export const gradeOf = (grade) => RATING_GRADES[indexOfGrade(grade)];

/** @returns {boolean} true when `grade` is as good as `minimum` or better */
export const isAtLeast = (grade, minimum) => indexOfGrade(grade) <= indexOfGrade(minimum);

const MEASURES = ['netDebt', 'gdp', 'revenues', 'expenses', 'debtService', 'cash', 'loans', 'domesticLoans', 'assets', 'overdueLoans', 'overdueBills'];

/** How many notches each criterion moves the rating from its start, up (better) or down, with what the player reads of it. Amounts are euros, flows are over a year. */
function criteriaOf({ netDebt, gdp, revenues, expenses, debtService, cash, loans, domesticLoans, assets }) {
  const criteria = [];
  const add = (id, notches) => criteria.push({ id, notches });

  // What is owed beyond what is held, against what the economy produces: a State that holds more than it owes is a creditor, however much it owes.
  if (netDebt <= 0) add('debtWeight', 2);
  else if (gdp > 0) add('debtWeight', netDebt / gdp < 0.3 ? 1 : netDebt / gdp < 0.9 ? 0 : netDebt / gdp < 1.5 ? -1 : -2);
  else add('debtWeight', -1);

  if (debtService > 0) {
    const share = revenues > 0 ? debtService / revenues : Infinity;
    add('debtService', share < 0.1 ? 1 : share < 0.25 ? 0 : share < 0.4 ? -1 : -2);
  }
  const monthly = expenses / 12;
  if (monthly > 0) add('liquidity', cash >= 6 * monthly ? 1 : cash >= monthly ? 0 : -1);
  if (loans > 0 && (loans - domesticLoans) / loans > 0.6) add('holders', -1);
  // Borrowing that bought nothing that lasts paid for running costs.
  if (loans > assets + cash) add('use', -1);
  if (revenues > 0) add('balance', (revenues - expenses) / revenues > 0.05 ? 1 : (revenues - expenses) / revenues < -0.1 ? -1 : 0);
  return criteria;
}

/**
 * What the rating is judged on. A rating is reviewed once a year: the accounts are those of the last full year (its balances at 31 December, its flows), while what
 * is due and unpaid is read today.
 * @param {object} params
 * @param {null | { cityTotals: Map<string, { debit: number, credit: number }>, yearTotals: Map<string, { debit: number, credit: number }>, loans: object[], gdp: number }} params.review
 *   the last full year, or null while there is none: the city's totals up to its end, its totals of the year, the loans running at its end, its domestic product in euros
 * @param {{ cityTotals: Map<string, { debit: number, credit: number }>, loans: object[] }} params.today
 * @param {number} params.turnsPerYear
 * @returns {object} the measures `sovereignRatingOf` takes, in euros
 */
export function ratingMeasuresOf({ review, today, turnsPerYear }) {
  if (!Number.isInteger(turnsPerYear) || turnsPerYear <= 0) throw new Error(`[rating] the turns of a year are missing, got ${turnsPerYear}`);
  const overdue = today.loans.map((loan) => ({ loan, due: loanInstallmentOf(loan) }));
  const live = {
    overdueLoans: overdue.reduce((sum, { due }) => sum + due.arrearsPrincipal + due.arrearsInterest, 0),
    overdueBills: publicDebtOf(today.cityTotals, { loans: today.loans }).suppliers / 100,
    // A loan whose term is past while money is still owed on it: the State did not keep its word.
    defaulted: today.loans.some((loan) => loan.remainingTurns === 0),
  };
  if (!review) {
    return { measured: false, netDebt: 0, gdp: 0, revenues: 0, expenses: 0, debtService: 0, cash: 0, loans: 0, domesticLoans: 0, assets: 0, ...live };
  }
  const debt = publicDebtOf(review.cityTotals, { loans: review.loans });
  const debtService = review.loans.reduce((sum, loan) => {
    const due = loanInstallmentOf(loan);
    return sum + (due.interest + due.principal) * Math.min(loan.remainingTurns, turnsPerYear) + due.arrearsInterest + due.arrearsPrincipal;
  }, 0);
  return {
    measured: true,
    netDebt: debt.net / 100,
    gdp: review.gdp,
    revenues: net(review.yearTotals, '7', 'credit') / 100,
    expenses: net(review.yearTotals, '6', 'debit') / 100,
    debtService,
    cash: debt.cash / 100,
    loans: debt.loans / 100,
    domesticLoans: debt.domesticLoans / 100,
    // What lasts: buildings (less their depreciation), holdings, loans granted.
    assets: net(review.cityTotals, '2', 'debit') / 100,
    ...live,
  };
}

/**
 * The rating of a State, derived from its accounts and written nowhere.
 * @param {object} measures euros: `netDebt`, `gdp`, `revenues`, `expenses` (over a year), `debtService` (due over the year to come), `cash`, `loans` (principal owed),
 *   `domesticLoans` (lent by a bank of the city), `assets` (buildings, holdings, loans granted), `overdueLoans` (due and unpaid on loans), `overdueBills` (the State's
 *   unpaid suppliers and households); `measured`: enough months of accounts to judge; `defaulted`: a loan reached its term with money still owed
 * @returns {{ grade: string, criteria: Array<{ id: string, notches: number }> }} the criteria that moved (or confirmed) the rating
 */
export function sovereignRatingOf(measures) {
  for (const name of MEASURES) {
    if (!Number.isFinite(measures[name])) throw new Error(`[rating] the measure "${name}" is missing, got ${measures[name]}`);
  }
  if (measures.defaulted) return { grade: 'D', criteria: [{ id: 'default', notches: -RATING_GRADES.length }] };
  const criteria = measures.measured ? criteriaOf(measures) : [];
  if (measures.overdueLoans > 0) criteria.push({ id: 'overdueLoans', notches: -3 });
  if (measures.overdueBills > 0) criteria.push({ id: 'overdueBills', notches: -1 });
  const notches = criteria.reduce((sum, criterion) => sum + criterion.notches, 0);
  // Only a default takes a State to D.
  const index = Math.min(indexOfGrade('CCC'), Math.max(0, indexOfGrade(STARTING_GRADE) - notches));
  return { grade: RATING_GRADES[index].grade, criteria };
}
