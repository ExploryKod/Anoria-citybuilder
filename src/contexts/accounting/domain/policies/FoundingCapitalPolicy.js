/**
 * The founding capital of a company: what the city pays it when it is created so that it can start (its first wages, its upkeep or rent), as the company's
 * equity (capital, 101) against the city's holding in it (261). It is paid once and never repaid. Whether a company already has its capital is read from the
 * journal (a purged year carries it in the balance of account 101), never stored.
 *
 * Sums are in centimes, so the figures are exact.
 */

import { accountKeyOf } from './AccountKeyPolicy.js';
import { buildingMaintenanceCost } from './BuildingMaintenanceBreakdownPolicy.js';
import { FOUNDING_CAPITAL_MONTHS } from '../catalogs/PayableCatalog.js';
import { BUILDING_KIND_HOUSE, resolveBuildingKind } from '../../../../shared/building-identity/index.js';
import { premisesShareOf } from '../../../../shared/population/workforceQueries.js';
import { rateOfCentimes, toCentimes } from '../../../../shared/money/fixedPoint.js';

/**
 * @param {Array<{ type: string, accountBuildingId: string | null, accountKind?: string | null, legs?: Array<{ account: string }> }>} entries the journal lines
 * @returns {Set<string>} the accounts (see `accountKeyOf`) that already received their founding capital
 */
export function foundedAccountsOf(entries) {
  const founded = new Set();
  for (const entry of entries) {
    if (entry.type === 'company_capital_received' || entry.type === 'shareholder_capital_received' || entry.type === 'aid_loan_received') founded.add(accountKeyOf(entry));
    else if (entry.type === 'year_closing' && entry.accountBuildingId && entry.legs.some((leg) => leg.account === '101')) founded.add(accountKeyOf(entry));
  }
  return founded;
}

/**
 * The capital the city pays a company when it is created, for its charges: the months of them it has to hold without a sale.
 * @param {number} monthlyNeed what the company's month costs, in euros
 * @param {number} months
 * @returns {number} in centimes
 */
export function foundingCapitalOf(monthlyNeed, months) {
  if (!(months > 0)) throw new Error(`[founding] the months the capital must hold are a number above 0, got ${months}`);
  if (!(monthlyNeed >= 0)) throw new Error(`[founding] the monthly need of a company is an amount of at least 0, got ${monthlyNeed}`);
  return Math.round(monthlyNeed * months * 100);
}

/** What a month costs the business of a house, in euros: the rent of the share of the house it works in (0 for a house with no business). @param {string} houseType */
export const houseBusinessMonthlyNeedOf = (houseType) => buildingMaintenanceCost(houseType) * premisesShareOf(houseType);

/** The capital the city leaves in a house for its business, in euros; 0 for a building that is no house. @param {string} buildingType */
export function houseFoundingCapitalOf(buildingType) {
  if (resolveBuildingKind(buildingType) !== BUILDING_KIND_HOUSE) return 0;
  return foundingCapitalOf(houseBusinessMonthlyNeedOf(buildingType), FOUNDING_CAPITAL_MONTHS) / 100;
}

/**
 * The working capital the city finances for a company that carries a stock: the share the player's policy sets of what the stock is worth when full (see
 * CompanyAidCatalog.js). It is given in the forms the policy chooses (participation, loan, shareholder: see CompanyAidPolicy.splitWorkingCapital).
 * @param {number} stockValue what the stock it carries is worth when full, at cost, in euros (0 for a company that holds none)
 * @param {number} share the policy's `workingCapitalShare`
 * @returns {number} in centimes
 */
export function workingCapitalOf(stockValue, share) {
  if (!(stockValue >= 0)) throw new Error(`[founding] the stock a company carries is an amount of at least 0, got ${stockValue}`);
  if (!(share >= 0 && share <= 1)) throw new Error(`[founding] the working capital share is between 0 and 1, got ${share}`);
  return rateOfCentimes(toCentimes(stockValue), share);
}
