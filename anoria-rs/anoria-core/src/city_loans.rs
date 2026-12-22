//! A turn's installments of the city's loans (`processLoanPayments` in `PretsPanel.js`, `loanInstallmentOf`): every turn, not every month.
//! What the State cannot pay stays owed: the interest is booked as a debt (1688), the capital stays on the loan's account. Amounts are centimes.

use crate::journal::Journal;
use crate::ledger::{Chart, Date, LedgerError, Outcome, Request, must_record, record, state_cash};
use crate::money::round_half_up;

/// A loan with something still owed, as the journal's contract gives it.
#[derive(Debug, Clone, PartialEq)]
pub struct CityLoan {
    pub id: String,
    /// `bank`, `commercial` or `external`.
    pub kind: String,
    /// What was borrowed.
    pub borrowed: i64,
    /// The contract's rates per year, fractions, and the turns its year lasts.
    pub yearly_rate: f64,
    pub late_surcharge_rate: f64,
    pub turns_per_year: u32,
    /// In turns: the whole schedule, and what is left of it (nothing once it has run out).
    pub duration: u32,
    pub remaining_turns: u32,
    /// The principal still owed, and the interest that fell due unpaid.
    pub outstanding: i64,
    pub arrears_interest: i64,
    /// The bank that lent it; none for a partner city.
    pub lender_building_id: Option<String>,
}

/// What a loan asks this turn, in the order it is paid.
struct Due {
    arrears_interest: i64,
    interest: i64,
    arrears_principal: i64,
    principal: i64,
}

impl CityLoan {
    /// The capital the constant annuity leaves owed after that many turns (`amortizationOf`: multiplications only, so both sides round alike).
    fn balance_after(&self, turns: u32) -> i64 {
        let rate = self.yearly_rate / f64::from(self.turns_per_year);
        let mut growth = 1.0;
        for _ in 0..self.duration {
            growth *= 1.0 + rate;
        }
        let borrowed = self.borrowed as f64;
        let annuity = if rate == 0.0 { round_half_up(borrowed / f64::from(self.duration)) } else { round_half_up(borrowed * rate * growth / (growth - 1.0)) };
        let mut balance = self.borrowed;
        for turn in 1..=turns {
            let interest = round_half_up(balance as f64 * rate);
            balance -= if turn == self.duration { balance } else { (annuity - interest).min(balance).max(0) };
        }
        balance
    }

    fn due(&self) -> Due {
        let elapsed = self.duration - self.remaining_turns;
        let before = self.balance_after(elapsed);
        let after = if elapsed < self.duration { self.balance_after(elapsed + 1) } else { before };
        let arrears_principal = (self.outstanding - before).max(0);
        let principal = (before - after).min(self.outstanding - arrears_principal).max(0);
        let turns_per_year = f64::from(self.turns_per_year);
        let late = round_half_up((arrears_principal + self.arrears_interest) as f64 * self.late_surcharge_rate / turns_per_year);
        let interest = round_half_up(self.outstanding as f64 * (self.yearly_rate / turns_per_year)) + late;
        Due { arrears_interest: self.arrears_interest, interest, arrears_principal, principal }
    }
}

/// Each loan in turn, out of what the Treasury holds when its turn comes: the oldest debt first, interest before capital; what it cannot cover stays owed.
pub fn pay_city_loans(journal: &mut Journal, chart: &Chart, hamlet_id: &str, date: Date, loans: &[CityLoan]) -> Result<(), LedgerError> {
    for loan in loans {
        let due = loan.due();
        let mut cash = state_cash(journal, hamlet_id).max(0);
        let mut take = |amount: i64| {
            let paid = cash.min(amount);
            cash -= paid;
            paid
        };
        let arrears_interest = take(due.arrears_interest);
        let interest = take(due.interest);
        let arrears_principal = take(due.arrears_principal);
        let principal = take(due.principal);

        pay(journal, chart, hamlet_id, date, loan, Part::Arrears, arrears_interest)?;
        pay(journal, chart, hamlet_id, date, loan, Part::Interest, interest)?;
        pay(journal, chart, hamlet_id, date, loan, Part::Repayment, arrears_principal + principal)?;
        note_interest_due(journal, chart, hamlet_id, date, loan, due.interest - interest)?;
        note_unpaid_principal(journal, chart, hamlet_id, date, loan, due.principal - principal)?;
    }
    Ok(())
}

