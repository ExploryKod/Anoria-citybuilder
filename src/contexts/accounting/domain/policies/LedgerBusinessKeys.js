import {
  buildInfoMovementBusinessKey,
  infoJournalTypeFor,
  isInfoPseudoMovementType,
} from './LedgerInformativeTypePolicy.js';

export {
  buildInfoMovementBusinessKey,
  infoJournalTypeFor,
  isInfoPseudoMovementType,
};

/** Types with at most one persisted entry per civil month. */
const MONTHLY_IDEMPOTENT_TYPES = new Set([
  'salary',
  'unemployment_benefit',
  'sickness_benefit',
  'household_sickness_benefit',
  'insurance_benefit',
  'household_insurance_benefit',
  'payroll_tax',
  'maintenance',
]);

/** Types with at most one entry per civil year. */
const YEARLY_IDEMPOTENT_TYPES = new Set(['housing_tax']);

const LOAN_INSTALLMENT_TYPES = new Set(['loan_interest', 'loan_repayment', 'loan_arrears_interest_paid', 'od_loan_interest_due']);

/**
 * Idempotence key for one loan installment (interest or principal) per game turn.
 * @param {'loan_interest' | 'loan_repayment'} type
 * @param {string} loanId
 * @param {number} turn
 * @returns {string | null}
 */
export function buildLoanInstallmentBusinessKey(type, loanId, turn) {
  if (!LOAN_INSTALLMENT_TYPES.has(type)) {
    return null;
  }
  if (!loanId || typeof turn !== 'number' || Number.isNaN(turn)) {
    return null;
  }
  return `${type}:${loanId}:${turn}`;
}

/**
 * @param {'loan_interest' | 'loan_repayment'} sourceType
 * @param {string} loanId
 * @param {number} turn
 * @returns {string | null}
 * @deprecated Renamed — use buildInfoMovementBusinessKey
 */
export function buildLoanDefaultInstallmentBusinessKey(sourceType, loanId, turn) {
  return buildInfoMovementBusinessKey(sourceType, loanId, turn);
}

/**
 * Idempotence key for a single loan capital draw (contract).
 * @param {string} loanId
 * @returns {string | null}
 */
export function buildLoanCapitalBusinessKey(loanId) {
  if (!loanId) {
    return null;
  }
  return `loan_capital:${loanId}`;
}

const LOAN_LENDER_TYPES = new Set(['loan_capital_lent', 'loan_interest_received', 'loan_repayment_received']);

/**
 * Idempotence key for the lender's own mirror of a loan movement — a different key from the city's own
 * (buildLoanCapitalBusinessKey/buildLoanInstallmentBusinessKey) so the two accounts' lines of the same event are
 * two distinct, independently-deduped rows, never one refusing the other as a duplicate.
 * @param {'loan_capital_lent' | 'loan_interest_received' | 'loan_repayment_received'} type
 * @param {string} loanId
 * @param {number} [turn] required for the per-turn installment types, not for the once-only capital draw
 * @returns {string | null}
 */
export function buildLoanLenderBusinessKey(type, loanId, turn) {
  if (!LOAN_LENDER_TYPES.has(type) || !loanId) {
    return null;
  }
  if (type === 'loan_capital_lent') {
    return `${type}:${loanId}`;
  }
  if (typeof turn !== 'number' || Number.isNaN(turn)) {
    return null;
  }
  return `${type}:${loanId}:${turn}`;
}

/**
 * Idempotence key for one house's own housing tax payment (`housing_tax_paid`, its personal account's debit mirror
 * of the city's lump `housing_tax` credit), per civil year.
 * @param {string} houseId
 * @param {number} year
 * @param {string} hamletId
 * @returns {string | null}
 */
export function buildHousingTaxPaymentBusinessKey(houseId, year, hamletId) {
  if (!houseId || !hamletId || typeof year !== 'number') {
    return null;
  }
  return `housing_tax_paid:${hamletId}:${houseId}:${year}`;
}

/**
 * Idempotence key for one house's deposit interest at one bank, per civil month — the household side and the
 * bank's own mirror share the same pair and month, so each gets its own key (the `side` suffix) rather than one
 * refusing the other as a duplicate.
 * @param {'od_deposit_interest_credited' | 'od_deposit_interest_owed'} type (DEPOSIT_INTEREST_TYPES, DepositBalancePolicy.js)
 * @param {string} houseId
 * @param {string} bankId
 * @param {number} year
 * @param {number} monthIndex
 * @returns {string | null}
 */
export function buildDepositInterestBusinessKey(type, houseId, bankId, year, monthIndex) {
  if (!houseId || !bankId || typeof year !== 'number' || typeof monthIndex !== 'number') {
    return null;
  }
  return `${type}:${houseId}:${bankId}:${year}:${monthIndex}`;
}

/**
 * Idempotence key for one house's rent in one month: the due line and the payment (and its mirror at the owner's) each get their own.
 * @param {'info_rent_due' | 'info_rent_written_off' | 'rent_paid' | 'rent_received' | 'premises_rent_paid' | 'premises_rent_received' | 'premises_rent_debt_paid' | 'premises_rent_debt_received' | 'od_payable_premises_rent' | 'od_receivable_premises_rent' | 'housing_aid' | 'housing_aid_received' | 'od_state_arrears_housing_aid'} type
 * @param {string} tenantId
 * @param {string} landlordId
 * @param {number} year
 * @param {number} monthIndex
 * @returns {string | null}
 */
export function buildRentBusinessKey(type, tenantId, landlordId, year, monthIndex) {
  if (!tenantId || !landlordId || typeof year !== 'number' || typeof monthIndex !== 'number') {
    return null;
  }
  return `${type}:${tenantId}:${landlordId}:${year}:${monthIndex}`;
}

