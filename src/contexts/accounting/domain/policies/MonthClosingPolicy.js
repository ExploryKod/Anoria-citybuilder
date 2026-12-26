/**
 * What the closing of a month writes for the books (the opérations diverses, see PcgJournalCatalog): the variation of an account's stock and the
 * depreciation of the owner's constructions. Both are read from the journal and from the live figures, and each is written once per month.
 *
 * Sums are in centimes, so the figures are exact.
 */

import { accountKeyOf } from './AccountKeyPolicy.js';
import { isOperationDiverse, odLegsOf } from '../../../../shared/accounting-catalog/PcgJournalCatalog.js';
import { roundQuotient } from '../../../../shared/money/fixedPoint.js';
import { MONTHS_PER_YEAR } from '../../../../shared/time/TimeCalendar.js';

const toCentimes = (amount) => Math.round(amount * 100);
const greatestCommonDivisor = (a, b) => (b === 0 ? a : greatestCommonDivisor(b, a % b));

/** The words a construction line starts its description with, followed by the building's type (see PlaceBuildingWithPayment). */
const CONSTRUCTION_MARKER = 'Building: ';

/**
 * @param {{ description?: string }} line a `construction` line
 * @returns {string | null} the type of the building it paid for, null when the line does not say
 */
export function buildingTypeOfConstruction(line) {
  return typeof line.description === 'string' && line.description.startsWith(CONSTRUCTION_MARKER) ? line.description.slice(CONSTRUCTION_MARKER.length).trim() : null;
}

/** The lines that make what a building cost, and which way; the delivery of its site costs nothing and says when it stood. */
const CONSTRUCTION_SIGNS = Object.freeze({ construction: 1, od_site_materials: 1, od_site_delivered: 0, od_house_delivered: 1, construction_refund: -1 });

/**
 * What a journal line adds to a building: its cost, and the month it was built, the latest its lines name (a site is paid over months and stands at the last).
 * @param {{ type: string, amount: number, year: number, month: number, buildingInstanceId?: string | null }} line
 * @returns {{ centimes: number, builtKey: number | null } | null} null for a line that is not of a building; `builtKey`: null for a refund
 */
export function constructionPartOf(line) {
  const sign = CONSTRUCTION_SIGNS[line.type];
  if (sign === undefined || !line.buildingInstanceId) return null;
  if (!Number.isInteger(line.year) || !Number.isInteger(line.month)) throw new Error(`[ledger] the ${line.type} line of building ${line.buildingInstanceId} has no year and month`);
  return { centimes: sign * Math.round(line.amount * 100), builtKey: sign < 0 ? null : line.year * MONTHS_PER_YEAR + (line.month - 1) };
}

/** The later of two months, either of them unknown. */
export const latestMonth = (a, b) => (a === null || b === null ? (a ?? b) : Math.max(a, b));

/**
 * What the books carry per building of the fixed assets (213), in centimes: the net of the opérations diverses that moved it (the contribution, the
 * disposal) and of the purged years' carried figures. Only a building with something left is in the map.
 * @param {Array<object>} entries the journal lines
 * @param {string} buildingId the owner
 * @param {string | null} accountKind
 * @returns {Map<string, number>}
 */
export function postedAssetsOf(entries, buildingId, accountKind) {
  const accountKey = accountKeyOf({ accountBuildingId: buildingId, accountKind });
  const posted = new Map();
  const add = (id, centimes) => posted.set(id, (posted.get(id) ?? 0) + centimes);
  for (const entry of entries) {
    if (accountKeyOf(entry) !== accountKey) continue;
    if (entry.type === 'year_closing') {
      for (const [id, amount] of Object.entries(entry.closing.assets ?? {})) add(id, toCentimes(amount));
    } else if (isOperationDiverse(entry.type) && entry.buildingInstanceId) {
      const { debit, credit } = odLegsOf(entry.type);
      if (debit === '213') add(entry.buildingInstanceId, toCentimes(entry.amount));
      else if (credit === '213') add(entry.buildingInstanceId, -toCentimes(entry.amount));
    }
  }
  return new Map([...posted].filter(([, centimes]) => centimes !== 0));
}

/**
 * What the closings already posted of an account's stock: the sum of its variations (the stock accounts, 37 and 35, debit minus credit).
 * @param {Array<{ type: string, amount: number, accountBuildingId: string | null, accountKind?: string | null }>} entries the journal lines
 * @param {string} buildingId
 * @param {string | null} accountKind
 * @returns {number} in centimes
 */
