//! What the closing of a month writes for the books (`CloseMonthAccounts.js`, `MonthClosingPolicy.js`): the unemployment fund's share of the
//! contributions, the variation of each stock, the buildings new to the owner or gone, and their depreciation. The core holds no building yet: what the
//! stocks are worth and which buildings the city paid for are given to it.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::closing::YEAR_CLOSING;
use crate::entry::{Entry, EntryError, Leg, Stamp, account_key};
use crate::journal::{Body, Journal, Line};
use crate::money::round_quotient;

const FIXED_ASSETS: &str = "213";
const MERCHANDISE_STOCK: &str = "37";
const PRODUCTION_STOCK: &str = "35";
const MONTHS_PER_YEAR: u32 = 12;

/// The catalogs the closing reads.
#[derive(Debug, Clone)]
pub struct ClosingCatalog {
    /// Debit and credit account of each opération diverse.
    pub operations: BTreeMap<String, (String, String)>,
    /// Life in years of each family of building.
    pub depreciation_years: BTreeMap<String, u32>,
    /// The fraction of the month's contributions that goes to the unemployment fund.
    pub unemployment_share: (i64, i64),
    pub health_account: String,
}

impl ClosingCatalog {
    pub fn from_json(catalogs: &Value) -> Result<Self, String> {
        let missing = |what: &str| format!("the catalogs give no {what}");
        let table = |module: &str, name: &str| catalogs[module][name].as_object().ok_or_else(|| missing(name));
        let text = |value: &Value, what: &str| value.as_str().map(str::to_owned).ok_or_else(|| missing(what));
        let whole = |value: &Value, what: &str| value.as_i64().ok_or_else(|| missing(what));
        let operations = table("pcgJournal", "OPERATIONS_DIVERSES")?
            .iter()
            .map(|(kind, legs)| Ok((kind.clone(), (text(&legs["debit"], kind)?, text(&legs["credit"], kind)?))))
            .collect::<Result<_, String>>()?;
        let depreciation_years = table("depreciation", "DEPRECIATION_YEARS")?
            .iter()
            .map(|(family, years)| Ok((family.clone(), u32::try_from(whole(years, family)?).map_err(|_| missing(family))?)))
            .collect::<Result<_, String>>()?;
        let share = &catalogs["socialFunds"]["UNEMPLOYMENT_CONTRIBUTION_SHARE"];
        Ok(Self {
            operations,
            depreciation_years,
            unemployment_share: (whole(&share["parts"], "unemployment share")?, whole(&share["of"], "unemployment share")?),
            health_account: text(&catalogs["socialFunds"]["HEALTH_FUND_ACCOUNT"], "health fund account")?,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Nature {
    /// Goods bought and resold.
    Merchandise,
    /// Goods made.
    Production,
}

#[derive(Debug, Clone)]
pub struct StockAccount {
    pub building_id: String,
    pub account_kind: Option<String>,
    pub nature: Nature,
    /// What the stock is worth now, at cost, in centimes.
    pub live: i64,
}

#[derive(Debug, Clone)]
pub struct Building {
    pub building_id: String,
    /// `None` when its type is unknown.
    pub category: Option<String>,
    pub cost: i64,
    /// `year × 12 + month index`.
    pub built_key: u32,
    pub held: bool,
}

#[derive(Debug, Clone)]
pub struct Holdings {
    pub owner_id: String,
    pub account_kind: String,
    pub buildings: Vec<Building>,
}

#[derive(Debug, Clone)]
pub struct Month {
    pub hamlet_id: String,
    /// The turn the lines are written on, and its stamp (month 1 to 12).
    pub turn: u32,
    pub year: u32,
    pub month: u8,
    /// The month being closed (index 0 to 11) and the name the descriptions give it.
    pub closed_year: u32,
    pub closed_month_index: u32,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ClosingError {
    Entry(EntryError),
    NotAnOperation { kind: String },
    NoLife { building_id: String, category: String },
    DisposalOfUnknownType { building_id: String },
}

impl std::fmt::Display for ClosingError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Entry(error) => error.fmt(f),
            Self::NotAnOperation { kind } => write!(f, "[closing] \"{kind}\" is not an opération diverse of the catalog"),
            Self::NoLife { building_id, category } => write!(
                f,
                "[closing] the family \"{category}\" (building {building_id}) declares no life in DEPRECIATION_YEARS: it cannot be depreciated"
            ),
            Self::DisposalOfUnknownType { building_id } => write!(
                f,
                "[closing] the building {building_id} left the owner's books but its construction line does not say its type: its disposal cannot be written"
            ),
        }
    }
}

impl std::error::Error for ClosingError {}

impl From<EntryError> for ClosingError {
    fn from(error: EntryError) -> Self {
        Self::Entry(error)
    }
}

fn greatest_common_divisor(a: i128, b: i128) -> i128 {
    if b == 0 { a } else { greatest_common_divisor(b, a % b) }
}

/// What the closings already posted of an account's stock, the years a purge closed included.
pub(crate) fn posted_stock(journal: &Journal, catalog: &ClosingCatalog, account: Option<&str>) -> i64 {
    let is_stock = |compte: &str| compte == MERCHANDISE_STOCK || compte == PRODUCTION_STOCK;
    let mut posted = 0;
    for line in journal.lines().iter().filter(|line| line.account_key() == account) {
        if line.kind == YEAR_CLOSING {
            let legs = line.entry().map(Entry::legs).unwrap_or_default();
            posted += legs.iter().filter(|leg| is_stock(&leg.account)).map(|leg| leg.debit - leg.credit).sum::<i64>();
        } else if let Some((debit, credit)) = catalog.operations.get(&line.kind) {
            if is_stock(debit) {
                posted += line.amount;
            } else if is_stock(credit) {
                posted -= line.amount;
            }
        }
    }
    posted
}

/// What the books carry per building of the fixed assets (213).
fn posted_assets<'j>(journal: &'j Journal, catalog: &ClosingCatalog, account: Option<&str>) -> BTreeMap<&'j str, i64> {
    let mut posted: BTreeMap<&str, i64> = BTreeMap::new();
    for line in journal.lines().iter().filter(|line| line.account_key() == account) {
        if let Body::Closed(_, digest) = &line.body {
            for (id, centimes) in &digest.assets {
                *posted.entry(id).or_default() += centimes;
            }
        } else if let Some((debit, credit)) = catalog.operations.get(&line.kind)
            && let Some(id) = &line.building_instance_id
        {
            if debit == FIXED_ASSETS {
                *posted.entry(id).or_default() += line.amount;
            } else if credit == FIXED_ASSETS {
                *posted.entry(id).or_default() -= line.amount;
            }
        }
    }
    posted.retain(|_, centimes| *centimes != 0);
    posted
}

