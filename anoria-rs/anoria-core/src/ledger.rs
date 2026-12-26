//! Writing one line in the journal (`RecordLedgerEntry.js`, `EntryLegsPolicy.js`, `LedgerBusinessKeys.js`): the two legs its type is booked with,
//! its business key, and the floor of the State's Treasury. The table of types is the catalog export's `ledgerTypes`.

use std::collections::BTreeMap;
use std::fmt;

use serde_json::Value;

use crate::entry::{Entry, EntryError, Leg, Stamp, account_key, is_cash_account, CASH_ACCOUNTS};
use crate::journal::{Body, Journal, Line, LoanTerms};
use crate::mortgages::fund_left;

/// Types with at most one line per hamlet and civil month, when the writer names no key.
const MONTHLY: [&str; 8] = [
    "salary",
    "unemployment_benefit",
    "sickness_benefit",
    "household_sickness_benefit",
    "insurance_benefit",
    "household_insurance_benefit",
    "payroll_tax",
    "maintenance",
];
/// Types with at most one line per hamlet and civil year.
const YEARLY: [&str; 1] = ["housing_tax"];
/// Old names of informative types.
const OLD_INFORMATIVE: [&str; 2] = ["loan_default_interest", "loan_default_repayment"];

#[derive(Debug, Clone, PartialEq, Eq)]
struct Booking {
    counterpart: bool,
    /// Debit and credit account in the plan comptable (companies, houses).
    pcg: Option<(String, String)>,
    /// And in the M57 (the State).
    m57: Option<(String, String)>,
}

#[derive(Debug, Clone)]
pub struct Chart {
    types: BTreeMap<String, Booking>,
    /// The longest first: the most specific wins.
    prefixes: Vec<(String, Booking)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LedgerError {
    Catalog { what: String },
    UnknownType { kind: String },
    NotBooked { kind: String, plan: &'static str },
    BadAmount { kind: String, amount: i64 },
    LegsDoNotAddUp { kind: String, amount: i64, debit: i64 },
    Entry(EntryError),
    /// A line a settlement must write was refused, and not as a month already settled.
    NotRecorded { kind: String, description: String },
    /// A building a line names has no catalog name.
    Unnamed { building: String },
    /// The central bank's books say the State was founded with more than it holds now as founding money.
    EndowmentFell { centimes: i64 },
}

impl fmt::Display for LedgerError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Catalog { what } => write!(f, "[ledger] the catalog gives no {what}"),
            Self::UnknownType { kind } => write!(f, "[ledger] the type \"{kind}\" has no legs in the chart of accounts"),
            Self::NotBooked { kind, plan } => write!(f, "[ledger] the type \"{kind}\" is not booked in the {plan} chart of accounts"),
            Self::BadAmount { kind, amount } => write!(f, "[ledger] the écriture \"{kind}\" has an amount below zero ({amount} centimes)"),
            Self::LegsDoNotAddUp { kind, amount, debit } => {
                write!(f, "[ledger] the écriture \"{kind}\" says {amount} centimes but its debits add up to {debit}")
            }
            Self::Entry(error) => error.fmt(f),
            Self::NotRecorded { kind, description } => write!(f, "[ledger] the {kind} line \"{description}\" was not recorded"),
            Self::Unnamed { building } => write!(f, "[ledger] building {building} has no catalog name for its journal lines"),
            Self::EndowmentFell { centimes } => {
                write!(f, "[central-bank] the State's founding endowment fell ({centimes} centimes): it is created once and never given back")
            }
        }
    }
}

impl std::error::Error for LedgerError {}

impl From<EntryError> for LedgerError {
    fn from(error: EntryError) -> Self {
        Self::Entry(error)
    }
}

fn booking_of(value: &Value) -> Result<Booking, LedgerError> {
    let legs = |plan: &str| {
        let legs = &value[plan];
        match (legs["debit"].as_str(), legs["credit"].as_str()) {
            (Some(debit), Some(credit)) => Some((debit.to_owned(), credit.to_owned())),
            _ => None,
        }
    };
    let counterpart = value["counterpart"].as_bool().ok_or_else(|| LedgerError::Catalog { what: "counterpart of a type".to_owned() })?;
    Ok(Booking { counterpart, pcg: legs("pcg"), m57: legs("m57") })
}

