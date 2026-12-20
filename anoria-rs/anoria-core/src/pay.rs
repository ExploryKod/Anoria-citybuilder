//! What a month pays and keeps back (`ProducerChargePolicy.js`, `WithholdingPolicy.js`, `HouseholdPublicPayPolicy.js`,
//! `EnterpriseAllocationPolicy.js`, `ServiceSolvencyPolicy.js`, `InsurancePolicy.js`). Money is centimes; a rate or a share is taken to the
//! ten-thousandth. Where the JS divides euros in floating point, the same operations are done here, so both round the same.

use std::collections::{BTreeMap, BTreeSet};

use crate::entry::Leg;
use crate::money::{round_half_up, round_quotient, scale, to_centimes};

/// The income tax bands, thresholds in euros a month.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Bands {
    pub threshold1: f64,
    pub rate1: f64,
    pub threshold2: f64,
    pub rate2: f64,
}

fn euros(centimes: i64) -> f64 {
    centimes as f64 / 100.0
}

/// The tax on a pay, each band taxing its own slice.
pub fn income_tax(gross: i64, bands: Bands) -> i64 {
    let gross = euros(gross);
    let first = (gross.min(bands.threshold2) - bands.threshold1).max(0.0);
    let second = (gross - bands.threshold2).max(0.0);
    let part = |amount: f64, rate: f64| i128::from(to_centimes(amount)) * i128::from(round_half_up(rate * 10_000.0));
    round_quotient(part(first, bands.rate1) + part(second, bands.rate2), 10_000)
}

/// A total split in proportion to the weights, each share rounded and the last one taking what is left.
fn allocate(total: i64, weights: &[i64]) -> Vec<i64> {
    let sum: i64 = weights.iter().sum();
    if sum <= 0 || total == 0 {
        return vec![0; weights.len()];
    }
    let last = weights.iter().rposition(|weight| *weight > 0).expect("a weight above 0");
    let mut given = 0;
    weights
        .iter()
        .enumerate()
        .map(|(index, weight)| {
            if index == last {
                return total - given;
            }
            let share = round_half_up(total as f64 * *weight as f64 / sum as f64);
            given += share;
            share
        })
        .collect()
}

/// One pay a household receives in the month; only a wage carries the employee's contribution.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Slot {
    pub key: String,
    pub house_id: String,
    pub wage: bool,
    pub gross: i64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Withheld {
    pub contribution: i64,
    pub tax: i64,
}

/// What each pay keeps back, by slot key: the household's tax is progressive over all it receives, each payer withholding its share.
pub fn plan_withholding(slots: &[Slot], employee_rate: f64, bands: Bands) -> BTreeMap<String, Withheld> {
    let mut by_house: BTreeMap<&str, Vec<&Slot>> = BTreeMap::new();
    for slot in slots {
        by_house.entry(&slot.house_id).or_default().push(slot);
    }
    let mut plan = BTreeMap::new();
    for house in by_house.values() {
        let wages: Vec<&&Slot> = house.iter().filter(|slot| slot.wage).collect();
        let total = scale(wages.iter().map(|slot| slot.gross).sum(), &[employee_rate]);
        let shares = allocate(total, &wages.iter().map(|slot| slot.gross).collect::<Vec<_>>());
        let contributions: BTreeMap<&str, i64> = wages.iter().zip(shares).map(|(slot, share)| (slot.key.as_str(), share)).collect();
        let contribution_of = |slot: &Slot| contributions.get(slot.key.as_str()).copied().unwrap_or(0);
        let bases: Vec<i64> = house.iter().map(|slot| slot.gross - contribution_of(slot)).collect();
        let taxes = allocate(income_tax(bases.iter().sum(), bands), &bases);
        for (slot, tax) in house.iter().zip(taxes) {
            plan.insert(slot.key.clone(), Withheld { contribution: contribution_of(slot), tax });
        }
    }
    plan
}

/// The legs of a payslip that withholds; `None` when nothing is withheld.
pub fn payslip_legs(credit_account: &str, gross: i64, withheld: Withheld) -> Option<Vec<Leg>> {
    let Withheld { contribution, tax } = withheld;
    if contribution == 0 && tax == 0 {
        return None;
    }
    let debit = |account: &str, amount| Leg { account: account.to_owned(), debit: amount, credit: 0 };
    let mut legs: Vec<Leg> = [("512", gross - contribution - tax), ("431", contribution), ("4421", tax)]
        .into_iter()
        .filter(|(_, amount)| *amount > 0)
        .map(|(account, amount)| debit(account, amount))
        .collect();
    legs.push(Leg { account: credit_account.to_owned(), debit: 0, credit: gross });
    Some(legs)
}

