//! The operating debts of the companies, derived from the journal and never stored (`DebtPolicy.js`, `PayableCatalog.js`): born of an
//! `od_payable_*` line, paid off by `*_debt_paid`, closed without money by `od_abandoned_*`. Amounts are centimes.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::journal::{Line, newest_first};
use crate::ledger::{LedgerError, holder_of};

const MONTHS_PER_YEAR: u32 = 12;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PayableKind {
    pub rank: u32,
    pub payable: String,
    pub settlement: String,
    pub abandonment: Option<String>,
    /// What the creditor books when it will never be paid, for one that had booked the claim.
    pub creditor_loss: Option<String>,
    pub label: String,
}

/// The kinds of debt, by their name (`PAYABLE_KINDS`).
#[derive(Debug, Clone)]
pub struct Payables {
    pub kinds: BTreeMap<String, PayableKind>,
    pub founding_capital_months: f64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Debt {
    /// The debtor's account key: its building, or one of a house's accounts.
    pub account: String,
    pub debtor_id: String,
    pub account_kind: Option<String>,
    pub creditor_id: Option<String>,
    pub kind: String,
    pub centimes: i64,
}

/// The open debts, one per debtor account, creditor and kind of debt, in the order the journal first raised them: the order they are paid in within a rank.
pub type OpenDebts = Vec<Debt>;

/// A sum claimed, in the order of its rank.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Claim {
    pub id: String,
    pub rank: u32,
    pub amount: i64,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Plan {
    pub debt_paid: BTreeMap<String, i64>,
    pub charge_paid: BTreeMap<String, i64>,
    pub charge_unpaid: BTreeMap<String, i64>,
    pub left: i64,
}

impl Payables {
    pub fn from_json(catalogs: &Value) -> Result<Self, LedgerError> {
        let missing = |what: &str| LedgerError::Catalog { what: format!("payables.{what}") };
        let kinds = catalogs["payables"]["PAYABLE_KINDS"]
            .as_object()
            .ok_or_else(|| missing("PAYABLE_KINDS"))?
            .iter()
            .map(|(name, facts)| {
                let text = |field: &str| facts[field].as_str().map(str::to_owned).ok_or_else(|| missing(&format!("{name}.{field}")));
                let rank = facts["rank"].as_u64().and_then(|rank| u32::try_from(rank).ok()).ok_or_else(|| missing(&format!("{name}.rank")))?;
                let abandonment = facts["abandonment"].as_str().map(str::to_owned);
                let creditor_loss = facts["creditorLoss"].as_str().map(str::to_owned);
                let (payable, settlement, label) = (text("payable")?, text("settlement")?, text("label")?);
                Ok((name.clone(), PayableKind { rank, payable, settlement, abandonment, creditor_loss, label }))
            })
            .collect::<Result<BTreeMap<_, _>, LedgerError>>()?;
        let founding_capital_months =
            catalogs["payables"]["FOUNDING_CAPITAL_MONTHS"].as_f64().ok_or_else(|| missing("FOUNDING_CAPITAL_MONTHS"))?;
        Ok(Self { kinds, founding_capital_months })
    }

    /// The kind of debt a line of this type raises (`true`), pays or abandons (`false`).
    fn kind_of(&self, line_type: &str) -> Option<(&str, bool)> {
        self.kinds.iter().find_map(|(name, facts)| {
            if facts.payable == line_type {
                Some((name.as_str(), true))
            } else {
                (facts.settlement == line_type || facts.abandonment.as_deref() == Some(line_type)).then_some((name.as_str(), false))
            }
        })
    }

