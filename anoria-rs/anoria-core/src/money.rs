//! The integer arithmetic of prices and taxes (`fixedPoint.js`): amounts are whole centimes, rates and factors are taken to the ten-thousandth,
//! and there is one rounding rule, the half toward +infinity.

const BASIS_POINTS: i128 = 10_000;

/// `Math.round`: the nearest whole number, the half toward +infinity.
pub fn round_half_up(value: f64) -> i64 {
    assert!(value.is_finite(), "[fixed-point] an amount must be a number, got {value}");
    let floor = value.floor();
    (if value - floor >= 0.5 { floor + 1.0 } else { floor }) as i64
}

pub fn to_centimes(euros: f64) -> i64 {
    round_half_up(euros * 100.0)
}

/// The whole number nearest `numerator / denominator`; `denominator` above 0.
pub fn round_quotient(numerator: i128, denominator: i128) -> i64 {
    assert!(denominator > 0, "[fixed-point] a fraction needs a denominator above 0, got {denominator}");
    let rounded = (numerator * 2 + denominator).div_euclid(denominator * 2);
    i64::try_from(rounded).expect("[fixed-point] an amount in centimes")
}

/// A rate applied to an amount for a part of a period (`rateOfCentimes`): a yearly rate over one month is 1 part of 12.
pub fn rate_of(centimes: i64, rate: f64, parts: i64, whole: i64) -> i64 {
    let points = i128::from(round_half_up(rate * BASIS_POINTS as f64));
    round_quotient(i128::from(centimes) * points * i128::from(parts), BASIS_POINTS * i128::from(whole))
}

/// An amount multiplied by factors, rounded once, at the end (`scaleEuros`, in centimes).
pub fn scale(centimes: i64, factors: &[f64]) -> i64 {
    let overflow = || panic!("[fixed-point] {centimes} centimes times {factors:?} overflows");
    let mut numerator = i128::from(centimes);
    let mut denominator = 1i128;
    for factor in factors {
        let points = i128::from(round_half_up(factor * BASIS_POINTS as f64));
        numerator = numerator.checked_mul(points).unwrap_or_else(overflow);
        denominator = denominator.checked_mul(BASIS_POINTS).unwrap_or_else(overflow);
    }
    round_quotient(numerator, denominator)
}