export function postedStockOf(entries, buildingId, accountKind) {
  const accountKey = accountKeyOf({ accountBuildingId: buildingId, accountKind });
  let posted = 0;
  for (const entry of entries) {
    if (accountKeyOf(entry) !== accountKey) continue;
    // The variations of the years a purge closed are carried by their à-nouveaux.
    if (entry.type === 'year_closing') {
      for (const leg of entry.legs) if (leg.account === '37' || leg.account === '35') posted += leg.debit - leg.credit;
      continue;
    }
    if (!isOperationDiverse(entry.type)) continue;
    const { debit, credit } = odLegsOf(entry.type);
    if (debit === '37' || debit === '35') posted += toCentimes(entry.amount);
    else if (credit === '37' || credit === '35') posted -= toCentimes(entry.amount);
  }
  return posted;
}

/**
 * The variation of stock to post: what the stock is worth now less what the closings posted so far. Nothing when it did not move.
 * @param {{ live: number, posted: number, nature: 'merchandise' | 'production' }} stock `live` and `posted` in centimes; `nature`: goods bought and resold, or goods made
 * @returns {{ type: string, amount: number } | null} `amount` in euros
 */
export function stockVariationOf({ live, posted, nature }) {
  if (nature !== 'merchandise' && nature !== 'production') throw new Error(`[closing] the stock of an account is of goods bought and resold or of goods made, got "${nature}"`);
  const delta = live - posted;
  if (delta === 0) return null;
  return { type: `od_stock_${delta > 0 ? 'up' : 'down'}_${nature}`, amount: Math.abs(delta) / 100 };
}

/**
 * What the owner's books must do, building by building, to follow the buildings it holds: one that is new to it is a contribution of the city (213 against
 * the capital); one that is gone leaves (its depreciation so far is released and what it was still worth is a loss). The books say what they carry per
 * building (`posted`, from the opérations diverses already written and the purged years' carried balances), the buildings say what they should.
 * A building that came and went between two closings was never in the books: nothing is written for it.
 * @param {{ closingKey: number, constructions: ReadonlyArray<{ buildingId: string, cost: number, builtKey: number, years: number, held: boolean }>, posted: ReadonlyMap<string, number> }} params
 *   months as `year × 12 + monthIndex`; `cost` in euros; `posted`: the fixed assets (213) the books carry per building, in centimes
 * @param {number} monthsPerYear
 * @returns {Array<{ buildingId: string, kind: 'contribution' | 'disposal', cost: number, released: number, loss: number }>} in centimes
 */
export function assetMovementsOf({ closingKey, constructions, posted }, monthsPerYear) {
  const movements = [];
  for (const { buildingId, cost, builtKey, years, held } of constructions) {
    const carried = posted.get(buildingId) ?? 0;
    if (held && carried === 0) {
      movements.push({ buildingId, kind: 'contribution', cost: toCentimes(cost), released: 0, loss: 0 });
    } else if (!held && carried > 0) {
      // What the building lost up to the previous closing, the one that last depreciated it.
      const life = years * monthsPerYear;
      const elapsed = Math.min(Math.max(closingKey - 1 - builtKey, 0), life);
      const released = Math.min(carried, Math.round((carried * elapsed) / life));
      movements.push({ buildingId, kind: 'disposal', cost: carried, released, loss: carried - released });
    }
  }
  return movements;
}

/**
 * The depreciation of the month: each building the owner holds loses its cost over its life, one dotation a month from the month after it was built, until it
 * is worth nothing.
 * @param {{ closingKey: number, constructions: ReadonlyArray<{ cost: number, builtKey: number, years: number }> }} params months as `year × 12 + monthIndex`;
 *   `cost` in euros; `years` the life of the building
 * @param {number} monthsPerYear
 * @returns {number} the month's dotation in centimes
 */
export function monthlyDepreciationOf({ closingKey, constructions }, monthsPerYear) {
  // What is depreciated this month, summed life by life, so that the fractions are added exactly and rounded once.
  const byLife = new Map();
  for (const { cost, builtKey, years } of constructions) {
    const elapsed = closingKey - builtKey;
    const life = years * monthsPerYear;
    if (elapsed >= 1 && elapsed <= life) byLife.set(life, (byLife.get(life) ?? 0) + toCentimes(cost));
  }
  const common = [...byLife.keys()].reduce((multiple, life) => (multiple / greatestCommonDivisor(multiple, life)) * life, 1);
  const numerator = [...byLife].reduce((sum, [life, centimes]) => sum + centimes * (common / life), 0);
  return roundQuotient([numerator], [common]);
}
