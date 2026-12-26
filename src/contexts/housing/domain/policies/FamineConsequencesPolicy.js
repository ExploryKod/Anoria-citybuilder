/**
 * Who went hungry in a house: `lastConsumption.totalUnfed`, those past the first stage of hunger (HouseMealPolicy.js). Hunger kills nobody but the founders: elsewhere people leave
 * (DepartureCauseCatalog.js).
 */

/**
 * @param {{ totalUnfed?: number } | null | undefined} lastConsumption
 * @returns {number}
 */
export function unfedFromLastConsumption(lastConsumption) {
  const n = lastConsumption?.totalUnfed;
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

/**
 * @param {{ totalUnfed?: number } | null | undefined} lastConsumption
 * @returns {boolean}
 */
export function didHouseGoHungryLastConsumption(lastConsumption) {
  return unfedFromLastConsumption(lastConsumption) > 0;
}
