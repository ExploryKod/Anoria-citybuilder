/**
 * The aid the hamlet gives its companies, as pure rules (see CompanyAidCatalog.js): how a working capital is split among the three forms, what a loan owes in interest and
 * what a company pays back of it, the stake the city holds and the dividend it is paid. Sums are in centimes, so the figures are exact.
 */

import { COMPANY_AID_BOUNDS, MINIMUM_SHARE_PRICE, SHARE_NOMINAL_VALUE } from '../catalogs/CompanyAidCatalog.js';
import { BASIS_POINTS, SHARE_UNITS, rateOfCentimes, roundQuotient, toBasisPoints, toCentimes, toShareUnits } from '../../../../shared/money/fixedPoint.js';

/**
 * Checks a policy against its bounds and the rule that the loan and the shareholder shares leave room for the participation.
 * @param {Record<string, number>} policy
 * @returns {Record<string, number>} the same policy
 */
export function assertCompanyAidPolicy(policy) {
  for (const [field, bounds] of Object.entries(COMPANY_AID_BOUNDS)) {
    const value = policy[field];
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`[company-aid] ${field} must be a number, got ${value}`);
    if (bounds.integer && !Number.isInteger(value)) throw new Error(`[company-aid] ${field} must be an integer, got ${value}`);
    if (value < bounds.min || value > bounds.max) throw new Error(`[company-aid] ${field} must be between ${bounds.min} and ${bounds.max}, got ${value}`);
  }
  if (policy.loanShare + policy.shareholderShare > 1 + 1e-9) {
    throw new Error(`[company-aid] the loan (${policy.loanShare}) and the shareholder (${policy.shareholderShare}) shares leave nothing of 1 for the participation`);
  }
  return policy;
}

/**
 * How a working capital is split among the three forms, to the centime: the loan and the shareholding are rounded, the participation takes what is left, so the three add
 * up to the capital.
 * @param {number} workingCapital in centimes
 * @param {{ loanShare: number, shareholderShare: number }} policy
 * @returns {{ participation: number, loan: number, shareholder: number }} in centimes
 */
export function splitWorkingCapital(workingCapital, policy) {
  if (!(workingCapital >= 0) || !Number.isInteger(workingCapital)) throw new Error(`[company-aid] a working capital is a whole number of centimes of at least 0, got ${workingCapital}`);
  const loan = rateOfCentimes(workingCapital, policy.loanShare);
  const shareholder = rateOfCentimes(workingCapital, policy.shareholderShare);
  const participation = workingCapital - loan - shareholder;
  if (participation < 0) throw new Error(`[company-aid] the shares of the loan and of the shareholder exceed the working capital: ${loan} + ${shareholder} > ${workingCapital}`);
  return { participation, loan, shareholder };
}

/**
 * The interest a loan owes for one month, from the month its interest starts.
 * @param {{ outstanding: number, annualRate: number, monthsSinceGranted: number, startsAfterMonths: number, monthsPerYear: number }} loan outstanding in centimes
 * @returns {number} in centimes, 0 while the loan is still in its grace period
 */
export function monthlyInterestOf({ outstanding, annualRate, monthsSinceGranted, startsAfterMonths, monthsPerYear }) {
  if (monthsSinceGranted < startsAfterMonths) return 0;
  return rateOfCentimes(outstanding, annualRate, 1, monthsPerYear);
}

/**
 * What a company pays back of a loan this month: its profit of the month, no more than it owes and than its cash holds, and nothing in a month it lost.
 * @param {{ outstanding: number, monthResult: number, cash: number }} params centimes
 * @returns {number} centimes
 */
export function repaymentOf({ outstanding, monthResult, cash }) {
  return Math.max(0, Math.min(outstanding, monthResult, cash));
}

/**
 * The price of a share of a company now, in euros: its equity over its shares, never under the minimum (see CompanyAidCatalog.js). A company with no share yet has the nominal price.
 * @param {{ equity: number, totalShares: number }} params the equity in euros (it may be below nothing), the shares issued
 * @returns {number}
 */
export function sharePriceOf({ equity, totalShares }) {
  if (!(totalShares > 0)) return SHARE_NOMINAL_VALUE;
  return Math.max(MINIMUM_SHARE_PRICE, equity / totalShares);
}

/**
 * How many shares a contribution buys at the price of a share (`sharePriceOf`), to six decimals. Computed from the equity and the shares, not from the price: the price is a
 * quotient, and cutting it first would move the count.
 * @param {{ amount: number, equity: number, totalShares: number }} params euros
 * @returns {number}
 */
export function sharesBoughtBy({ amount, equity, totalShares }) {
  if (!(amount > 0)) throw new Error(`[company-aid] shares are bought with an amount above 0, got ${amount}`);
  const price = sharePriceOf({ equity, totalShares });
  const atEquity = totalShares > 0 && price > MINIMUM_SHARE_PRICE;
  const units = atEquity
    ? roundQuotient([toCentimes(amount), toShareUnits(totalShares)], [toCentimes(equity)])
    : roundQuotient([toCentimes(amount), SHARE_UNITS], [toCentimes(price)]);
  return units / SHARE_UNITS;
}

/**
 * What shares of a company are worth now (`sharePriceOf`), to the centime. Computed from the equity and the shares, for the reason `sharesBoughtBy` gives.
 * @param {{ shares: number, equity: number, totalShares: number }} params the equity in euros
 * @returns {number} centimes
 */
export function valueOfShares({ shares, equity, totalShares }) {
  const price = sharePriceOf({ equity, totalShares });
  const atEquity = totalShares > 0 && price > MINIMUM_SHARE_PRICE;
  return atEquity
    ? roundQuotient([toCentimes(equity), toShareUnits(shares)], [toShareUnits(totalShares)])
    : roundQuotient([toCentimes(price), toShareUnits(shares)], [SHARE_UNITS]);
}

/**
 * The stake the city holds in a company: the shares it holds over all the shares.
 * @param {{ shareholderShares: number, totalShares: number }} params
 * @returns {number} a fraction, 0 for a company with no share
 */
export function stakeOf({ shareholderShares, totalShares }) {
  return totalShares > 0 ? Math.min(1, shareholderShares / totalShares) : 0;
}

/**
 * The dividend a company pays its shareholder city for a year: the stake in what the company can distribute (the result of the year, no more than what it has made in all, so
 * nothing while it carries losses) at the payout rate, and no more than the cash it holds.
 * @param {{ shares: number, totalShares: number, payoutRate: number, yearResult: number, accumulatedResult: number, cash: number }} params `shares`: the holder's; results and cash in centimes
 * @returns {number} centimes
 */
export function dividendOf({ shares, totalShares, payoutRate, yearResult, accumulatedResult, cash }) {
  const distributable = Math.min(yearResult, accumulatedResult);
  if (!(distributable > 0) || !(shares > 0) || !(totalShares > 0) || !(cash > 0)) return 0;
  const held = toShareUnits(Math.min(shares, totalShares));
  return Math.min(roundQuotient([distributable, held, toBasisPoints(payoutRate)], [toShareUnits(totalShares), BASIS_POINTS]), cash);
}