/// The wages of a workplace split between the houses its workers come from, in their order; the last takes what is left. `sources` names
/// each house and its workers.
pub fn split_wages(wages: i64, sources: &[(String, u32)]) -> Vec<(&str, i64)> {
    let houses: Vec<&(String, u32)> = sources.iter().filter(|(_, workers)| *workers > 0).collect();
    let total: u32 = houses.iter().map(|(_, workers)| workers).sum();
    if wages <= 0 || total == 0 {
        return Vec::new();
    }
    let mut paid = 0;
    let mut split = Vec::new();
    for (index, (house, workers)) in houses.iter().enumerate() {
        let amount = if index == houses.len() - 1 {
            wages - paid
        } else {
            to_centimes(euros(wages) * f64::from(*workers) / f64::from(total))
        };
        paid += amount;
        if amount > 0 {
            split.push((house.as_str(), amount));
        }
    }
    split
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Sharing {
    pub participation: i64,
    pub corporate_tax: i64,
    pub dividend: i64,
}

/// How an enterprise of a house shares its surplus, as far as its cash goes (`shares`: workers, associates).
pub fn share_result(result: i64, cash: i64, workers: f64, associates: f64, corporate_tax_rate: f64) -> Sharing {
    if result <= 0 {
        return Sharing::default();
    }
    let cash = cash.max(0);
    let participation = scale(result, &[workers]).min(cash);
    // The tax is due even when the cash is short.
    let corporate_tax = scale((result - participation).max(0), &[corporate_tax_rate]);
    let dividend = scale(result, &[associates]).min((cash - participation - corporate_tax).max(0));
    Sharing { participation, corporate_tax, dividend }
}

/// Whether each bill is paid, in the order received: the first a house cannot pay cuts off its later ones. `bills`: house and amount.
pub fn payable_bills(bills: &[(&str, i64)], funds_of: impl Fn(&str) -> i64) -> Vec<bool> {
    let mut spent: BTreeMap<&str, i64> = BTreeMap::new();
    let mut cut_off: BTreeSet<&str> = BTreeSet::new();
    bills
        .iter()
        .map(|(house, amount)| {
            if cut_off.contains(house) {
                return false;
            }
            if *amount <= 0 {
                return true;
            }
            if *amount > funds_of(house) - spent.get(house).copied().unwrap_or(0) {
                cut_off.insert(house);
                return false;
            }
            *spent.entry(house).or_default() += amount;
            true
        })
        .collect()
}

/// The months a household paid each company, the companies in the order it first paid them. A month is counted from year 0.
pub type Premiums = Vec<(String, BTreeSet<i64>)>;

/// The company a household is a member of for a month (the one it paid the month before, among those standing), and whether it is covered.
pub fn membership<'p>(paid: Option<&'p Premiums>, month_key: i64, waiting: i64, standing: &BTreeSet<&str>) -> Option<(&'p str, bool)> {
    paid?.iter().find(|(company, months)| standing.contains(company.as_str()) && months.contains(&(month_key - 1))).map(|(company, months)| {
        let mut streak = 0;
        while months.contains(&(month_key - 1 - streak)) {
            streak += 1;
        }
        (company.as_str(), streak >= waiting)
    })
}

/// The company a newcomer joins: the most held per member, the first when equal. `companies`: reserve and members.
pub fn company_to_join<'c>(companies: impl IntoIterator<Item = (&'c str, i64, u32)>) -> Option<&'c str> {
    let mut best: Option<(&str, f64)> = None;
    for (id, reserve, members) in companies {
        let per_member = euros(reserve) / f64::from(members + 1);
        if best.is_none_or(|(_, most)| per_member > most) {
            best = Some((id, per_member));
        }
    }
    best.map(|(id, _)| id)
}

/// What an insurer pays its claims, never more than it holds, the last taking what rounding left.
pub fn claims_paid(claims: &[i64], reserve: i64) -> Vec<i64> {
    let wanted: i64 = claims.iter().sum();
    let mut left = wanted.min(reserve.max(0));
    let payable = left;
    claims
        .iter()
        .enumerate()
        .map(|(index, claim)| {
            let share = if index == claims.len() - 1 {
                left
            } else {
                left.min(round_half_up(*claim as f64 * payable as f64 / if wanted == 0 { 1.0 } else { wanted as f64 }))
            };
            left -= share;
            share
        })
        .collect()
}
