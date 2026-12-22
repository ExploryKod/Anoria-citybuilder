/**
 * The economy of a hamlet read from the totals of its journal, account by account, in the manner of the national accounts: what it produces (the gross domestic product by the
 * value added), what its debts are, and who holds them. Nothing is stored: the figures are sums of the fold's totals (see LegsFold.totalsByAccount), read on demand.
 *
 * - **Value added** of a company (or of a house's business): its production (sales 70x, the variation of its stock of production 71x) less what it consumed to make it (purchases 60x,
 *   the variation of the stock bought 6037, external services 61x and 62x). The sales between two companies cancel: only what is made at each step is counted. The administration's own
 *   output has no price: it is counted at its cost, the pay of its staff (64x). A household is not a producer here: what it buys is the final sale of a company, already counted.
 * - **Public debt**: what the city owes (its loans 164, its overdraft, its suppliers 401). The net debt takes off what it holds that can be turned into money (its cash, what it is
 *   owed 411, the loans of working capital it granted its companies 274, which come back), never its holdings in companies (261): that capital is not liquid, and the companies it was lent to may be in debt themselves. The holdings are told apart.
 * - **Debt of the companies**: their loans, overdrafts and unpaid charges (the payable accounts), in all their accounts.
 *
 * Sums are in centimes, so the figures are exact.
 */

import { PERSONAL_ACCOUNT, isBusinessAccount, isCentralBankAccount } from './AccountKeyPolicy.js';
import { CASH_ACCOUNTS } from './EntryLegsPolicy.js';

/** The accounts of what a company owes and has not paid: wages, contributions, taxes, suppliers. */
const OPERATING_DEBT_ACCOUNTS = Object.freeze(['401', '421', '431', '444', '447']);

/** @typedef {Map<string, { debit: number, credit: number }>} AccountTotals */

/** @param {string | null} accountKey @returns {'city' | 'centralBank' | 'household' | 'business' | 'company'} the sort of account a key names */
export function sortOfAccount(accountKey) {
  if (accountKey === null) return 'city';
  // The State's central bank is an institution of the State, no company: it makes no value added and owes no private debt.
  if (isCentralBankAccount(accountKey)) return 'centralBank';
  if (accountKey.endsWith(`/${PERSONAL_ACCOUNT}`)) return 'household';
  const kind = accountKey.includes('/') ? accountKey.slice(accountKey.indexOf('/') + 1) : null;
  return kind !== null && isBusinessAccount(kind) ? 'business' : 'company';
}

/** @param {AccountTotals} totals @param {string} prefix the comptes that start with it @param {'debit' | 'credit'} side the side counted up @returns {number} centimes */
export const net = (totals, prefix, side) => {
  let sum = 0;
  for (const [account, total] of totals) {
    if (!account.startsWith(prefix)) continue;
    sum += side === 'credit' ? total.credit - total.debit : total.debit - total.credit;
  }
  return sum;
};

/**
 * The months of accounts the economy needs before its product is measured: companies just founded spend more than they have sold, so their value added is below nothing, and
 * annualised it says nothing of the economy. Until then the economy is "not measured yet" (first values, to tune by playing).
 */
export const MINIMUM_MEASURED_MONTHS = 6;

/** What an account holds in cash: the balance of the cash accounts, each exactly (515 is not 5151, a bank's reserves). @param {AccountTotals} totals @returns {number} centimes */
const cashOf = (totals) => {
  let sum = 0;
  for (const account of CASH_ACCOUNTS) {
    const total = totals?.get(account);
    if (total) sum += total.debit - total.credit;
  }
  return sum;
};

/**
 * The value added of one producing account, in centimes.
 * @param {AccountTotals} totals
 * @returns {number}
 */
export function valueAddedOf(totals) {
  const production = net(totals, '70', 'credit') + net(totals, '71', 'credit');
  const consumption = net(totals, '60', 'debit') + net(totals, '61', 'debit') + net(totals, '62', 'debit');
  return production - consumption;
}

/**
 * @param {Map<string | null, AccountTotals>} byAccount the totals of the year, by account key
 * @returns {{ valueAdded: number, publicOutput: number, gdp: number, companies: number }} in centimes; `companies` is how many accounts produce
 */
