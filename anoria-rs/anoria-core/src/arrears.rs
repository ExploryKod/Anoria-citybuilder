//! What the State could not pay, derived from the journal and paid each month before the month's own payments (`SettleStateArrears.js`,
//! `StateArrearsPolicy.js`).

use std::collections::BTreeMap;

use serde_json::Value;

use crate::debts::{Claim, pay_by_rank};
use crate::journal::{Journal, Line, newest_first};
use crate::ledger::{Chart, Date, LedgerError, Outcome, Request, record, state_cash};

#[derive(Debug, Clone)]
pub struct ArrearsKind {
    pub rank: u32,
    pub label: String,
    /// The line the one owed books when it is paid.
    pub creditor_kind: String,
    /// The account of the creditor that is paid: a household's, a house's business, none for a company's.
    pub creditor_account: Option<String>,
}

/// `STATE_ARREARS_KINDS`, by the payment they carry.
#[derive(Debug, Clone)]
pub struct ArrearsCatalog(BTreeMap<String, ArrearsKind>);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Arrear {
    pub kind: String,
    pub creditor_id: String,
    pub rank: u32,
    pub centimes: i64,
}

impl ArrearsCatalog {
    pub fn from_json(catalogs: &Value) -> Result<Self, LedgerError> {
        let missing = |what: &str| LedgerError::Catalog { what: format!("stateArrears.{what}") };
        catalogs["stateArrears"]["STATE_ARREARS_KINDS"]
            .as_object()
            .ok_or_else(|| missing("STATE_ARREARS_KINDS"))?
            .iter()
            .map(|(name, facts)| {
                let text = |field: &str| facts[field].as_str().map(str::to_owned).ok_or_else(|| missing(&format!("{name}.{field}")));
                let kind = ArrearsKind {
                    rank: facts["rank"].as_u64().and_then(|rank| u32::try_from(rank).ok()).ok_or_else(|| missing(&format!("{name}.rank")))?,
                    label: text("label")?,
                    creditor_kind: text("creditorKind")?,
                    creditor_account: match &facts["creditorAccount"] {
                        Value::Null if facts.get("creditorAccount").is_some() => None,
                        account => Some(account.as_str().ok_or_else(|| missing(&format!("{name}.creditorAccount")))?.to_owned()),
                    },
                };
                Ok((name.clone(), kind))
            })
            .collect::<Result<BTreeMap<_, _>, LedgerError>>()
            .map(Self)
    }

    /// The arrears still open, by kind and creditor, the one last written about first.
    pub fn open<'l>(&self, lines: impl IntoIterator<Item = &'l Line>) -> Result<Vec<Arrear>, LedgerError> {
        let mut open: Vec<Arrear> = Vec::new();
        for line in newest_first(lines) {
            let Some((kind, facts, sign)) = self.0.iter().find_map(|(kind, facts)| {
                let sign = if line.kind.strip_prefix("od_state_arrears_abandoned_") == Some(kind)
                    || line.kind.strip_prefix("state_arrears_paid_") == Some(kind)
                {
                    -1
                } else if line.kind.strip_prefix("od_state_arrears_") == Some(kind) {
                    1
                } else {
                    return None;
                };
                Some((kind, facts, sign))
            }) else {
                continue;
            };
            let (None, Some(creditor)) = (line.account_key(), &line.counterparty) else {
                return Err(LedgerError::NotRecorded { kind: line.kind.clone(), description: format!("not an arrear of the State: {}", line.description) });
            };
            match open.iter_mut().find(|arrear| &arrear.kind == kind && &arrear.creditor_id == creditor) {
                Some(arrear) => arrear.centimes += sign * line.amount,
                None => open.push(Arrear { kind: kind.clone(), creditor_id: creditor.clone(), rank: facts.rank, centimes: sign * line.amount }),
            }
        }
        open.retain(|arrear| arrear.centimes > 0);
        Ok(open)
    }
}

/// The State pays what it owes as far as its Treasury holds the money; what is owed to a building that is gone is abandoned.
/// `standing` names the buildings by their id.
pub fn settle_state_arrears(
    journal: &mut Journal,
    chart: &Chart,
    catalog: &ArrearsCatalog,
    hamlet_id: &str,
    date: Date,
    month_name: &str,
    standing: &BTreeMap<String, String>,
) -> Result<(), LedgerError> {
    let debts = catalog.open(journal.lines())?;
    let month = format!("{}:{}", date.year, date.month_index);
    let label = format!("{month_name} {}", date.year);
    // `false`: the State could not pay it.
    let write = |journal: &mut Journal, mut request: Request, suffix: &str, creditor: &str| {
        request.business_key = Some(format!("{}:{hamlet_id}:{creditor}:{suffix}:{month}", request.kind));
        request.building_instance_id = Some(creditor.to_owned());
        record(journal, chart, hamlet_id, date, request).map(|outcome| outcome != Outcome::TreasuryInsufficient)
    };
    let facts_of = |kind: &str| catalog.0.get(kind).ok_or_else(|| LedgerError::Catalog { what: format!("stateArrears.{kind}") });

    let (alive, gone): (Vec<Arrear>, Vec<Arrear>) = debts.into_iter().partition(|debt| standing.contains_key(&debt.creditor_id));
    for debt in &gone {
        let request = Request {
            kind: format!("od_state_arrears_abandoned_{}", debt.kind),
            amount: debt.centimes,
            description: format!("[OD] {} dus à un bâtiment disparu : dette abandonnée - {label}", facts_of(&debt.kind)?.label),
            counterparty: Some(debt.creditor_id.clone()),
            ..Request::default()
        };
        write(journal, request, &format!("{}:abandoned", debt.kind), &debt.creditor_id)?;
    }

    let claim_id = |debt: &Arrear| format!("{}|{}", debt.kind, debt.creditor_id);
    let claims: Vec<Claim> = alive.iter().map(|debt| Claim { id: claim_id(debt), rank: debt.rank, amount: debt.centimes }).collect();
    let (paid, _) = pay_by_rank(state_cash(journal, hamlet_id), &claims);
    for debt in &alive {
        let amount = paid.get(&claim_id(debt)).copied().unwrap_or(0);
        if amount <= 0 {
            continue;
        }
        let facts = facts_of(&debt.kind)?;
        let creditor = debt.creditor_id.as_str();
        let common = Request {
            amount,
            description: format!("{} impayés réglés : {} - {label}", facts.label, standing[creditor]),
            transaction_id: Some(format!("{month}:state_arrears:{}:{creditor}", debt.kind)),
            ..Request::default()
        };
        let state_side = Request { kind: format!("state_arrears_paid_{}", debt.kind), counterparty: Some(creditor.to_owned()), ..common.clone() };
        if !write(journal, state_side, &format!("{}:paid", debt.kind), creditor)? {
            continue;
        }
        let received = Request {
            kind: facts.creditor_kind.clone(),
            account_building_id: Some(creditor.to_owned()),
            account_kind: facts.creditor_account.clone(),
            ..common
        };
        write(journal, received, &format!("{}:received", debt.kind), creditor)?;
    }
    Ok(())
}
