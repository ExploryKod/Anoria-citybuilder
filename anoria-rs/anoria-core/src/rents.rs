//! The month's rents (`SettleHouseRents.js`, `RentPolicy.js`): every house pays the owner what it owes as far as its money goes, what it
//! cannot pay stays a debt; the business of a house pays for its premises apart. The city's housing aid pays the owner a share of each rent, and
//! the house owes the rest only. Amounts are centimes.

use std::collections::BTreeMap;

use crate::debts::{Claim, OpenDebts, Payables, plan_company_payments};
use crate::journal::{Journal, Line};
use crate::ledger::{Chart, Date, LedgerError, Outcome, Request, cash_of, holder_of, must_record, record};
use crate::money::scale;

const PERSONAL_ACCOUNT: &str = "particulier";

/// The business of a house that works in premises of the owner's.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Premises {
    pub account_kind: String,
    pub label: String,
    /// What the owner asks for them this month.
    pub rent: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tenant {
    pub id: String,
    pub name: String,
    /// What the owner asks for the home this month.
    pub rent: i64,
    pub premises: Option<Premises>,
    /// The day the household that lives there began.
    pub lived_in_since: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rentals {
    pub owner_id: String,
    pub owner_name: String,
    /// The business account of the owner's property company.
    pub owner_account: String,
    pub tenants: Vec<Tenant>,
}

/// The month settled, which is not the date the lines are written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Settled {
    pub year: u32,
    pub month_index: u8,
    /// As the calendar names it, with its year.
    pub label: String,
    /// The turn it began on.
    pub first_day: i64,
}

/// What each house owes: what fell due less what it paid or was written off.
pub fn rent_debts<'l>(lines: impl IntoIterator<Item = &'l Line>) -> BTreeMap<String, i64> {
    let mut debts: BTreeMap<String, i64> = BTreeMap::new();
    for line in lines {
        let (house, change) = match line.kind.as_str() {
            "info_rent_due" => (line.counterparty.as_deref(), line.amount),
            "rent_paid" => (holder_of(line).map(|(house, _)| house), -line.amount),
            "info_rent_written_off" => (line.counterparty.as_deref(), -line.amount),
            _ => continue,
        };
        if let Some(house) = house {
            *debts.entry(house.to_owned()).or_default() += change;
        }
    }
    debts
}

/// How many months in a row each house has ended owing rent (`rentArrearsMonthsByHouse`); a house that owes nothing is left out.
pub fn rent_arrears_months(lines: &[Line], turns_per_year: u32) -> BTreeMap<String, i64> {
    let mut changes: BTreeMap<String, BTreeMap<(u32, Option<u8>), i64>> = BTreeMap::new();
    for line in lines {
        let (house, change) = match line.kind.as_str() {
            "info_rent_due" => (line.counterparty.as_deref(), line.amount),
            "rent_paid" => (holder_of(line).map(|(house, _)| house), -line.amount),
            "info_rent_written_off" => (line.counterparty.as_deref(), -line.amount),
            _ => continue,
        };
        if let Some(house) = house {
            *changes.entry(house.to_owned()).or_default().entry((line.turn / turns_per_year, line.month)).or_default() += change;
        }
    }
    changes
        .into_iter()
        .filter_map(|(house, months)| {
            let (mut balance, mut running) = (0, 0);
            for change in months.values() {
                balance += change;
                running = if balance > 0 { running + 1 } else { 0 };
            }
            (running > 0).then_some((house, running))
        })
        .collect()
}

struct Books<'a> {
    journal: &'a mut Journal,
    chart: &'a Chart,
    hamlet_id: &'a str,
    written: Date,
}

impl Books<'_> {
    fn record(&mut self, request: Request) -> Result<(), LedgerError> {
        must_record(self.journal, self.chart, self.hamlet_id, self.written, request)
    }
}