/// Whether a line of this type moves nothing at all and has no leg (`isEcriture` false).
pub fn is_informative(kind: &str) -> bool {
    kind.starts_with("info_") || OLD_INFORMATIVE.contains(&kind)
}

impl Chart {
    /// `catalogs` is the `catalogs` of the export.
    pub fn from_json(catalogs: &Value) -> Result<Self, LedgerError> {
        let table = |name: &str| {
            catalogs["ledgerTypes"][name]
                .as_object()
                .ok_or_else(|| LedgerError::Catalog { what: format!("ledgerTypes.{name}") })?
                .iter()
                .map(|(kind, value)| Ok((kind.clone(), booking_of(value)?)))
                .collect::<Result<Vec<_>, LedgerError>>()
        };
        let types = table("ENTRY_TYPES")?.into_iter().collect();
        let mut prefixes = table("ENTRY_PREFIXES")?;
        prefixes.sort_by(|a, b| b.0.len().cmp(&a.0.len()).then_with(|| a.0.cmp(&b.0)));
        Ok(Self { types, prefixes })
    }

    fn booking(&self, kind: &str) -> Result<&Booking, LedgerError> {
        self.types
            .get(kind)
            .or_else(|| self.prefixes.iter().find(|(prefix, _)| kind.starts_with(prefix.as_str())).map(|(_, booking)| booking))
            .ok_or_else(|| LedgerError::UnknownType { kind: kind.to_owned() })
    }

    /// Whether a line of this type is one side of a flow between accounts.
    pub fn has_counterpart(&self, kind: &str) -> bool {
        self.booking(kind).is_ok_and(|booking| booking.counterpart)
    }

    /// The legs of an écriture of two: a building's line is booked in the plan comptable, the State's in the M57.
    fn legs(&self, kind: &str, amount: i64, of_a_building: bool) -> Result<Vec<Leg>, LedgerError> {
        let booking = self.booking(kind)?;
        let (plan, legs) = if of_a_building { ("pcg", &booking.pcg) } else { ("m57", &booking.m57) };
        let (debit, credit) = legs.as_ref().ok_or(LedgerError::NotBooked { kind: kind.to_owned(), plan })?;
        Ok(vec![
            Leg { account: debit.clone(), debit: amount, credit: 0 },
            Leg { account: credit.clone(), debit: 0, credit: amount },
        ])
    }
}

/// The date of a line, as the calendar names its turn.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Date {
    pub turn: u32,
    pub year: u32,
    /// 0 to 11.
    pub month_index: u8,
}

/// A line to write. Amounts are centimes.
#[derive(Debug, Clone, Default)]
pub struct Request {
    pub kind: String,
    pub amount: i64,
    pub description: String,
    pub business_key: Option<String>,
    pub building_instance_id: Option<String>,
    pub account_building_id: Option<String>,
    pub account_kind: Option<String>,
    pub counterparty: Option<String>,
    pub transaction_id: Option<String>,
    pub loan: Option<LoanTerms>,
    pub resource: Option<String>,
    /// In millionths of a share.
    pub shares: Option<i64>,
    pub loan_id: Option<String>,
    /// The legs of an écriture with more than two; `None` takes the two of its type.
    pub legs: Option<Vec<Leg>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Written,
    /// A line of this business key is held: a month is charged once.
    Duplicate,
    /// The State's account at its central bank does not hold what the line pays out.
    TreasuryInsufficient,
}

/// What the State can spend in this hamlet, in centimes: what its account holds, less what it keeps aside to lend.
pub fn state_cash(journal: &Journal, hamlet_id: &str) -> i64 {
    state_holdings(journal, hamlet_id) - fund_left(journal, hamlet_id)
}

/// What the State's account holds in this hamlet, in centimes.
fn state_holdings(journal: &Journal, hamlet_id: &str) -> i64 {
    CASH_ACCOUNTS.iter().map(|account| journal.fold().balance_of(account, None, Some(hamlet_id), None)).sum()
}

