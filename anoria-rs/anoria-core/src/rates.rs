//! The rates of money, all per year, and what the month takes out of them (`LoanRatePolicy.js`, `BankCatalog.js`). Amounts are centimes.

use serde_json::Value;

use crate::ledger::LedgerError;
use crate::money::{rate_of, round_half_up};

pub const MONTHS_PER_YEAR: i64 = 12;

/// The figures of the catalog export's `bank`.
#[derive(Debug, Clone, Copy)]
pub struct BankRules {
    pub savings_spread: f64,
    pub deposit_facility_spread: f64,
    pub marginal_spread: f64,
    pub collateral_haircut: f64,
    pub guarantee_premium_rate: f64,
    pub company_credit_spread: f64,
    pub company_credit_ceiling_months: f64,
    pub company_credit_max_rate: f64,
    pub cash_buffer_months: f64,
    pub savings_base_share: f64,
    pub savings_sensitivity: f64,
}

/// The central bank's rates around the policy rate.
#[derive(Debug, Clone, Copy)]
pub struct Corridor {
    pub deposit: f64,
    pub main: f64,
    pub marginal: f64,
}

/// What a month of one facility pays, adds to the debt and repays.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct DebtMonth {
    pub interest_paid: i64,
    pub interest_capitalised: i64,
    pub repayment: i64,
}

impl BankRules {
    pub fn from_json(catalogs: &Value) -> Result<Self, LedgerError> {
        let figure = |name: &str| catalogs["bank"][name].as_f64().ok_or_else(|| LedgerError::Catalog { what: format!("bank.{name}") });
        Ok(Self {
            savings_spread: figure("SAVINGS_RATE_SPREAD")?,
            deposit_facility_spread: figure("DEPOSIT_FACILITY_SPREAD")?,
            marginal_spread: figure("MARGINAL_LENDING_SPREAD")?,
            collateral_haircut: figure("COLLATERAL_HAIRCUT")?,
            guarantee_premium_rate: figure("DEPOSIT_GUARANTEE_PREMIUM_RATE")?,
            company_credit_spread: figure("COMPANY_CREDIT_SPREAD")?,
            company_credit_ceiling_months: figure("COMPANY_CREDIT_CEILING_MONTHS")?,
            company_credit_max_rate: figure("COMPANY_CREDIT_MAX_ACCEPTED_RATE")?,
            cash_buffer_months: figure("HOUSEHOLD_CASH_BUFFER_MONTHS")?,
            savings_base_share: figure("HOUSEHOLD_SAVINGS_BASE_SHARE")?,
            savings_sensitivity: figure("HOUSEHOLD_SAVINGS_RATE_SENSITIVITY")?,
        })
    }

    pub fn savings_rate(&self, policy_rate: f64) -> f64 {
        (policy_rate - self.savings_spread).max(0.0)
    }

    pub fn company_credit_rate(&self, policy_rate: f64) -> f64 {
        policy_rate + self.company_credit_spread
    }

    /// How much of its credit ceiling a company is willing to take at this rate.
    pub fn company_credit_appetite(&self, credit_rate: f64) -> f64 {
        (1.0 - credit_rate / self.company_credit_max_rate).max(0.0)
    }

    pub fn corridor(&self, policy_rate: f64) -> Corridor {
        Corridor { deposit: (policy_rate - self.deposit_facility_spread).max(0.0), main: policy_rate, marginal: policy_rate + self.marginal_spread }
    }

    /// What a bank may still owe the central bank against its loans, the one it is about to make included.
    pub fn collateral_capacity(&self, loans: i64, owed: i64, new_lending: i64) -> i64 {
        let pledged = (loans.max(0) + new_lending) as f64 * (1.0 - self.collateral_haircut);
        (round_half_up(pledged) - owed).max(0)
    }

    /// What a household saves or draws this month, in whole euros: `(deposit, withdraw)`, one of them nothing.
    pub fn savings_move(&self, cash: i64, income: i64, spending: i64, savings: i64, savings_rate: f64) -> (i64, i64) {
        let whole_euros = |centimes: f64| (centimes.max(0.0) / 100.0).floor() as i64 * 100;
        let buffer = round_half_up(income.max(spending).max(0) as f64 * self.cash_buffer_months);
        if cash > buffer {
            let share = (self.savings_base_share + self.savings_sensitivity * savings_rate).min(1.0);
            return (whole_euros((cash - buffer) as f64 * share), 0);
        }
        let lacking = ((buffer - cash) + 99).div_euclid(100) * 100;
        (0, whole_euros(savings as f64).min(lacking))
    }
}

/// The cash a bank must keep against its deposits.
pub fn required_reserve(deposits: i64, reserve_ratio: f64) -> i64 {
    round_half_up(deposits.max(0) as f64 * reserve_ratio)
}

/// A month of a loan that pays its interest as far as the cash goes and adds the rest to the debt: `(paid, capitalised)`.
pub fn month_interest(outstanding: i64, yearly_rate: f64, cash: i64) -> (i64, i64) {
    if outstanding <= 0 {
        return (0, 0);
    }
    let interest = rate_of(outstanding, yearly_rate, 1, MONTHS_PER_YEAR);
    let paid = cash.max(0).min(interest);
    (paid, interest - paid)
}

/// What the central bank pays in a month on the reserves above the reserve due.
pub fn reserves_interest(reserves: i64, required: i64, deposit_rate: f64) -> i64 {
    rate_of((reserves - required).max(0), deposit_rate, 1, MONTHS_PER_YEAR)
}

/// A month of the bank's debt to the central bank, `(main, marginal)`: the dearest is served first.
pub fn refinancing_month(main: i64, marginal: i64, rates: Corridor, reserves: i64, deposits: i64, reserve_ratio: f64) -> (DebtMonth, DebtMonth) {
    let (marginal_paid, marginal_capitalised) = month_interest(marginal, rates.marginal, reserves);
    let after_marginal = reserves - marginal_paid;
    let (main_paid, main_capitalised) = month_interest(main, rates.main, after_marginal);
    let free = (after_marginal - main_paid - required_reserve(deposits, reserve_ratio)).max(0);
    let marginal_repayment = (marginal + marginal_capitalised).min(free);
    let main_repayment = (main + main_capitalised).min(free - marginal_repayment);
    (
        DebtMonth { interest_paid: main_paid, interest_capitalised: main_capitalised, repayment: main_repayment },
        DebtMonth { interest_paid: marginal_paid, interest_capitalised: marginal_capitalised, repayment: marginal_repayment },
    )
}
