//! An écriture and the rule that its legs balance (`EntryLegsPolicy.js`). Money is whole centimes.

use std::fmt;

/// The cash accounts (`CASH_ACCOUNTS` in `PcgJournalCatalog.js`): the treasury is their balance.
pub const CASH_ACCOUNTS: [&str; 3] = ["512", "515", "53"];

pub fn is_cash_account(account: &str) -> bool {
    CASH_ACCOUNTS.contains(&account)
}

/// The account a line moves (`accountKeyOf`): `None` for the city's, a building's, or one of a house's accounts.
pub fn account_key(building_id: Option<&str>, account_kind: Option<&str>) -> Result<Option<String>, EntryError> {
    let Some(building) = building_id else {
        return match account_kind {
            None => Ok(None),
            Some(kind) => Err(EntryError::BadAccountKind { kind: kind.to_owned() }),
        };
    };
    match account_kind {
        None => Ok(Some(building.to_owned())),
        Some(kind) if kind == "particulier" || kind.strip_prefix("entreprise:").is_some_and(|id| !id.is_empty()) => {
            Ok(Some(format!("{building}/{kind}")))
        }
        Some(kind) => Err(EntryError::BadAccountKind { kind: kind.to_owned() }),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Leg {
    pub account: String,
    pub debit: i64,
    pub credit: i64,
}

/// What moved the cash, for one counterpart account.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CashFlow {
    pub r#in: i64,
    pub out: i64,
}

/// When an écriture stands in its fiscal year.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Stamp {
    /// Month 1 to 12.
    Month(u8),
    /// The à-nouveaux of a year closed by a purge (journal `AN`): it stands before the first month, and carries what
    /// moved the cash that year, which its legs no longer say.
    Opening { cash_flows: Vec<(String, CashFlow)> },
}

/// An écriture whose legs balance: it can only be built by [`Entry::new`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    hamlet_id: String,
    account_key: Option<String>,
    year: u32,
    stamp: Stamp,
    legs: Vec<Leg>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EntryError {
    BadAccountKind { kind: String },
    NoHamlet { kind: String },
    BadMonth { kind: String, month: u8 },
    TooFewLegs { kind: String },
    NoAccount { kind: String },
    OneSideOnly { kind: String, account: String, debit: i64, credit: i64 },
    Overflow { kind: String },
    Unbalanced { kind: String, debit: i64, credit: i64 },
}

impl fmt::Display for EntryError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::BadAccountKind { kind } => write!(f, "[journal] unknown account kind \"{kind}\", or one without its house"),
            Self::NoHamlet { kind } => write!(f, "[ledger] the écriture \"{kind}\" has no hamlet"),
            Self::BadMonth { kind, month } => write!(f, "[ledger] the écriture \"{kind}\" is stamped with month {month}"),
            Self::TooFewLegs { kind } => write!(f, "[ledger] the écriture \"{kind}\" needs at least two legs"),
            Self::NoAccount { kind } => write!(f, "[ledger] a leg of the écriture \"{kind}\" names no account"),
            Self::OneSideOnly { kind, account, debit, credit } => write!(
                f,
                "[ledger] the leg {account} of the écriture \"{kind}\" must be a positive whole number of centimes on one side only (debit {debit}, credit {credit})"
            ),
            Self::Overflow { kind } => write!(f, "[ledger] the legs of the écriture \"{kind}\" overflow"),
            Self::Unbalanced { kind, debit, credit } => write!(
                f,
                "[ledger] the écriture \"{kind}\" does not balance: debits {debit} centimes, credits {credit}"
            ),
        }
    }
}

impl std::error::Error for EntryError {}

impl Entry {
    /// `kind` is the line's type, named in a refusal. `account_key` is `None` for the city's account.
    pub fn new(
        kind: &str,
        hamlet_id: &str,
        account_key: Option<String>,
        year: u32,
        stamp: Stamp,
        legs: Vec<Leg>,
    ) -> Result<Self, EntryError> {
        let kind_owned = || kind.to_owned();
        if hamlet_id.is_empty() {
            return Err(EntryError::NoHamlet { kind: kind_owned() });
        }
        if let Stamp::Month(month) = stamp
            && !(1..=12).contains(&month)
        {
            return Err(EntryError::BadMonth { kind: kind_owned(), month });
        }
        // A closed year whose lines net to nothing on every balance-sheet account has an à-nouveaux with no leg.
        if legs.len() < 2 && !(legs.is_empty() && matches!(stamp, Stamp::Opening { .. })) {
            return Err(EntryError::TooFewLegs { kind: kind_owned() });
        }
        let (mut debit, mut credit) = (0i64, 0i64);
        for leg in &legs {
            if leg.account.is_empty() {
                return Err(EntryError::NoAccount { kind: kind_owned() });
            }
            if leg.debit < 0 || leg.credit < 0 || (leg.debit > 0) == (leg.credit > 0) {
                return Err(EntryError::OneSideOnly {
                    kind: kind_owned(),
                    account: leg.account.clone(),
                    debit: leg.debit,
                    credit: leg.credit,
                });
            }
            debit = debit.checked_add(leg.debit).ok_or_else(|| EntryError::Overflow { kind: kind_owned() })?;
            credit = credit.checked_add(leg.credit).ok_or_else(|| EntryError::Overflow { kind: kind_owned() })?;
        }
        if debit != credit {
            return Err(EntryError::Unbalanced { kind: kind_owned(), debit, credit });
        }
        Ok(Self { hamlet_id: hamlet_id.to_owned(), account_key, year, stamp, legs })
    }

    pub fn hamlet_id(&self) -> &str {
        &self.hamlet_id
    }

    pub fn account_key(&self) -> Option<&str> {
        self.account_key.as_deref()
    }

    pub fn year(&self) -> u32 {
        self.year
    }

    pub fn stamp(&self) -> &Stamp {
        &self.stamp
    }

    pub fn legs(&self) -> &[Leg] {
        &self.legs
    }

    /// What moved the cash, by the account the money came from or went to (`cashFlowsOfLegs`).
    pub fn cash_flows(&self) -> Vec<(&str, CashFlow)> {
        let cash: i64 = self.legs.iter().filter(|leg| is_cash_account(&leg.account)).map(|leg| leg.debit - leg.credit).sum();
        if cash == 0 {
            return Vec::new();
        }
        self.legs
            .iter()
            .filter(|leg| !is_cash_account(&leg.account))
            .map(|leg| {
                let flow = CashFlow {
                    r#in: if cash > 0 { leg.credit - leg.debit } else { 0 },
                    out: if cash < 0 { leg.debit - leg.credit } else { 0 },
                };
                (leg.account.as_str(), flow)
            })
            .filter(|(_, flow)| *flow != CashFlow::default())
            .collect()
    }
}
