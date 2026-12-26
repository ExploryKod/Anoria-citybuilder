//! The à-nouveaux a purge writes for a year, a hamlet and an account (`YearClosingPolicy.js`): one écriture, each balance-sheet account with its net
//! against the carried result (12), and a read-only digest of the year that is gone.

use std::collections::{BTreeMap, BTreeSet};

use crate::entry::{CashFlow, Entry, Leg, Stamp, is_cash_account};
use crate::journal::{Body, Line};

pub const YEAR_CLOSING: &str = "year_closing";
const CARRIED_RESULT: &str = "12";
const MONTHS_PER_YEAR: u32 = 12;
/// The words a construction line starts its description with, followed by the building's type.
const CONSTRUCTION_MARKER: &str = "Building: ";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Construction {
    pub cost: i64,
    /// `year × 12 + month index` of the line that built it.
    pub built_key: u32,
    pub building_type: Option<String>,
}

/// Figures in centimes.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Digest {
    pub net: i64,
    pub month_count: usize,
    pub line_count: usize,
    pub by_type: BTreeMap<String, i64>,
    pub result: i64,
    pub assets: BTreeMap<String, i64>,
    pub constructions: BTreeMap<String, Construction>,
}

/// One closing per hamlet, year and account, in the order each first appears among the folded lines.
pub(crate) fn close(folded: &[Line]) -> Vec<Line> {
    let mut groups: Vec<Vec<&Line>> = Vec::new();
    let mut index = BTreeMap::new();
    for line in folded {
        let at = *index.entry((line.hamlet_id(), line.year(), line.account_key())).or_insert_with(|| {
            groups.push(Vec::new());
            groups.len() - 1
        });
        groups[at].push(line);
    }
    groups.iter().map(|lines| closing_line(lines)).collect()
}

/// Adds to the value kept for `key`, the keys staying in the order they came (the legs are written in that order).
fn add_to<T: Default>(list: &mut Vec<(String, T)>, key: &str, add: impl FnOnce(&mut T)) {
    let at = list.iter().position(|(kept, _)| kept == key).unwrap_or_else(|| {
        list.push((key.to_owned(), T::default()));
        list.len() - 1
    });
    add(&mut list[at].1);
}

fn closing_line(lines: &[&Line]) -> Line {
    let first = lines[0];
    let year = first.year();
    let mut digest = Digest { line_count: lines.len(), ..Digest::default() };
    let mut account_nets: Vec<(String, i64)> = Vec::new();
    let mut cash_flows: Vec<(String, CashFlow)> = Vec::new();
    let mut built: BTreeMap<&str, (i64, Option<(u32, Option<String>)>)> = BTreeMap::new();
    let mut months = BTreeSet::new();
    let mut last_turn = 0;

    for line in lines {
        let building = line.building_instance_id.as_deref();
        if let Some(entry) = line.entry() {
            let cash: i64 = entry.legs().iter().filter(|leg| is_cash_account(&leg.account)).map(|leg| leg.debit - leg.credit).sum();
            digest.net += line.amount * cash.signum();
            *digest.by_type.entry(line.kind.clone()).or_default() += line.amount;
            for (account, flow) in entry.cash_flows() {
                add_to(&mut cash_flows, account, |kept: &mut CashFlow| {
                    kept.r#in += flow.r#in;
                    kept.out += flow.out;
                });
            }
            for leg in entry.legs() {
                let net = leg.debit - leg.credit;
                if leg.account.starts_with(['6', '7']) {
                    digest.result -= net;
                } else {
                    add_to(&mut account_nets, &leg.account, |kept: &mut i64| *kept += net);
                }
                if leg.account == "213"
                    && let Some(id) = building
                {
                    *digest.assets.entry(id.to_owned()).or_default() += net;
                }
            }
        }
        // The delivery of a site costs nothing: it says the month its building stood.
        let sign = match line.kind.as_str() {
            "construction" | "od_site_materials" | "od_house_delivered" => Some(1),
            "od_site_delivered" => Some(0),
            "construction_refund" => Some(-1),
            _ => None,
        };
        if let (Some(sign), Some(id)) = (sign, building)
        {
            let (cost, origin) = built.entry(id).or_default();
            *cost += sign * line.amount;
            if sign >= 0 {
                let month = line.month.expect("a construction line is stamped with its month");
                let key = line.year() * MONTHS_PER_YEAR + u32::from(month) - 1;
                let named = || line.description.strip_prefix(CONSTRUCTION_MARKER).map(|rest| rest.trim().to_owned());
                *origin = Some(match origin.take() {
                    Some((known, building_type)) => (known.max(key), building_type.or_else(named)),
                    None => (key, named()),
                });
            }
        }
        months.extend(line.month);
        last_turn = last_turn.max(line.turn);
    }

    digest.month_count = months.len();
    digest.assets.retain(|_, net| *net != 0);
    digest.constructions = built
        .into_iter()
        .filter_map(|(id, (cost, origin))| origin.map(|(built_key, building_type)| (id.to_owned(), Construction { cost, built_key, building_type })))
        .collect();

    let leg = |account: String, net: i64| Leg { account, debit: net.max(0), credit: (-net).max(0) };
    let mut legs: Vec<Leg> = account_nets.into_iter().filter(|(_, net)| *net != 0).map(|(account, net)| leg(account, net)).collect();
    let carried: i64 = -legs.iter().map(|leg| leg.debit - leg.credit).sum::<i64>();
    if carried != 0 {
        legs.push(leg(CARRIED_RESULT.to_owned(), carried));
    }
    let hamlet = first.hamlet_id();
    let account_key = first.account_key();
    // Balanced by construction: the carried result takes the difference.
    let entry = Entry::new(YEAR_CLOSING, hamlet, account_key.map(str::to_owned), year, Stamp::Opening { cash_flows }, legs)
        .expect("a balanced à-nouveaux");

    Line {
        kind: YEAR_CLOSING.to_owned(),
        turn: last_turn,
        month: None,
        amount: digest.net.abs(),
        description: format!("Clôture de l'année {year} ({} lignes)", lines.len()),
        building_instance_id: None,
        business_key: Some(format!("{YEAR_CLOSING}:{hamlet}:{year}:{}", account_key.unwrap_or("city"))),
        counterparty: None,
        transaction_id: None,
        loan: None,
        resource: None,
        shares: None,
        loan_id: None,
        body: Body::Closed(entry, Box::new(digest)),
    }
}
