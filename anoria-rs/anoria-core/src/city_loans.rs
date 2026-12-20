//! A turn's installments of the city's loans (`processLoanPayments` in `PretsPanel.js`, `loanInstallmentOf`): every turn, not every month.
//! What the State cannot pay is noted on an informative line and moves nothing. Amounts are centimes.

use crate::journal::Journal;
use crate::ledger::{Chart, Date, LedgerError, Outcome, Request, must_record, record, state_cash};
use crate::money::round_half_up;

/// A loan still running, as the journal's contract gives it.
#[derive(Debug, Clone, PartialEq)]
pub struct CityLoan {
    pub id: String,
    /// `bank`, `commercial` or `external`.
    pub kind: String,
    /// Everything to pay back and its interest, fixed when the loan was contracted.
    pub total: i64,
    pub interest: i64,
    /// In turns.
    pub duration: u32,
    /// The bank that lent it; none for a partner city.
    pub lender_building_id: Option<String>,
}

impl CityLoan {
    /// The interest and the principal of one turn, each cut to the whole euro.
    fn installment(&self) -> (i64, i64) {
        let per_turn = |centimes: i64| round_half_up(centimes as f64 / 100.0 / f64::from(self.duration));
        let (payment, interest) = (per_turn(self.total), per_turn(self.interest));
        (interest * 100, (payment - interest).max(0) * 100)
    }
}

/// Each loan in turn, out of what the Treasury holds when its turn comes: the whole installment, else the interest alone, else nothing.
pub fn pay_city_loans(journal: &mut Journal, chart: &Chart, hamlet_id: &str, date: Date, loans: &[CityLoan]) -> Result<(), LedgerError> {
    for loan in loans {
        let (interest, principal) = loan.installment();
        // The payment as contracted: the principal is never below nothing.
        let payment = round_half_up(loan.total as f64 / 100.0 / f64::from(loan.duration)) * 100;
        let funds = state_cash(journal, hamlet_id);
        if funds >= payment {
            pay(journal, chart, hamlet_id, date, loan, Part::Interest, interest)?;
            pay(journal, chart, hamlet_id, date, loan, Part::Repayment, principal)?;
        } else if interest > 0 && funds >= interest {
            pay(journal, chart, hamlet_id, date, loan, Part::Interest, interest)?;
            note_unpaid(journal, chart, hamlet_id, date, loan, 0, principal)?;
        } else {
            note_unpaid(journal, chart, hamlet_id, date, loan, interest, principal)?;
        }
    }
    Ok(())
}

#[derive(Clone, Copy)]
enum Part {
    Interest,
    Repayment,
}

/// The city pays and, when a bank lent, the bank receives: two écritures, one flow.
fn pay(journal: &mut Journal, chart: &Chart, hamlet_id: &str, date: Date, loan: &CityLoan, part: Part, amount: i64) -> Result<(), LedgerError> {
    if amount <= 0 {
        return Ok(());
    }
    let (kind, received, label, flow) = match part {
        Part::Interest => ("loan_interest", "loan_interest_received", "Intérêts", "interest"),
        Part::Repayment => ("loan_repayment", "loan_repayment_received", "Remboursement", "repayment"),
    };
    let line = |kind: &str| Request {
        kind: kind.to_owned(),
        amount,
        description: format!("{label} prêt {} ({})", loan.kind, loan.id),
        business_key: Some(format!("{kind}:{}:{}", loan.id, date.turn)),
        loan_id: Some(loan.id.clone()),
        transaction_id: Some(format!("loan:{}:{flow}:{}", loan.id, date.turn)),
        ..Request::default()
    };
    // An installment already written, or refused by the Treasury, pays the lender nothing.
    if record(journal, chart, hamlet_id, date, line(kind))? != Outcome::Written {
        return Ok(());
    }
    if let Some(bank) = &loan.lender_building_id {
        let request = Request { account_building_id: Some(bank.clone()), ..line(received) };
        must_record(journal, chart, hamlet_id, date, request)?;
    }
    Ok(())
}

fn note_unpaid(
    journal: &mut Journal,
    chart: &Chart,
    hamlet_id: &str,
    date: Date,
    loan: &CityLoan,
    interest: i64,
    principal: i64,
) -> Result<(), LedgerError> {
    let label = if loan.kind == "commercial" { "commercial" } else { "bank" };
    let lines = [("loan_interest", "Intérêts prêt — impayés", interest), ("loan_repayment", "Capital prêt — impayé", principal)];
    for (source, head, amount) in lines {
        if amount <= 0 {
            continue;
        }
        let request = Request {
            kind: format!("info_{source}"),
            amount,
            description: format!("[Informatif] {head}, prêt {label} ({})", loan.id),
            business_key: Some(format!("info:{source}:{}:{}", loan.id, date.turn)),
            loan_id: Some(loan.id.clone()),
            ..Request::default()
        };
        // An interest note already written keeps the principal's from being written again.
        if record(journal, chart, hamlet_id, date, request)? != Outcome::Written {
            break;
        }
    }
    Ok(())
}
