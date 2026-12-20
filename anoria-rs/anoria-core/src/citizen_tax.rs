//! The yearly citizen tax (`CollectCitizenTaxes.js`, `CitizenTaxCollectionPolicy.js`): in November, once a year, the city collects it in one
//! line and each taxed house pays its share from its own account. Amounts are centimes.

use crate::journal::Journal;
use crate::ledger::{Chart, Date, LedgerError, Request, must_record};

/// November.
const COLLECTION_MONTH: u8 = 10;

pub struct Taxpayer {
    pub id: String,
    pub level: u32,
    pub residents: i64,
}

/// What the host knows of the levy.
pub struct Levy {
    /// In euros a head: the tax of a house is rounded to the euro.
    pub per_capita: f64,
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

pub fn collect_citizen_taxes(
    journal: &mut Journal,
    chart: &Chart,
    hamlet_id: &str,
    date: Date,
    levy: &Levy,
    houses: &[Taxpayer],
) -> Result<Collection, LedgerError> {
    let city_key = format!("citizen_tax:{hamlet_id}:{}", date.year);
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
        .map(|house| (house, (house.residents as f64 * levy.per_capita).round() as i64 * 100))
        .collect();
    let total: i64 = owed.iter().map(|(_, amount)| amount).sum();
    let population: i64 = owed.iter().map(|(house, _)| house.residents).sum();
    if total <= 0 {
        return Ok(Collection::Nothing);
    }
    let line = |kind: &str, amount: i64, residents: i64, key: String| Request {
        kind: kind.to_owned(),
        amount,
        description: format!("Impôt Citoyen ({residents} hab.) - Novembre"),
        business_key: Some(key),
        ..Request::default()
    };
    must_record(journal, chart, hamlet_id, date, line("citizen_tax", total, population, city_key))?;
    for (house, amount) in owed.into_iter().filter(|(_, amount)| *amount > 0) {
        let key = format!("citizen_tax_paid:{hamlet_id}:{}:{}", house.id, date.year);
        let request = Request {
            account_building_id: Some(house.id.clone()),
            account_kind: Some("particulier".to_owned()),
            ..line("citizen_tax_paid", amount, house.residents, key)
        };
        must_record(journal, chart, hamlet_id, date, request)?;
    }
    Ok(Collection::Collected)
}
