//! How long a stock has been kept (`StockAgingPolicy.js`): batches, oldest first, `(born turn, units)`.

use std::collections::BTreeMap;

pub type Batches = Vec<(u32, i64)>;

fn amount_of(batches: &[(u32, i64)]) -> i64 {
    batches.iter().map(|(_, amount)| amount).sum()
}

/// Brings the batches in step with the stock: units not accounted for are born now, units in excess are the oldest ones, gone.
pub fn reconcile(ages: &[(u32, i64)], stock: i64, turn: u32) -> Batches {
    let stock = stock.max(0);
    let mut batches = ages.to_vec();
    let mut overshoot = amount_of(&batches) - stock;
    while overshoot > 0 {
        let cut = batches[0].1.min(overshoot);
        batches[0].1 -= cut;
        overshoot -= cut;
        if batches[0].1 == 0 {
            batches.remove(0);
        }
    }
    let missing = stock - amount_of(&batches);
    if missing > 0 { add(&batches, &[(turn, missing)]) } else { batches }
}

/// Splits off the `amount` oldest units: what a transfer carries, and what stays.
pub fn take_oldest(ages: &[(u32, i64)], amount: i64) -> (Batches, Batches) {
    let mut rest = ages.to_vec();
    let mut taken = Batches::new();
    let mut remaining = amount.max(0);
    while remaining > 0 && !rest.is_empty() {
        let cut = rest[0].1.min(remaining);
        taken.push((rest[0].0, cut));
        rest[0].1 -= cut;
        remaining -= cut;
        if rest[0].1 == 0 {
            rest.remove(0);
        }
    }
    (taken, rest)
}

/// Adds batches to a list, oldest first, those born the same turn merged.
pub fn add(ages: &[(u32, i64)], batches: &[(u32, i64)]) -> Batches {
    let mut by_turn: BTreeMap<u32, i64> = BTreeMap::new();
    for (born, amount) in ages.iter().chain(batches) {
        *by_turn.entry(*born).or_default() += amount;
    }
    by_turn.into_iter().collect()
}

/// Throws away the batches that outlived their life (in turns): what is kept, and how many units are lost.
pub fn expire(ages: &[(u32, i64)], turn: u32, life_turns: f64) -> (Batches, i64) {
    let (lost, kept): (Batches, Batches) = ages.iter().partition(|(born, _)| f64::from(turn) - f64::from(*born) >= life_turns);
    (kept, amount_of(&lost))
}