#[derive(Clone, Copy)]
enum Part {
    Arrears,
    Interest,
    Repayment,
}

/// The city pays and, when a bank lent, the bank receives: two écritures, one flow.
fn pay(journal: &mut Journal, chart: &Chart, hamlet_id: &str, date: Date, loan: &CityLoan, part: Part, amount: i64) -> Result<(), LedgerError> {
    if amount <= 0 {
        return Ok(());
    }
    let (kind, received, label, flow) = match part {
        Part::Arrears => ("loan_arrears_interest_paid", "loan_interest_received", "Intérêts en retard,", "arrears"),
        Part::Interest => ("loan_interest", "loan_interest_received", "Intérêts", "interest"),
        Part::Repayment => ("loan_repayment", "loan_repayment_received", "Remboursement", "repayment"),
    };
    let line = |kind: &str, key: String| Request {
        kind: kind.to_owned(),
        amount,
        description: format!("{label} prêt {} ({})", loan.kind, loan.id),
        business_key: Some(key),
        loan_id: Some(loan.id.clone()),
        transaction_id: Some(format!("loan:{}:{flow}:{}", loan.id, date.turn)),
        ..Request::default()
    };
    // An installment already written, or refused by the Treasury, pays the lender nothing.
    if record(journal, chart, hamlet_id, date, line(kind, format!("{kind}:{}:{}", loan.id, date.turn)))? != Outcome::Written {
        return Ok(());
    }
    if let Some(bank) = &loan.lender_building_id {
        // Overdue interest and this turn's are two lines of the bank in one turn: each its own key.
        let key = match part {
            Part::Arrears => format!("{received}:arrears:{}:{}", loan.id, date.turn),
            _ => format!("{received}:{}:{}", loan.id, date.turn),
        };
        let request = Request { account_building_id: Some(bank.clone()), ..line(received, key) };
        must_record(journal, chart, hamlet_id, date, request)?;
    }
    Ok(())
}

/// Interest that fell due unpaid: a charge and a debt, no money moves.
fn note_interest_due(journal: &mut Journal, chart: &Chart, hamlet_id: &str, date: Date, loan: &CityLoan, amount: i64) -> Result<(), LedgerError> {
    if amount <= 0 {
        return Ok(());
    }
    let request = Request {
        kind: "od_loan_interest_due".to_owned(),
        amount,
        description: format!("Intérêts impayés, prêt {} ({})", loan.kind, loan.id),
        business_key: Some(format!("od_loan_interest_due:{}:{}", loan.id, date.turn)),
        loan_id: Some(loan.id.clone()),
        ..Request::default()
    };
    record(journal, chart, hamlet_id, date, request)?;
    Ok(())
}

fn note_unpaid_principal(journal: &mut Journal, chart: &Chart, hamlet_id: &str, date: Date, loan: &CityLoan, amount: i64) -> Result<(), LedgerError> {
    if amount <= 0 {
        return Ok(());
    }
    let label = if loan.kind == "commercial" { "commercial" } else { "bank" };
    let request = Request {
        kind: "info_loan_repayment".to_owned(),
        amount,
        description: format!("[Informatif] Capital prêt — impayé, prêt {label} ({})", loan.id),
        business_key: Some(format!("info:loan_repayment:{}:{}", loan.id, date.turn)),
        loan_id: Some(loan.id.clone()),
        ..Request::default()
    };
    record(journal, chart, hamlet_id, date, request)?;
    Ok(())
}