/// A line of rent: once per type, house, owner and month.
fn line(kind: &str, amount: i64, description: String, tenant: &str, owner: &str, settled: &Settled) -> Request {
    Request {
        kind: kind.to_owned(),
        amount,
        description,
        business_key: Some(format!("{kind}:{tenant}:{owner}:{}:{}", settled.year, settled.month_index)),
        ..Request::default()
    }
}

/// What the city could not pay of its housing aid, and owes the owner.
#[allow(clippy::too_many_arguments)]
pub fn settle_house_rents(
    journal: &mut Journal,
    chart: &Chart,
    payables: &Payables,
    hamlet_id: &str,
    written: Date,
    settled: &Settled,
    rentals: &Rentals,
    aid_rate: f64,
) -> Result<i64, LedgerError> {
    // Both read once, before the month's own lines.
    let debts = rent_debts(journal.lines());
    let open = payables.open(journal.lines())?;
    let owner = &rentals.owner_id;
    let month = format!("{}:{}", settled.year, settled.month_index);
    let mut books = Books { journal, chart, hamlet_id, written };
    let mut aid_unpaid = 0;

    for tenant in &rentals.tenants {
        let id = &tenant.id;
        // A household that moved in during the month owes nothing for it: its first rent is the next month's, which it lived in whole.
        let since = tenant.lived_in_since.ok_or_else(|| LedgerError::Catalog { what: format!("day since when the house {id} is lived in") })?;
        if since > settled.first_day {
            continue;
        }
        let aid = scale(tenant.rent, &[aid_rate]);
        let rent = tenant.rent - aid;
        let owed = debts.get(id).copied().unwrap_or(0) + rent;
        let paid = owed.min(cash_of(books.journal, hamlet_id, &format!("{id}/{PERSONAL_ACCOUNT}")).max(0));
        let names = format!("{} → {}", tenant.name, rentals.owner_name);

        if aid > 0 && !pay_aid(&mut books, rentals, tenant, aid, settled)? {
            aid_unpaid += aid;
        }
        if rent > 0 {
            books.record(Request {
                account_building_id: Some(owner.clone()),
                account_kind: Some(rentals.owner_account.clone()),
                counterparty: Some(id.clone()),
                ..line("info_rent_due", rent, format!("[Informatif] Loyer dû {names} - {}", settled.label), id, owner, settled)
            })?;
        }
        if paid > 0 {
            let transaction = Some(format!("{month}:rent:{id}:{owner}"));
            books.record(Request {
                account_building_id: Some(id.clone()),
                account_kind: Some(PERSONAL_ACCOUNT.to_owned()),
                counterparty: Some(owner.clone()),
                transaction_id: transaction.clone(),
                ..line("rent_paid", paid, format!("Loyer payé {names} - {}", settled.label), id, owner, settled)
            })?;
            books.record(Request {
                account_building_id: Some(owner.clone()),
                account_kind: Some(rentals.owner_account.clone()),
                counterparty: Some(id.clone()),
                transaction_id: transaction,
                ..line("rent_received", paid, format!("Loyer perçu {names} - {}", settled.label), id, owner, settled)
            })?;
        }
        if let Some(premises) = &tenant.premises {
            settle_premises(&mut books, payables, &open, rentals, tenant, premises, settled)?;
        }
    }
    Ok(aid_unpaid)
}

/// The city's share of one rent, the city's line first: `false` when its Treasury cannot pay it, and it owes it.
fn pay_aid(books: &mut Books<'_>, rentals: &Rentals, tenant: &Tenant, aid: i64, settled: &Settled) -> Result<bool, LedgerError> {
    let (id, owner) = (&tenant.id, &rentals.owner_id);
    let words = format!("Aide au logement {} → {} - {}", tenant.name, rentals.owner_name, settled.label);
    let transaction = Some(format!("{}:{}:housing_aid:{id}:{owner}", settled.year, settled.month_index));
    let city = |kind: &str, description: String| Request { counterparty: Some(owner.clone()), ..line(kind, aid, description, id, owner, settled) };
    let payment = Request { transaction_id: transaction.clone(), ..city("housing_aid", words.clone()) };
    if record(books.journal, books.chart, books.hamlet_id, books.written, payment)? == Outcome::TreasuryInsufficient {
        books.record(city("od_state_arrears_housing_aid", format!("[OD] {words} : à payer")))?;
        return Ok(false);
    }
    books.record(Request {
        account_building_id: Some(owner.clone()),
        account_kind: Some(rentals.owner_account.clone()),
        counterparty: Some(id.clone()),
        transaction_id: transaction,
        ..line("housing_aid_received", aid, words, id, owner, settled)
    })?;
    Ok(true)
}