/// The share of what was credited to the health fund on the city's account in the month the lines are stamped with.
fn unemployment_allocation(journal: &Journal, catalog: &ClosingCatalog, year: u32, month: u8) -> i64 {
    let received: i64 = journal
        .lines()
        .iter()
        .filter(|line| line.account_key().is_none() && line.year() == year && line.month == Some(month))
        .filter_map(Line::entry)
        .flat_map(Entry::legs)
        .filter(|leg| leg.account == catalog.health_account)
        .map(|leg| leg.credit)
        .sum();
    let (parts, of) = catalog.unemployment_share;
    round_quotient(i128::from(received) * i128::from(parts), i128::from(of))
}

/// An opération diverse to write.
struct Operation<'a> {
    kind: String,
    amount: i64,
    description: &'a str,
    key: String,
    building_id: Option<&'a str>,
    account_building_id: Option<&'a str>,
    account_kind: Option<&'a str>,
}

impl Holdings {
    /// An opération diverse on the owner's account.
    fn operation<'a>(&'a self, kind: &str, amount: i64, description: &'a str, building_id: &'a str, key: String) -> Operation<'a> {
        Operation {
            kind: kind.to_owned(),
            amount,
            description,
            key,
            building_id: Some(building_id),
            account_building_id: Some(&self.owner_id),
            account_kind: Some(&self.account_kind),
        }
    }
}

/// A month already closed is not written again: the business key refuses the second line.
fn write(journal: &mut Journal, catalog: &ClosingCatalog, month: &Month, operation: Operation<'_>) -> Result<(), ClosingError> {
    let Operation { kind, amount, description, key, building_id, account_building_id, account_kind } = operation;
    let Some((debit, credit)) = catalog.operations.get(&kind) else {
        return Err(ClosingError::NotAnOperation { kind });
    };
    let legs = vec![Leg { account: debit.clone(), debit: amount, credit: 0 }, Leg { account: credit.clone(), debit: 0, credit: amount }];
    let account = account_key(account_building_id, account_kind)?;
    let entry = Entry::new(&kind, &month.hamlet_id, account, month.year, Stamp::Month(month.month), legs)?;
    let _ = journal.record(Line {
        turn: month.turn,
        month: Some(month.month),
        amount,
        description: format!("[OD] {description} - {}", month.label),
        building_instance_id: building_id.map(str::to_owned),
        business_key: Some(key),
        counterparty: None,
        transaction_id: None,
        loan: None,
        resource: None,
        shares: None,
        loan_id: None,
        body: Body::Posted(entry),
        kind,
    });
    Ok(())
}

