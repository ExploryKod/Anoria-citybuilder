//! The yearly housing tax (`CollectHousingTax.js`, `HousingTaxPolicy.js`): in November, once a year, the city collects it in one line and
//! each taxed house pays its share, its rental value times the city's rate, from its own account. Amounts are centimes.

use crate::journal::Journal;
use crate::ledger::{Chart, Date, LedgerError, Request, must_record};

/// November.
const COLLECTION_MONTH: u8 = 10;

pub struct Taxpayer {
    pub id: String,
    pub level: u32,
    pub residents: i64,
    /// What the catalog says a house of its level is worth to live in, whole euros a year.
    pub rental_value: i64,
}

/// What the host knows of the levy.
pub struct Levy {
    /// A fraction of the rental value: the tax of a house is rounded to the euro.
    pub rate: f64,
    /// Whether the status of a house's residents owes it (`citizenStatuses`).
    pub residents_owe: bool,
    pub has_collector: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Collection {
    /// Not November, already collected this year, or nobody owes anything.
    Nothing,
    /// Nobody in the city can collect it: it stays due until the end of November.
    NoCollector,
    Collected,
}

pub fn collect_housing_tax(
    journal: &mut Journal,
    chart: &Chart,
    hamlet_id: &str,
    date: Date,
    levy: &Levy,
    houses: &[Taxpayer],
) -> Result<Collection, LedgerError> {
    let city_key = format!("housing_tax:{hamlet_id}:{}", date.year);
    if date.month_index != COLLECTION_MONTH || journal.holds_key(&city_key) {
        return Ok(Collection::Nothing);
    }
    if !levy.has_collector {
        return Ok(Collection::NoCollector);
    }
    // The first level is untaxed, as is an empty house.
    let owed: Vec<(&Taxpayer, i64)> = houses
        .iter()
        .filter(|house| levy.residents_owe && house.level > 1 && house.residents > 0)
        .map(|house| (house, (house.rental_value as f64 * levy.rate).round() as i64 * 100))
        .filter(|(_, amount)| *amount > 0)
        .collect();
    let total: i64 = owed.iter().map(|(_, amount)| amount).sum();
    if total <= 0 {
        return Ok(Collection::Nothing);
    }
    let line = |kind: &str, amount: i64, detail: String, key: String| Request {
        kind: kind.to_owned(),
        amount,
        description: format!("Taxe d’habitation ({detail}) - Novembre"),
        business_key: Some(key),
        ..Request::default()
    };
    must_record(journal, chart, hamlet_id, date, line("housing_tax", total, format!("{} log.", owed.len()), city_key))?;
    for (house, amount) in owed {
        let key = format!("housing_tax_paid:{hamlet_id}:{}:{}", house.id, date.year);
        let request = Request {
            account_building_id: Some(house.id.clone()),
            account_kind: Some("particulier".to_owned()),
            ..line("housing_tax_paid", amount, format!("valeur locative {} €", house.rental_value), key)
        };
        must_record(journal, chart, hamlet_id, date, request)?;
    }
    Ok(Collection::Collected)
}
