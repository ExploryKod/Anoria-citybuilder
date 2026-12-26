import { instalmentOf } from './MortgagePolicy.js';

/** The months in a row a household must have been paid for its income to be trusted. */
export const LOAN_INCOME_MONTHS = 2;

/**
 * The loan the city could make to a household for its house, and why it cannot be made. The first reason that holds is the one told.
 *   - `empty`: nobody lives there; `wage`: the household had no pay from work every month; `income`: the instalment would take too much of it; `fund`: all is well but what the player keeps aside.
 * @param {{ principal: number, rate: number, months: number, prudence: number, available: number, inhabitants: number, pays: ReadonlyArray<{ wages: number, total: number } | undefined> }} params centimes;
 *   `available`: what is left to lend of what the player keeps aside; `pays`: what the household was paid in each of the last months
 * @returns {{ principal: number, rate: number, months: number, instalment: number, income: number, incomeMonths: number, highest: number, missingFund: number, refusal: null | 'empty' | 'fund' | 'wage' | 'income' }} `highest`: the most an instalment may be
 */
export function housingLoanOfferOf({ principal, rate, months, prudence, available, inhabitants, pays }) {
  const instalment = instalmentOf({ principal, rate, months });
  const income = Math.min(...pays.map((pay) => pay?.total ?? 0));
  const highest = Math.floor(income * prudence);
  const missingFund = Math.max(0, principal - available);
  const refusals = [
    ['empty', inhabitants < 1],
    ['wage', pays.some((pay) => !((pay?.wages ?? 0) > 0))],
    ['income', instalment > highest],
    ['fund', missingFund > 0],
  ];
  return { principal, rate, months, instalment, income, incomeMonths: pays.length, highest, missingFund, refusal: refusals.find(([, holds]) => holds)?.[0] ?? null };
}