/**
 * Idempotence key for initial capital journal line (turn 0).
 * @returns {string}
 */
export function buildCapitalFundsBusinessKey() {
  return 'capital_funds:0';
}

/**
 * Idempotence key for one commercial route opening fee per partner.
 * @param {string} partnerId
 * @returns {string | null}
 */
export function buildCommercialRouteBusinessKey(partnerId) {
  if (!partnerId) {
    return null;
  }
  return `commercial_route:${partnerId}`;
}

/**
 * One service line of a month: a house's share (service_purchase) or a company's sale (service_sales), per service and
 * per pair of company and house. The line names its holder and its counterparty, so the pair is keyed once.
 * @param {string} kind
 * @param {string} holderId
 * @param {string} counterpartyId
 * @param {string} service
 * @param {{ year: number, monthIndex: number }} timeInfo
 * @param {string} hamletId
 * @returns {string}
 */
export function buildServiceLineBusinessKey(kind, holderId, counterpartyId, service, timeInfo, hamletId) {
  if (!kind || !counterpartyId || !service || !hamletId || typeof timeInfo?.year !== 'number') {
    throw new Error('[journal] a service line needs its kind, both parties, its service, its month and its hamlet');
  }
  return `${kind}:${hamletId}:${timeInfo.year}:${timeInfo.monthIndex}:${service}:${holderId ?? 'city'}:${counterpartyId}`;
}

/**
 * Idempotence key for one monthly line of one building (its sales, purchases, charges, upkeep or subsidy): once per month.
 * @param {string} kind a producer line kind (see ProducerChargePolicy)
 * @param {string} buildingId
 * @param {{ year: number, monthIndex: number }} timeInfo the month that was delivered
 * @param {string} hamletId
 * @returns {string}
 */
export function buildProducerLineBusinessKey(kind, buildingId, timeInfo, hamletId) {
  if (!kind || !buildingId || !hamletId || typeof timeInfo?.year !== 'number') {
    throw new Error('[journal] a producer line needs its kind, its building, its month and its hamlet');
  }
  return `${kind}:${hamletId}:${buildingId}:${timeInfo.year}:${timeInfo.monthIndex}`;
}

/**
 * Idempotence key for one trade line of one pair of the chain for one month: the seller's sale (`producer_revenue`) and the
 * buyer's purchase (`producer_purchase`) are each written once per month and per counterparty.
 * @param {string} kind
 * @param {string} holderId the company whose account the line moves
 * @param {string | null} counterpartyId the other company, or null for the houses
 * @param {{ year: number, monthIndex: number }} timeInfo
 * @param {string} hamletId
 * @param {string} [good] the good a goods trade line is about (a pair trades several goods; one line each): absent for the lines that are no trade of goods (wages)
 * @returns {string}
 */
export function buildTradeLineBusinessKey(kind, holderId, counterpartyId, timeInfo, hamletId, good = null) {
  if (!kind || !holderId || !hamletId || typeof timeInfo?.year !== 'number') {
    throw new Error('[journal] a trade line needs its kind, its company, its month and its hamlet');
  }
  const trade = `${kind}:${hamletId}:${holderId}:${counterpartyId ?? 'houses'}:${timeInfo.year}:${timeInfo.monthIndex}`;
  return good ? `${trade}:${good}` : trade;
}

/**
 * Idempotence key for one contribution payment per news item.
 * @param {string} newsItemId
 * @returns {string | null}
 */
export function buildContributionBusinessKey(newsItemId) {
  if (!newsItemId) {
    return null;
  }
  return `contribution:news:${newsItemId}`;
}




/**
 * @param {string} type
 * @param {{ year: number, monthIndex: number }} timeInfo
 * @returns {string | null}
 */
export function buildLedgerBusinessKey(type, timeInfo, hamletId) {
  if (!timeInfo || typeof timeInfo.year !== 'number') {
    return null;
  }
  if (MONTHLY_IDEMPOTENT_TYPES.has(type)) {
    // A monthly charge is per hamlet: each hamlet pays its own maintenance and salaries for the same month.
    if (!hamletId) {
      throw new Error(`[journal] monthly ${type} needs the hamlet it is charged to`);
    }
    return `${type}:${hamletId}:${timeInfo.year}:${timeInfo.monthIndex}`;
  }
  if (YEARLY_IDEMPOTENT_TYPES.has(type)) {
    // A yearly charge is per hamlet too: its base is that hamlet's houses.
    if (!hamletId) {
      throw new Error(`[journal] yearly ${type} needs the hamlet it is charged to`);
    }
    return `${type}:${hamletId}:${timeInfo.year}`;
  }
  return null;
}

/**
 * Rebuild businessKey from a persisted row (hydrate / legacy exports).
 * @param {object} row
 * @returns {string | null}
 */
export function inferBusinessKeyFromRow(row) {
  if (row.businessKey) {
    return row.businessKey;
  }
  if (row.year == null) {
    return null;
  }
  const monthIndex =
    typeof row.monthIndex === 'number'
      ? row.monthIndex
      : typeof row.month === 'number'
        ? row.month - 1
        : null;

  if (MONTHLY_IDEMPOTENT_TYPES.has(row.type) && monthIndex != null) {
    return `${row.type}:${row.hamletId}:${row.year}:${monthIndex}`;
  }
  if (YEARLY_IDEMPOTENT_TYPES.has(row.type)) {
    return `${row.type}:${row.hamletId}:${row.year}`;
  }
  return null;
}
