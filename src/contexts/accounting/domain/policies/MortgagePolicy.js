import { MORTGAGE_ACCOUNT, MORTGAGE_LOSS_ACCOUNT } from '../../../../shared/accounting-catalog/HousingFinanceCatalog.js';
import { MONTHS_PER_YEAR } from '../../../../shared/time/TimeCalendar.js';

/**
 * The loans the city makes to the households that have their house built (docs/gameplay/TENTS_AND_HOUSES.md). Everything is read from the journal: the contract is an informative line
 * (`info_mortgage_signed`), the money is lent as the works are billed (`mortgage_received`), the instalments start once the house stands (`info_mortgage_started`, whose amount is the
 * instalment). An instalment that is not paid is not added to anything: the loan lasts longer. Amounts are centimes, rates a fraction a year.
 */

const toCentimes = (euros) => Math.round(euros * 100);

/** The lines the state of a loan is read from. */
export const MORTGAGE_TYPES = Object.freeze(new Set([
  'info_mortgage_signed', 'info_mortgage_started', 'info_mortgage_missed', 'info_mortgage_deferred', 'info_mortgage_closed',
  'mortgage_received', 'mortgage_repaid', 'mortgage_interest_paid', 'od_mortgage_abandoned',
]));

/**
 * @typedef {object} Mortgage
 * @property {string} houseId
 * @property {number} principal the most the city lends
 * @property {number} rate
 * @property {number} months how long it was meant to last
 * @property {number} drawn what the city has lent so far
 * @property {number} repaid
 * @property {number} interest what it has cost so far
 * @property {number} owed
 * @property {number | null} instalment null until the house stands
 * @property {number | null} startedTurn
 * @property {number} missedInARow the instalments missed since the last one paid or put off
 * @property {number} missed
 * @property {number} paid how many instalments were paid
 * @property {number} signedTurn
 */

/**
 * The loans still running, by house.
 * @param {ReadonlyArray<object>} entries the journal lines, the latest first
 * @returns {Map<string, Mortgage>}
 */
export function mortgagesOf(entries) {
  const loans = new Map();
  for (let at = entries.length - 1; at >= 0; at -= 1) {
    const entry = entries[at];
    if (!MORTGAGE_TYPES.has(entry.type)) continue;
    const houseId = entry.accountBuildingId;
    if (entry.type === 'info_mortgage_signed') {
      if (loans.has(houseId)) throw new Error(`[mortgage] the household of ${houseId} signs a loan and already has one`);
      const { interestRate, durationMonths } = entry.loan ?? {};
      if (!(interestRate >= 0) || !Number.isInteger(durationMonths)) throw new Error(`[mortgage] the loan of ${houseId} does not give its rate and its duration`);
      loans.set(houseId, {
        houseId, principal: toCentimes(entry.amount), rate: interestRate, months: durationMonths, drawn: 0, repaid: 0, interest: 0, owed: 0, instalment: null, startedTurn: null,
        missedInARow: 0, missed: 0, paid: 0, signedTurn: entry.turn,
      });
      continue;
    }
    const loan = loans.get(houseId);
    if (!loan) throw new Error(`[mortgage] the line ${entry.type} (turn ${entry.turn}) is of no loan of ${houseId}`);
    const centimes = toCentimes(entry.amount);
    switch (entry.type) {
      case 'mortgage_received': loan.drawn += centimes; break;
      case 'info_mortgage_started': Object.assign(loan, { instalment: centimes, startedTurn: entry.turn }); break;
      case 'mortgage_repaid': loan.repaid += centimes; loan.paid += 1; loan.missedInARow = 0; break;
      case 'mortgage_interest_paid': loan.interest += centimes; break;
      case 'info_mortgage_missed': loan.missed += 1; loan.missedInARow += 1; break;
      case 'info_mortgage_deferred': loan.missedInARow = 0; break;
      case 'od_mortgage_abandoned': loan.repaid += centimes; break;
      case 'info_mortgage_closed': loans.delete(houseId); break;
      default: throw new Error(`[mortgage] "${entry.type}" says nothing of a loan`);
    }
    loan.owed = loan.drawn - loan.repaid;
  }
  return loans;
}

/** The interest of a month on what is owed. Whole numbers, so that the server finds the same centime. @param {{ owed: number, rate: number }} loan */
export function monthlyInterestOf({ owed, rate }) {
  const basisPoints = Math.round(rate * 10_000);
  const parts = 10_000 * MONTHS_PER_YEAR;
  return Math.floor((owed * basisPoints + parts / 2) / parts);
}

/** What the household pays each month: the same amount all along, rounded up so that the last one is the smallest. @param {{ principal: number, rate: number, months: number }} loan */
export function instalmentOf({ principal, rate, months }) {
  if (!Number.isInteger(months) || months < 1) throw new Error(`[mortgage] a loan lasts a whole number of months, got ${months}`);
  const monthly = rate / MONTHS_PER_YEAR;
  return Math.ceil(monthly === 0 ? principal / months : (principal * monthly) / (1 - (1 + monthly) ** -months) - 1e-9);
}

/** An instalment as it falls due: the interest first, then what it repays. @param {Mortgage} loan @returns {{ interest: number, principal: number, total: number }} */
export function dueOf(loan) {
  if (loan.instalment === null) throw new Error(`[mortgage] the loan of ${loan.houseId} has not started`);
  const interest = monthlyInterestOf(loan);
  const principal = Math.min(loan.owed, Math.max(1, loan.instalment - interest));
  return { interest, principal, total: interest + principal };
}

/** The instalments still to come, one by one, as if none were missed. @param {Mortgage} loan @returns {Array<{ interest: number, principal: number, left: number }>} */
export function scheduleOf(loan) {
  const lines = [];
  for (let owed = loan.owed; owed > 0;) {
    const { interest, principal } = dueOf({ ...loan, owed });
    owed -= principal;
    lines.push({ interest, principal, left: owed });
  }
  return lines;
}

/**
 * What of the envelope is not lent: the city keeps it aside, nothing else can spend it. What was lost with a household that left is used for good; what is repaid comes back.
 * @param {{ fund: number, fold: import('./LegsFold.js').LegsFold, hamletId: string }} params `fund`: what the player put in, in centimes
 */
export function fundLeftOf({ fund, fold, hamletId }) {
  const used = [MORTGAGE_ACCOUNT, MORTGAGE_LOSS_ACCOUNT].reduce((sum, account) => sum + fold.balanceOf(account, { hamletId, accountKey: null }), 0);
  return fund - used;
}

/** What the running loans have still to draw. @param {Iterable<Mortgage>} loans */
export function committedOf(loans) {
  return [...loans].filter(({ instalment }) => instalment === null).reduce((sum, { principal, drawn }) => sum + principal - drawn, 0);
}

/** How many months in a row each household has missed its instalment, those who missed none left out. @returns {Map<string, number>} */
export function mortgageMissedMonths(entries) {
  return new Map([...mortgagesOf(entries).values()].filter(({ missedInARow }) => missedInARow > 0).map(({ houseId, missedInARow }) => [houseId, missedInARow]));
}
