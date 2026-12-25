/**
 * The food nature gives by itself (hunting, gathering, fishing), and how it comes back. A deposit named here is renewable: emptied, it grows again on the piece of nature
 * that holds it; a deposit that is not (wood, stone) is gone for good. How much a piece holds at most is the piece's own fact (naturePropCatalog.js).
 *
 * - `gatheredIn`: the seasons it can be taken in;
 * - `growsIn` / `perMonth`: the seasons it comes back in, and how many units a month each piece gets back (never more than it holds at most): slowly, on purpose;
 * - `perishes`: what was not taken is lost once neither of those seasons runs (a berry does not wait for the winter; an animal or a fish stays);
 * - `renewalVerb`: how the player is told it comes back.
 * Data only. First values, to tune by playing.
 */
export const WILD_FOODS = Object.freeze({
  game: Object.freeze({ gatheredIn: Object.freeze(['autumn', 'winter']), growsIn: Object.freeze(['spring', 'summer']), perMonth: 1, perishes: false, renewalVerb: 'Se reproduit' }),
  berries: Object.freeze({ gatheredIn: Object.freeze(['summer', 'autumn']), growsIn: Object.freeze(['summer']), perMonth: 2, perishes: true, renewalVerb: 'Repousse' }),
  fruit: Object.freeze({ gatheredIn: Object.freeze(['autumn']), growsIn: Object.freeze(['summer', 'autumn']), perMonth: 2, perishes: true, renewalVerb: 'Repousse' }),
  fish: Object.freeze({ gatheredIn: Object.freeze(['spring', 'summer', 'autumn']), growsIn: Object.freeze(['spring', 'summer']), perMonth: 2, perishes: false, renewalVerb: 'Se reproduit' }),
});

/** @param {string} kind a kind of deposit @returns {(typeof WILD_FOODS)[string] | null} null when the deposit is not renewable */
export function wildFoodOf(kind) {
  return Object.hasOwn(WILD_FOODS, kind) ? WILD_FOODS[kind] : null;
}
