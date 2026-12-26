/**
 * The city's housing aid, as pure rules: which houses could pay their rent out of what they earn, at a given share paid by the city (docs/gameplay/PLAN_SETTLERS.plan.md, §4).
 */
import { scaleEuros } from '../../../../shared/money/fixedPoint.js';

/** The months in a row a house must be able to pay for it to count. */
export const AFFORDABILITY_MONTHS = 2;

/** The share of the houses that could pay their whole rent from which the city is invited to lower its aid. */
export const READY_HOUSES_SHARE = 0.75;

/**
 * @param {{ rents: Record<string, number>, margins: Array<Map<string, number>> }} params `rents`: the monthly rent the owner asks each house, in euros; `margins`: what each house had left
 *   in each of the last months (`householdMarginsOf`, centimes); a house absent from a month had nothing
 * @returns {{ houses: number, ready: boolean, shortAt: (aidRate: number) => number }} `shortAt`: how many houses could not pay their share if the city paid that much; `ready`: whether enough
 *   houses could pay their whole rent
 */
export function housingAffordabilityOf({ rents, margins }) {
  if (margins.length === 0) throw new Error('[housing-aid] what the houses can pay is read over at least one month');
  const houses = Object.entries(rents).filter(([, rent]) => rent > 0).map(([id, rent]) => ({ rent, margin: Math.min(...margins.map((month) => month.get(id) ?? 0)) }));
  const shortAt = (aidRate) => houses.filter(({ rent, margin }) => margin < Math.round(rent * 100) - Math.round(scaleEuros(rent, aidRate) * 100)).length;
  return { houses: houses.length, ready: houses.length > 0 && houses.length - shortAt(0) >= houses.length * READY_HOUSES_SHARE, shortAt };
}