export function domesticProductOf(byAccount) {
  let valueAdded = 0;
  let publicOutput = 0;
  let companies = 0;
  for (const [accountKey, totals] of byAccount) {
    const sort = sortOfAccount(accountKey);
    if (sort === 'company' || sort === 'business') {
      valueAdded += valueAddedOf(totals);
      companies += 1;
    } else if (sort === 'city') {
      publicOutput += net(totals, '64', 'debit');
    }
  }
  return { valueAdded, publicOutput, gdp: valueAdded + publicOutput, companies };
}

/**
 * The public debt of the hamlet's city account, and the assets set against it.
 * @param {AccountTotals} cityTotals the totals of the city's account up to now
 * @param {{ loans: Array<{ amount: number, lenderBuildingId?: string | null }> }} portfolio the loans still running (principal left, in euros)
 * @returns {{ loans: number, overdraft: number, suppliers: number, gross: number, cash: number, receivables: number, loansGranted: number, holdings: number, net: number, domesticLoans: number }} in centimes;
 *   `net` is negative when the city holds more than it owes (a net creditor, like a sovereign fund)
 */
export function publicDebtOf(cityTotals, portfolio) {
  const cashBalance = cashOf(cityTotals);
  const loans = Math.round(portfolio.loans.reduce((sum, loan) => sum + loan.amount, 0) * 100);
  const domesticLoans = Math.round(portfolio.loans.filter((loan) => loan.lenderBuildingId).reduce((sum, loan) => sum + loan.amount, 0) * 100);
  const overdraft = Math.max(0, -cashBalance);
  const suppliers = Math.max(0, net(cityTotals, '401', 'credit'));
  const unpaidInterest = Math.max(0, net(cityTotals, '1688', 'credit'));
  const gross = loans + overdraft + suppliers + unpaidInterest;
  const cash = Math.max(0, cashBalance);
  const receivables = Math.max(0, net(cityTotals, '411', 'debit'));
  const loansGranted = Math.max(0, net(cityTotals, '274', 'debit'));
  const holdings = Math.max(0, net(cityTotals, '261', 'debit'));
  return { loans, overdraft, suppliers, unpaidInterest, gross, cash, receivables, loansGranted, holdings, net: gross - cash - receivables - loansGranted, domesticLoans };
}

/**
 * What the companies owe, in all their accounts: loans, overdrafts and unpaid charges; and what the other sectors hold in cash: the households on their personal accounts (their
 * savings) and the companies with money on theirs. The money of the game is one stock: what the city is short of is held by them, and it is what funds its debt.
 * @param {Map<string | null, AccountTotals>} byAccount the totals up to now, by account key
 * @returns {{ loans: number, overdrafts: number, unpaid: number, total: number, indebted: number, companies: number, householdSavings: number, companyCash: number }} in centimes; `indebted` is how many companies are in overdraft
 */
export function privateDebtOf(byAccount) {
  let loans = 0;
  let overdrafts = 0;
  let unpaid = 0;
  let indebted = 0;
  let companies = 0;
  let householdSavings = 0;
  let companyCash = 0;
  for (const [accountKey, totals] of byAccount) {
    const sort = sortOfAccount(accountKey);
    const cash = cashOf(totals);
    if (sort === 'household') {
      householdSavings += Math.max(0, cash);
      continue;
    }
    if (sort === 'city' || sort === 'centralBank') continue;
    companies += 1;
    companyCash += Math.max(0, cash);
    loans += Math.max(0, net(totals, '164', 'credit'));
    if (cash < 0) {
      overdrafts += -cash;
      indebted += 1;
    }
    for (const account of OPERATING_DEBT_ACCOUNTS) unpaid += Math.max(0, net(totals, account, 'credit'));
  }
  return { loans, overdrafts, unpaid, total: loans + overdrafts + unpaid, indebted, companies, householdSavings, companyCash };
}

/**
 * The interest the city paid in the year to lenders outside the game: the interest it paid (class 66) in proportion to the part of its loans no bank of the game lent. A lender that is
 * a bank of the game is domestic: the interest stays in the economy. It is the part of the product that leaves, which makes the national income smaller than the domestic product.
 * @param {AccountTotals} cityYearTotals the totals of the city's account for the year
 * @param {{ loans: number, domesticLoans: number }} debt in centimes
 * @returns {number} in centimes
 */
export function externalInterestOf(cityYearTotals, debt) {
  if (!(debt.loans > 0)) return 0;
  return Math.round((net(cityYearTotals, '66', 'debit') * (debt.loans - debt.domesticLoans)) / debt.loans);
}