/// The business pays its old debt of rent first, then the rent of the month; what it cannot pay is a debt, booked on both sides.
fn settle_premises(
    books: &mut Books<'_>,
    payables: &Payables,
    open: &OpenDebts,
    rentals: &Rentals,
    tenant: &Tenant,
    premises: &Premises,
    settled: &Settled,
) -> Result<(), LedgerError> {
    let (id, owner) = (&tenant.id, &rentals.owner_id);
    let account = format!("{id}/{}", premises.account_kind);
    let owed = open.iter().find(|debt| debt.account == account && debt.creditor_id.as_ref() == Some(owner) && debt.kind == "premises_rent");
    if premises.rent <= 0 && owed.is_none() {
        return Ok(());
    }
    let kind = payables.kinds.get("premises_rent").ok_or_else(|| LedgerError::Catalog { what: "payables.premises_rent".to_owned() })?;
    let claim = |name: &str, amount| Claim { id: name.to_owned(), rank: kind.rank, amount };
    let plan = plan_company_payments(
        cash_of(books.journal, books.hamlet_id, &account),
        &owed.map(|debt| claim("debt", debt.centimes)).into_iter().collect::<Vec<_>>(),
        &[claim("rent", premises.rent)],
    );
    let names = format!("{} · {} → {}", tenant.name, premises.label, rentals.owner_name);
    let month = format!("{}:{}", settled.year, settled.month_index);
    let tenant_side = |request: Request| Request {
        account_building_id: Some(id.clone()),
        account_kind: Some(premises.account_kind.clone()),
        counterparty: Some(owner.clone()),
        ..request
    };
    let owner_side = |request: Request| Request {
        account_building_id: Some(owner.clone()),
        account_kind: Some(rentals.owner_account.clone()),
        counterparty: Some(id.clone()),
        ..request
    };

    let payments = [
        (kind.settlement.as_str(), "premises_rent_debt_received", plan.debt_paid.get("debt"), "Loyer du local impayé"),
        ("premises_rent_paid", "premises_rent_received", plan.charge_paid.get("rent"), "Loyer du local"),
    ];
    for (paid_type, received_type, amount, label) in payments {
        let amount = amount.copied().unwrap_or(0);
        if amount <= 0 {
            continue;
        }
        let transaction = Some(format!("{month}:{paid_type}:{id}:{owner}"));
        let side = |kind: &str, verb: &str| Request {
            transaction_id: transaction.clone(),
            ..line(kind, amount, format!("{label} {verb} {names} - {}", settled.label), id, owner, settled)
        };
        books.record(tenant_side(side(paid_type, "payé")))?;
        books.record(owner_side(side(received_type, "perçu")))?;
    }

    let unpaid = plan.charge_unpaid.get("rent").copied().unwrap_or(0);
    if unpaid > 0 {
        let side = |kind: &str, words: &str| Request {
            building_instance_id: Some(id.clone()),
            transaction_id: Some(format!("{month}:rent_due:{id}")),
            ..line(kind, unpaid, format!("[OD] {words} {names} - {}", settled.label), id, owner, settled)
        };
        books.record(tenant_side(side(&kind.payable, "Loyer du local non payé")))?;
        books.record(owner_side(side("od_receivable_premises_rent", "Loyer du local à encaisser")))?;
    }
    Ok(())
}
