import { isRoadNeedMet } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { roundQuotient } from '../../../../shared/money/fixedPoint.js';

/** The two staffing figures, strictly: an absent one is a defect, never "nobody". `worker` is only read when the building needs someone. */
function staffingOf({ type, worker, workerNeed }) {
  const named = type ?? 'a building';
  if (!Number.isFinite(workerNeed)) throw new Error(`staffing of ${named}: workerNeed is missing (${workerNeed})`);
  if (workerNeed > 0 && !Number.isFinite(worker)) throw new Error(`staffing of ${named}: worker is missing (${worker}) for ${workerNeed} needed`);
  return { need: workerNeed, have: workerNeed > 0 ? Math.max(0, worker) : 0 };
}

/**
 * Building can trade/operate if its road need is met and it has its required
 * staff. The road need comes from the catalog (`requiresRoad`): a type that
 * needs no road is never held back by one. Without a `type` the road is required.
 *
 * @param {{ type?: string, roadCount?: number, worker?: number, workerNeed: number }} params
 */
export function isOperational({ type, roadCount = 0, worker, workerNeed } = {}) {
  const roadNeedMet = type === undefined ? (Number.isFinite(roadCount) ? roadCount : 0) > 0 : isRoadNeedMet(type, roadCount);
  if (!roadNeedMet) return false;

  const { need, have } = staffingOf({ type, worker, workerNeed });
  if (need > 0 && have <= 0) return false;

  return true;
}

/**
 * The share of its full output a building makes with the staff it has: the workers present (the sick are not) over the workers it needs, at most 1. A building that needs
 * nobody makes it all. Once `isOperational` lets it work, this is how much it makes: a farm with one fieldhand of three yields a third of its harvest.
 *
 * @param {{ worker?: number, workerNeed: number }} staffing
 * @returns {number} 0..1
 */
export function staffingShare(staffing = {}) {
  const { need, have } = staffingOf(staffing);
  if (!(need > 0)) return 1;
  return Math.min(1, have / need);
}

/**
 * What a building makes of a whole amount with the staff it has (`staffingShare`), as an exact fraction: the amount times the workers present over the workers needed, to the
 * nearest unit.
 * @param {number} amount whole units at full staffing
 * @param {{ worker?: number, workerNeed?: number }} staffing
 * @returns {number} whole units
 */
export function staffedAmountOf(amount, staffing) {
  const share = staffingShare(staffing);
  if (share >= 1) return amount;
  if (share <= 0) return 0;
  return roundQuotient([amount, staffing.worker], [staffing.workerNeed]);
}