/// What an account holds in cash in this hamlet, in centimes.
pub fn cash_of(journal: &Journal, hamlet_id: &str, account_key: &str) -> i64 {
    CASH_ACCOUNTS.iter().map(|account| journal.fold().balance_of(account, Some(account_key), Some(hamlet_id), None)).sum()
}

/// The building of a line and the kind of its account (`None` for a company's), or nothing for the State's.
pub fn holder_of(line: &Line) -> Option<(&str, Option<&str>)> {
    line.account_key().map(|key| match key.split_once('/') {
        Some((building, kind)) => (building, Some(kind)),
        None => (key, None),
    })
}

/// A month already settled is not charged again; any other refusal is a defect.
pub(crate) fn must_record(journal: &mut Journal, chart: &Chart, hamlet_id: &str, date: Date, request: Request) -> Result<(), LedgerError> {
    let (kind, description) = (request.kind.clone(), request.description.clone());
    match record(journal, chart, hamlet_id, date, request)? {
        Outcome::Written | Outcome::Duplicate => Ok(()),
        Outcome::TreasuryInsufficient => Err(LedgerError::NotRecorded { kind, description }),
    }
}

fn default_key(kind: &str, date: Date, hamlet_id: &str) -> Option<String> {
    if MONTHLY.contains(&kind) {
        return Some(format!("{kind}:{hamlet_id}:{}:{}", date.year, date.month_index));
    }
    YEARLY.contains(&kind).then(|| format!("{kind}:{hamlet_id}:{}", date.year))
}

/// Writes one line in the hamlet's books, or says why it is not written.
pub fn record(journal: &mut Journal, chart: &Chart, hamlet_id: &str, date: Date, request: Request) -> Result<Outcome, LedgerError> {
    let Request {
        kind, amount, description, business_key, building_instance_id, account_building_id, account_kind, counterparty, transaction_id, loan, resource, shares, loan_id, legs,
    } = request;
    if amount < 0 {
        return Err(LedgerError::BadAmount { kind, amount });
    }
    let business_key = business_key.or_else(|| default_key(&kind, date, hamlet_id));
    // A line already written is a duplicate whatever the Treasury holds now.
    if business_key.as_deref().is_some_and(|key| journal.holds_key(key)) {
        return Ok(Outcome::Duplicate);
    }
    let account = account_key(account_building_id.as_deref(), account_kind.as_deref())?;
    let month = date.month_index + 1;

    let body = if is_informative(&kind) {
        Body::Informative { hamlet_id: hamlet_id.to_owned(), account_key: account, year: date.year }
    } else {
        let legs = match legs {
            Some(legs) => {
                // A type the chart does not know is refused whoever brings its legs.
                chart.booking(&kind)?;
                let debit: i64 = legs.iter().map(|leg| leg.debit).sum();
                if debit != amount {
                    return Err(LedgerError::LegsDoNotAddUp { kind, amount, debit });
                }
                legs
            }
            None => chart.legs(&kind, amount, account_building_id.is_some())?,
        };
        if account_building_id.is_none() {
            let change: i64 = legs.iter().filter(|leg| is_cash_account(&leg.account)).map(|leg| leg.debit - leg.credit).sum();
            // Only a loan to a household may spend what is kept aside for it.
            let holds = if kind == "mortgage_drawn" { state_holdings(journal, hamlet_id) } else { state_cash(journal, hamlet_id) };
            if change < 0 && holds + change < 0 {
                return Ok(Outcome::TreasuryInsufficient);
            }
        }
        Body::Posted(Entry::new(&kind, hamlet_id, account, date.year, Stamp::Month(month), legs)?)
    };

    let written = journal.record(Line {
        kind,
        turn: date.turn,
        month: Some(month),
        amount,
        description,
        building_instance_id,
        business_key,
        counterparty,
        transaction_id,
        loan,
        resource,
        shares,
        loan_id,
        body,
    });
    Ok(if written { Outcome::Written } else { Outcome::Duplicate })
}
