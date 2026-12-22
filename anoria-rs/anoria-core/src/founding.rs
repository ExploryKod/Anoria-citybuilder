//! The founding capital of the companies (`FundNewCompanies.js`, `FoundingCapitalPolicy.js`): before a month is settled, a company not funded
//! yet gets its capital from the State, all of it or nothing. Whether it was is read from the journal.

use std::collections::BTreeSet;

use crate::debts::Payables;
use crate::entry::account_key;
use crate::journal::{Journal, Line, LoanTerms};
use crate::ledger::{Chart, Date, LedgerError, Request, must_record, state_cash};
use crate::money::{round_half_up, scale, to_centimes};

/// A company or the business of a house, as the month finds it.
#[derive(Debug, Clone, PartialEq)]
pub struct Need {
    pub building_id: String,
    pub account_kind: Option<String>,
    /// What its month costs at full staffing, in euros.
    pub monthly_need: f64,
    /// What its stock is worth when full, at cost, in euros.
    pub stock_value: f64,
    pub name: String,
}

/// The player's aid policy.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AidPolicy {
    pub working_capital_share: f64,
    pub loan_share: f64,
    pub shareholder_share: f64,
    pub loan_interest_rate: f64,
    pub interest_starts_after_months: u32,
}

/// The accounts that already received their capital (a purged year carries it in the balance of 101).
pub fn founded_accounts<'l>(lines: impl IntoIterator<Item = &'l Line>) -> BTreeSet<String> {
    lines
        .into_iter()
        .filter(|line| match line.kind.as_str() {
            "company_capital_received" | "shareholder_capital_received" | "aid_loan_received" => true,
            "year_closing" => line.entry().is_some_and(|entry| entry.legs().iter().any(|leg| leg.account == "101")),
            _ => false,
        })
        .filter_map(|line| line.account_key().map(str::to_owned))
        .collect()
}

/// Funds every company not funded yet. Returns what those the Treasury could not fund whole are owed, in centimes.
#[allow(clippy::too_many_arguments)]
pub fn fund_new_companies(
    journal: &mut Journal,
    chart: &Chart,
    payables: &Payables,
    hamlet_id: &str,
    date: Date,
    month_label: &str,
    policy: AidPolicy,
    needs: &[Need],
) -> Result<i64, LedgerError> {
    let founded = founded_accounts(journal.lines());
    let mut waiting = 0;
    for need in needs {
        let account = account_key(Some(&need.building_id), need.account_kind.as_deref())?.expect("a building's account");
        if founded.contains(&account) {
            continue;
        }
        let working = scale(to_centimes(need.stock_value), &[policy.working_capital_share]);
        let loan = scale(working, &[policy.loan_share]);
        let shareholder = scale(working, &[policy.shareholder_share]);
        // The participation takes what the loan and the shareholding leave, and is added to the founding capital.
        let capital = round_half_up(need.monthly_need * payables.founding_capital_months * 100.0) + working - loan - shareholder;
        let owed = capital + shareholder + loan;
        // The Treasury is read again for each company: each one funded lowers it.
        if owed > state_cash(journal, hamlet_id) {
            waiting += owed;
            continue;
        }

        let terms = LoanTerms { interest_rate: policy.loan_interest_rate, interest_starts_after_months: policy.interest_starts_after_months };
        let forms = [
            (capital, "company_capital_paid", "Fonds propres versés à", "company_capital_received", "Fonds propres reçus de la ville par", None),
            (shareholder, "shareholder_capital_paid", "Fonds propres versés en tant qu’actionnaire à", "shareholder_capital_received", "Fonds propres reçus de la ville actionnaire par", None),
            (loan, "aid_loan_paid", "Fonds de roulement prêté à", "aid_loan_received", "Fonds de roulement prêté par la ville à", Some(terms)),
        ];
        for (amount, paid_type, paid_label, received_type, received_label, loan_terms) in forms {
            if amount <= 0 {
                continue;
            }
            let given = |kind: &str, label: &str| Request {
                kind: kind.to_owned(),
                amount,
                description: format!("{label} {} - {month_label}", need.name),
                business_key: Some(format!("{kind}:{hamlet_id}:{account}")),
                building_instance_id: Some(need.building_id.clone()),
                loan: loan_terms,
                ..Request::default()
            };
            let paid = Request { counterparty: Some(need.building_id.clone()), ..given(paid_type, paid_label) };
            must_record(journal, chart, hamlet_id, date, paid)?;
            let received = Request {
                account_building_id: Some(need.building_id.clone()),
                account_kind: need.account_kind.clone(),
                ..given(received_type, received_label)
            };
            must_record(journal, chart, hamlet_id, date, received)?;
        }
    }
    Ok(waiting)
}
