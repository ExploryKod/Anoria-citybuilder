import { describe, test, expect } from '@jest/globals';
import { includedShareOf, rateOfCentimes, scaleEuros, sumScaledEuros, toCentimes } from '../../src/shared/money/fixedPoint.js';

// The Rust core will reproduce these: one rounding rule, on whole numbers (docs/perf.language.plan.md §7).
describe('the integer arithmetic of prices', () => {
  test('a half centime rounds toward +infinity, on either side of zero', () => {
    expect(scaleEuros(0.05, 1.1)).toBe(0.06);
    expect(scaleEuros(-0.05, 1.1)).toBe(-0.05);
    // In floating euros 10.05 × 0.1 falls under the half centime.
    expect(scaleEuros(10.05, 0.1)).toBe(1.01);
  });

  test('several factors are rounded once, and the tax inside a price adds up with it', () => {
    expect(scaleEuros(0.03, 1.2, 1.2, 1.25)).toBe(0.05);
    expect(includedShareOf(12, 0.2)).toBe(2);
    expect(toCentimes(19.99)).toBe(1999);
  });

  test('a yearly rate over part of a year, and the bands of a tax, are rounded once', () => {
    expect(rateOfCentimes(10006, 0.03, 1, 12)).toBe(25);
    expect(sumScaledEuros([0.05, 0.1], [0.05, 0.1])).toBe(0.01);
  });

  test('a missing figure is refused', () => {
    expect(() => scaleEuros(undefined, 1)).toThrow('an amount');
    expect(() => scaleEuros(1, NaN)).toThrow('a factor');
  });
});
