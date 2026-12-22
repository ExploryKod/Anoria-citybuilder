/**
 * The integer arithmetic of prices and taxes (docs/perf.language.plan.md §7): amounts are whole centimes, rates and factors whole ten-thousandths, and there is one rounding
 * rule, the half toward +infinity. The Rust core computes the same three functions, so a price is the same to the centime on both sides. The game still carries euros
 * between its modules: `scaleEuros` takes and returns them.
 */
export const BASIS_POINTS = 10000;

/** @param {number} value @param {string} what @returns {number} */
function assertFinite(value, what) {
  if (!Number.isFinite(value)) throw new Error(`[fixed-point] ${what} must be a number, got ${value}`);
  return value;
}

/** @param {bigint} numerator @param {bigint} denominator above 0 @returns {number} the quotient, to the nearest whole number, the half toward +infinity */
function roundDiv(numerator, denominator) {
  const twice = 2n * numerator + denominator;
  const divisor = 2n * denominator;
  // BigInt division cuts toward zero: a negative quotient with a remainder is one too high for a floor.
  const floor = twice / divisor - (twice % divisor < 0n ? 1n : 0n);
  return Number(floor);
}

/** @param {number} euros @returns {number} whole centimes */
export function toCentimes(euros) {
  return Math.round(assertFinite(euros, 'an amount') * 100);
}

/** @param {number} factor a rate or a factor (0.2, 1.25) @returns {number} whole ten-thousandths */
export function toBasisPoints(factor) {
  return Math.round(assertFinite(factor, 'a factor') * BASIS_POINTS);
}

/**
 * An amount multiplied by factors, rounded once, at the end.
 * @param {number} euros
 * @param {...number} factors each taken to the ten-thousandth
 * @returns {number} euros, to the centime
 */
export function scaleEuros(euros, ...factors) {
  let numerator = BigInt(toCentimes(euros));
  let denominator = 1n;
  for (const factor of factors) {
    numerator *= BigInt(toBasisPoints(factor));
    denominator *= BigInt(BASIS_POINTS);
  }
  return roundDiv(numerator, denominator) / 100;
}

/** @param {number} centimes @returns {bigint} */
function wholeCentimes(centimes) {
  if (!Number.isInteger(centimes)) throw new Error(`[fixed-point] an amount in centimes must be a whole number, got ${centimes}`);
  return BigInt(centimes);
}

/**
 * A rate applied to an amount in centimes, for a part of a period: a yearly rate over one month is `parts` 1 of `whole` 12.
 * @param {number} centimes whole
 * @param {number} rate taken to the ten-thousandth
 * @param {number} [parts] whole
 * @param {number} [whole] whole, above 0
 * @returns {number} whole centimes
 */
export function rateOfCentimes(centimes, rate, parts = 1, whole = 1) {
  if (!Number.isInteger(parts) || !Number.isInteger(whole) || whole <= 0) throw new Error(`[fixed-point] a period is whole parts of a whole, got ${parts} of ${whole}`);
  return roundDiv(wholeCentimes(centimes) * BigInt(toBasisPoints(rate)) * BigInt(parts), BigInt(BASIS_POINTS) * BigInt(whole));
}

/** A share of a company is counted to six decimals: in these whole units, a ratio of shares is an exact fraction. */
export const SHARE_UNITS = 1000000;

/** @param {number} shares @returns {number} whole units of a share */
export function toShareUnits(shares) {
  return Math.round(assertFinite(shares, 'a number of shares') * SHARE_UNITS);
}

/**
 * An exact fraction of whole numbers, rounded once, at the end: what a ratio that ten-thousandths would distort (a third, a stake) is computed with.
 * @param {number[]} numerators whole, multiplied together
 * @param {number[]} denominators whole, multiplied together, above 0
 * @returns {number} the whole number nearest the quotient
 */
export function roundQuotient(numerators, denominators) {
  const product = (values) => values.reduce((result, value) => {
    if (!Number.isInteger(value)) throw new Error(`[fixed-point] a fraction is made of whole numbers, got ${value}`);
    return result * BigInt(value);
  }, 1n);
  const denominator = product(denominators);
  if (denominator <= 0n) throw new Error(`[fixed-point] a fraction needs a denominator above 0, got ${denominators.join(' × ')}`);
  return roundDiv(product(numerators), denominator);
}

/**
 * The sum of several amounts, each multiplied by its factors, rounded once: the bands of a tax.
 * @param {...[number, ...number[]]} terms each an amount in euros and its factors
 * @returns {number} euros, to the centime
 */
export function sumScaledEuros(...terms) {
  const length = Math.max(...terms.map((term) => term.length - 1));
  const denominator = BigInt(BASIS_POINTS) ** BigInt(length);
  let numerator = 0n;
  for (const [euros, ...factors] of terms) {
    let part = BigInt(toCentimes(euros));
    for (const factor of factors) part *= BigInt(toBasisPoints(factor));
    numerator += part * BigInt(BASIS_POINTS) ** BigInt(length - factors.length);
  }
  return roundDiv(numerator, denominator) / 100;
}

/**
 * The part a rate takes out of an amount that already holds it (the tax inside a final price): amount × rate / (1 + rate).
 * @param {number} euros
 * @param {number} rate
 * @returns {number} euros, to the centime
 */
export function includedShareOf(euros, rate) {
  const points = toBasisPoints(rate);
  return roundDiv(BigInt(toCentimes(euros)) * BigInt(points), BigInt(BASIS_POINTS + points)) / 100;
}