/// Closes one month's accounts, once the month is settled.
pub fn close_month(
    journal: &mut Journal,
    catalog: &ClosingCatalog,
    month: &Month,
    stocks: &[StockAccount],
    holdings: Option<&Holdings>,
) -> Result<(), ClosingError> {
    let period = format!("{}:{}", month.closed_year, month.closed_month_index);

    let allocation = unemployment_allocation(journal, catalog, month.year, month.month);
    if allocation > 0 {
        write(journal, catalog, month, Operation {
            kind: "od_social_allocation".to_owned(),
            amount: allocation,
            description: "Répartition des cotisations vers la caisse chômage",
            key: format!("od_social_allocation:city:{period}"),
            building_id: None,
            account_building_id: None,
            account_kind: None,
        })?;
    }

    for stock in stocks {
        let account = account_key(Some(&stock.building_id), stock.account_kind.as_deref())?;
        let delta = stock.live - posted_stock(journal, catalog, account.as_deref());
        if delta == 0 {
            continue;
        }
        let way = if delta > 0 { "up" } else { "down" };
        let nature = match stock.nature {
            Nature::Merchandise => "merchandise",
            Nature::Production => "production",
        };
        write(journal, catalog, month, Operation {
            kind: format!("od_stock_{way}_{nature}"),
            amount: delta.abs(),
            description: "Variation de stock",
            key: format!("od_stock:{}:{period}", account.as_deref().expect("a building's account")),
            building_id: Some(&stock.building_id),
            account_building_id: Some(&stock.building_id),
            account_kind: stock.account_kind.as_deref(),
        })?;
    }

    let Some(holdings) = holdings else {
        return Ok(());
    };
    let closing_key = month.closed_year * MONTHS_PER_YEAR + month.closed_month_index;
    let owner = account_key(Some(&holdings.owner_id), Some(&holdings.account_kind))?;
    let owner_key = owner.clone().expect("a building's account");
    let posted: BTreeMap<String, i64> =
        posted_assets(journal, catalog, owner.as_deref()).into_iter().map(|(id, centimes)| (id.to_owned(), centimes)).collect();

    // Every building of a known family, with its life in months.
    let mut eligible: Vec<(&Building, u32)> = Vec::new();
    for building in &holdings.buildings {
        let Some(category) = &building.category else {
            if !building.held && posted.get(&building.building_id).is_some_and(|carried| *carried > 0) {
                return Err(ClosingError::DisposalOfUnknownType { building_id: building.building_id.clone() });
            }
            continue;
        };
        let Some(years) = catalog.depreciation_years.get(category).filter(|years| **years > 0) else {
            return Err(ClosingError::NoLife { building_id: building.building_id.clone(), category: category.clone() });
        };
        eligible.push((building, years * MONTHS_PER_YEAR));
    }

    for (building, life) in &eligible {
        let id = building.building_id.as_str();
        let carried = posted.get(id).copied().unwrap_or(0);
        if building.held && carried == 0 {
            let key = format!("od_asset_contribution:{owner_key}:{id}:{closing_key}");
            write(journal, catalog, month, holdings.operation("od_asset_contribution", building.cost, "Construction apportée par la ville", id, key))?;
        } else if !building.held && carried > 0 {
            // What the building lost up to the previous closing, the one that last depreciated it.
            let elapsed = closing_key.saturating_sub(1).saturating_sub(building.built_key).min(*life);
            let released = carried.min(round_quotient(i128::from(carried) * i128::from(elapsed), i128::from(*life)));
            if released > 0 {
                let key = format!("od_asset_disposal_amortization:{owner_key}:{id}:{closing_key}");
                write(journal, catalog, month, holdings.operation("od_asset_disposal_amortization", released, "Bâtiment démoli : amortissement soldé", id, key))?;
            }
            if carried > released {
                let key = format!("od_asset_disposal_loss:{owner_key}:{id}:{closing_key}");
                write(journal, catalog, month, holdings.operation("od_asset_disposal_loss", carried - released, "Bâtiment démoli : valeur nette perdue", id, key))?;
            }
        }
    }

    // The month's depreciation of the buildings held, summed life by life so that the fractions are added exactly and rounded once.
    let mut by_life: BTreeMap<u32, i128> = BTreeMap::new();
    for (building, life) in eligible.iter().filter(|(building, _)| building.held) {
        let elapsed = i64::from(closing_key) - i64::from(building.built_key);
        if elapsed >= 1 && elapsed <= i64::from(*life) {
            // A house sold and bought back is worth what the last purchase put in the books, not all it ever cost.
            let cost = posted.get(&building.building_id).copied().unwrap_or(building.cost);
            *by_life.entry(*life).or_default() += i128::from(cost);
        }
    }
    let common = by_life.keys().fold(1i128, |multiple, life| {
        let life = i128::from(*life);
        multiple / greatest_common_divisor(multiple, life) * life
    });
    let numerator: i128 = by_life.iter().map(|(life, centimes)| centimes * (common / i128::from(*life))).sum();
    let dotation = round_quotient(numerator, common);
    if dotation > 0 {
        let key = format!("od_depreciation:{owner_key}:{period}");
        write(journal, catalog, month, holdings.operation("od_depreciation", dotation, "Dotation aux amortissements", &holdings.owner_id, key))?;
    }
    Ok(())
}
