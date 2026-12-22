/**
 * The one rule that rounds an amount in euros to the centime: the nearest centime, the half toward +infinity (the way `Math.round` rounds).
 * Every price and amount of the game that is cut to the centime goes through here, so the rule has one place (and, when the core is ported,
 * one definition to port: docs/perf.language.plan.md §7).
 * @param {number} amount euros
 * @returns {number} euros, to the centime
 */
export function roundToCentime(amount) {
  return Math.round(amount * 100) / 100;
}
