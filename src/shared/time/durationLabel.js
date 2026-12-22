/**
 * A number of turns (days) as the player reads it: years, months and days, by the game's calendar.
 * @param {number} turns a whole number of turns, at least 1
 * @param {number} daysPerMonth
 * @returns {string} e.g. "3 ans", "6 mois", "1 an, 2 mois et 3 jours"
 */
export function durationLabel(turns, daysPerMonth) {
  if (!Number.isInteger(turns) || turns <= 0) throw new Error(`[duration] a duration is a whole number of turns, got ${turns}`);
  if (!Number.isInteger(daysPerMonth) || daysPerMonth <= 0) throw new Error(`[duration] a month lasts a whole number of days, got ${daysPerMonth}`);
  const months = Math.floor(turns / daysPerMonth);
  const parts = [
    [Math.floor(months / 12), 'an', 'ans'],
    [months % 12, 'mois', 'mois'],
    [turns % daysPerMonth, 'jour', 'jours'],
  ].filter(([count]) => count > 0).map(([count, one, many]) => `${count} ${count > 1 ? many : one}`);
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} et ${parts.at(-1)}`;
}