    /// The open debts, by debtor account, creditor and kind.
    pub fn open<'l>(&self, lines: impl IntoIterator<Item = &'l Line>) -> Result<OpenDebts, LedgerError> {
        let mut debts = OpenDebts::new();
        let mut index: BTreeMap<(String, Option<String>, String), usize> = BTreeMap::new();
        for line in newest_first(lines) {
            let Some((kind, raises)) = self.kind_of(&line.kind) else {
                continue;
            };
            let Some((debtor_id, account_kind)) = holder_of(line) else {
                return Err(LedgerError::NotRecorded { kind: line.kind.clone(), description: format!("no debtor account: {}", line.description) });
            };
            let account = line.account_key().unwrap_or(debtor_id).to_owned();
            let at = *index.entry((account.clone(), line.counterparty.clone(), kind.to_owned())).or_insert_with(|| {
                debts.push(Debt {
                    account,
                    debtor_id: debtor_id.to_owned(),
                    account_kind: account_kind.map(str::to_owned),
                    creditor_id: line.counterparty.clone(),
                    kind: kind.to_owned(),
                    centimes: 0,
                });
                debts.len() - 1
            });
            debts[at].centimes += if raises { line.amount } else { -line.amount };
        }
        debts.retain(|debt| debt.centimes > 0);
        Ok(debts)
    }
}

/// How many months in a row an account has had a debt open, counted up to `until` (year, month 1 to 12), the months with no line included.
pub fn difficulty_months<'l>(
    payables: &Payables,
    lines: impl IntoIterator<Item = &'l Line>,
    account: &str,
    until: (u32, u8),
) -> i64 {
    let ordinal = |year: u32, month: u8| i64::from(year) * i64::from(MONTHS_PER_YEAR) + i64::from(month) - 1;
    let mut changes: BTreeMap<i64, i64> = BTreeMap::new();
    for line in lines {
        let (Some((_, raises)), Some(month)) = (payables.kind_of(&line.kind), line.month) else {
            continue;
        };
        if line.account_key() == Some(account) {
            *changes.entry(ordinal(line.year(), month)).or_default() += if raises { line.amount } else { -line.amount };
        }
    }
    let (mut balance, mut since) = (0, None);
    for (month, change) in changes {
        balance += change;
        since = if balance > 0 { since.or(Some(month)) } else { None };
    }
    since.map_or(0, |since| ordinal(until.0, until.1) - since + 1)
}

/// Shares a sum among claims: the lowest rank is paid in full before the next; within a rank in proportion, the last taking what is left over.
/// Returns what each claim receives, and the money left.
pub fn pay_by_rank(available: i64, claims: &[Claim]) -> (BTreeMap<String, i64>, i64) {
    let mut left = available.max(0);
    let mut paid: BTreeMap<String, i64> = claims.iter().map(|claim| (claim.id.clone(), 0)).collect();
    let mut ranks: Vec<u32> = claims.iter().map(|claim| claim.rank).collect();
    ranks.sort_unstable();
    ranks.dedup();
    for rank in ranks {
        let group: Vec<&Claim> = claims.iter().filter(|claim| claim.rank == rank && claim.amount > 0).collect();
        let owed: i64 = group.iter().map(|claim| claim.amount).sum();
        if owed == 0 {
            continue;
        }
        if left >= owed {
            for claim in group {
                paid.insert(claim.id.clone(), claim.amount);
            }
            left -= owed;
            continue;
        }
        let mut given = 0;
        for (index, claim) in group.iter().enumerate() {
            let share = if index == group.len() - 1 {
                left - given
            } else {
                i64::try_from(i128::from(left) * i128::from(claim.amount) / i128::from(owed)).expect("a share of the money")
            };
            let share = share.min(claim.amount);
            paid.insert(claim.id.clone(), share);
            given += share;
        }
        left = 0;
        break;
    }
    (paid, left)
}

/// The old debts first, then the charges of the month; what is not paid of the charges becomes a new debt.
pub fn plan_company_payments(cash: i64, debts: &[Claim], charges: &[Claim]) -> Plan {
    let (debt_paid, left) = pay_by_rank(cash, debts);
    let (charge_paid, left) = pay_by_rank(left, charges);
    let charge_unpaid =
        charges.iter().map(|charge| (charge.id.clone(), charge.amount - charge_paid.get(&charge.id).copied().unwrap_or(0))).collect();
    Plan { debt_paid, charge_paid, charge_unpaid, left }
}
