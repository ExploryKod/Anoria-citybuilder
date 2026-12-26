/**
 * The level reached on a scale of steps (CityLevelCatalog.js): the last one whose thresholds, and those of the steps before it, are all met. 0: not even the first.
 * A measure that is `null` is not known yet (too few months of accounts): it meets no threshold. One the reader did not give throws.
 * @param {ReadonlyArray<{ asks: Record<string, number> }>} levels
 * @param {Record<string, number | null>} measures
 * @returns {number}
 */
export function levelReached(levels, measures) {
  const missed = levels.findIndex(({ asks }) => Object.entries(asks).some(([factor, threshold]) => {
    const value = measures[factor];
    if (value !== null && !Number.isFinite(value)) throw new Error(`[levels] the measure "${factor}" is missing, got ${value}`);
    return value === null || value < threshold;
  }));
  return missed === -1 ? levels.length : missed;
}
