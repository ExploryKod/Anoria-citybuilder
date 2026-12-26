import { MONTHS_PER_YEAR } from '../../../../shared/time/TimeCalendar.js';

const toCentimes = (amount) => Math.round(amount * 100);
const fromCentimes = (centimes) => centimes / 100;

/**
 * What every house owes the owner (the mayor's house), derived from the journal and never stored: a month's rent is written when it falls due
 * (`info_rent_due`, whether or not the house can pay it), what is paid is `rent_paid` on the house's personal account. The debt of a house is
 * what fell due less what it paid.
 * @param {Array<{ type: string, amount: number, accountBuildingId?: string | null, counterpartyBuildingId?: string | null }>} entries the journal lines
 * @returns {Map<string, number>} each house's debt in euros, only the houses that ever owed a rent
 */
export function rentDebtsOf(entries) {
  const centimes = new Map();
  for (const entry of entries) {
    if (entry.type === 'info_rent_due' && entry.counterpartyBuildingId) {
      centimes.set(entry.counterpartyBuildingId, (centimes.get(entry.counterpartyBuildingId) ?? 0) + toCentimes(entry.amount));
    } else if (entry.type === 'rent_paid' && entry.accountBuildingId) {
      centimes.set(entry.accountBuildingId, (centimes.get(entry.accountBuildingId) ?? 0) - toCentimes(entry.amount));
    } else if (entry.type === 'info_rent_written_off' && entry.counterpartyBuildingId) {
      centimes.set(entry.counterpartyBuildingId, (centimes.get(entry.counterpartyBuildingId) ?? 0) - toCentimes(entry.amount));
    }
  }
  return new Map([...centimes].map(([houseId, value]) => [houseId, fromCentimes(value)]));
}

/**
 * For each house, the number of months in a row (up to the latest settled one) that it ended with a rent debt: a month's balance is what fell due
 * less what was paid up to its end. A house that settled all its debt is at 0 and is left out.
 * @param {Array<{ type: string, year?: number, month?: number, amount: number, accountBuildingId?: string | null, counterpartyBuildingId?: string | null }>} entries the journal lines
 * @returns {Map<string, number>}
 */
export function rentArrearsMonthsByHouse(entries) {
  const monthlyCentimes = new Map(); // houseId -> Map(monthKey -> change of the debt)
  const add = (houseId, entry, change) => {
    if (!Number.isInteger(entry.year) || !Number.isInteger(entry.month)) throw new Error(`[rent] the ${entry.type} line of house ${houseId} has no year and month`);
    const months = monthlyCentimes.get(houseId) ?? new Map();
    const key = entry.year * 100 + entry.month;
    months.set(key, (months.get(key) ?? 0) + change);
    monthlyCentimes.set(houseId, months);
  };
  for (const entry of entries) {
    if (entry.type === 'info_rent_due' && entry.counterpartyBuildingId) add(entry.counterpartyBuildingId, entry, toCentimes(entry.amount));
    else if (entry.type === 'rent_paid' && entry.accountBuildingId) add(entry.accountBuildingId, entry, -toCentimes(entry.amount));
    else if (entry.type === 'info_rent_written_off' && entry.counterpartyBuildingId) add(entry.counterpartyBuildingId, entry, -toCentimes(entry.amount));
  }
  const arrears = new Map();
  for (const [houseId, months] of monthlyCentimes) {
    let balance = 0;
    let inArrears = 0;
    for (const key of [...months.keys()].sort((a, b) => a - b)) {
      balance += months.get(key);
      inArrears = balance > 0 ? inArrears + 1 : 0;
    }
    if (inArrears > 0) arrears.set(houseId, inArrears);
  }
  return arrears;
}

/**
 * The rents the owner (the property company) asks this month: what it lives on, `yieldRate` of each house's rental value a year, and its costs. The owner bears the upkeep of every house it owns, vacant ones included, and covers it with the rents
 * of the houses that are lived in: what is left to it (once the hamlet's subsidy is taken off), plus its margin, is shared among them in proportion to their rental
 * value (rentalValue.js), so a house that rises in level pays more and the others less, and the total stays what the owner needs. The hamlet may cap the rents (rent
 * control): a year's rent may not exceed a share of the rental value, and the costs the rents do not cover are its loss. A rent is rounded up to the centime, so that it covers; a cap down.
 * @param {{ upkeepToCover: number, tenants: ReadonlyArray<{ id: string, rentalValue: number }>, margin: number, yieldRate: number, capRate: number | null }} params `yieldRate`: what the owner
 *   asks for itself, a fraction of the rental value a year; `capRate`: the rent control's ceiling, a fraction of the rental value a year, null when the hamlet sets none
 * @returns {{ rents: Record<string, number>, total: number, breakEvenTotal: number, capped: boolean, monthlyLoss: number }} `rents`: by house, euros a month; `breakEvenTotal`: what
 *   would just cover the costs; `capped`: whether the cap keeps a rent down; `monthlyLoss`: the costs it leaves the owner to bear each month (0 when none)
 */
export function rentQuoteOf({ upkeepToCover, tenants, margin, yieldRate, capRate }) {
  if (!(upkeepToCover >= 0)) throw new Error(`[rent] the upkeep to cover is an amount of at least 0, got ${upkeepToCover}`);
  if (!(margin >= 0)) throw new Error(`[rent] the owner's margin is a fraction of at least 0, got ${margin}`);
  if (!(yieldRate >= 0)) throw new Error(`[rent] the owner's yield is a fraction of at least 0, got ${yieldRate}`);
  if (capRate !== null && !(capRate >= 0)) throw new Error(`[rent] the rent cap is a fraction of at least 0 (or none), got ${capRate}`);
  let totalValue = 0;
  for (const { id, rentalValue } of tenants) {
    if (!(rentalValue > 0)) throw new Error(`[rent] house ${id} has no rental value: its rent cannot be told`);
    totalValue += rentalValue;
  }
  const rents = {};
  let asked = 0;
  let needed = 0;
  let capped = false;
  for (const { id, rentalValue } of tenants) {
    const breakEven = Math.max(0, Math.ceil(((upkeepToCover * (1 + margin) * rentalValue) / totalValue) * 100 - 1e-9));
    const uncapped = breakEven + Math.round((rentalValue * yieldRate * 100) / MONTHS_PER_YEAR);
    const cap = capRate === null ? uncapped : Math.floor(((rentalValue * capRate) / MONTHS_PER_YEAR) * 100 + 1e-9);
    const rent = Math.min(cap, uncapped);
    capped ||= rent < uncapped;
    rents[id] = fromCentimes(rent);
    asked += rent;
    needed += breakEven;
  }
  return { rents, total: fromCentimes(asked), breakEvenTotal: fromCentimes(needed), capped, monthlyLoss: fromCentimes(Math.max(0, needed - asked)) };
}

/**
 * The monthly rent of the premises a house's business works in: the share of the house's upkeep set aside for the activity, less the hamlet's subsidy on
 * the upkeep, plus the owner's margin, rounded up to the centime. It is not capped by the rent control, which protects households.
 * @param {{ upkeep: number, share: number, subsidyRate: number, margin: number }} premises `share`: the part of the house used by the business, a fraction
 * @returns {number}
 */
export function premisesRentOf({ upkeep, share, subsidyRate, margin }) {
  if (!(upkeep >= 0)) throw new Error(`[rent] the upkeep of the premises is an amount of at least 0, got ${upkeep}`);
  for (const [name, fraction] of Object.entries({ share, subsidyRate })) {
    if (!(fraction >= 0 && fraction <= 1)) throw new Error(`[rent] the ${name} of the premises is a fraction, got ${fraction}`);
  }
  if (!(margin >= 0)) throw new Error(`[rent] the owner's margin is a fraction of at least 0, got ${margin}`);
  return Math.max(0, Math.ceil(upkeep * share * (1 - subsidyRate) * (1 + margin) * 100 - 1e-9)) / 100;
}

/**
 * One house's rent for one month: the rent falls due, and the house pays what it owes (the debt it carries plus the month's rent) as far as its
 * money goes, never more than it has.
 * @param {{ rent: number, debt: number, funds: number }} month
 * @returns {{ due: number, paid: number, debtAfter: number }}
 */
export function rentOfMonth({ rent, debt, funds }) {
  if (!(rent >= 0) || !(debt >= 0)) throw new Error(`[rent] a rent and a debt are amounts of at least 0, got rent ${rent} and debt ${debt}`);
  const owed = toCentimes(debt) + toCentimes(rent);
  const paid = Math.min(owed, Math.max(0, toCentimes(funds)));
  return { due: rent, paid: fromCentimes(paid), debtAfter: fromCentimes(owed - paid) };
}
