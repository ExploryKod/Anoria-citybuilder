//! What the households do with their money each month, and the interest their savings earn each year (`SettleHouseholdSavings.js`,
//! `RecordHouseholdDeposit.js`, `RecordHouseholdWithdrawal.js`, `SettleBankDepositInterest.js`, `DepositBalancePolicy.js`). Savings are read
//! from the journal's deposit lines. Amounts are centimes.

use std::collections::{BTreeMap, BTreeSet};

use crate::debts::Payables;
use crate::fold::Span;
use crate::journal::{Journal, Line, newest_first};
use crate::ledger::{Chart, Date, LedgerError, Outcome, Request, cash_of, holder_of, must_record, record};
use crate::money::{rate_of, round_half_up};
use crate::rates::{BankRules, MONTHS_PER_YEAR};

/// The claim of a household on its bank, the shares it bought and what those who left took along: what moves its cash against them is neither income nor spending.
const SAVINGS_ACCOUNTS: [&str; 3] = ["275", "261", "467"];
const PERSONAL_ACCOUNT: &str = "particulier";

/// `1` for a line that adds to the savings, `-1` for one that takes from them, `0` otherwise.
fn sign_of(kind: &str) -> i64 {
    match kind {
        "deposit" | "od_deposit_interest_credited" => 1,
        "withdrawal" | "deposit_guarantee_received" | "od_deposit_lost" => -1,
        _ => 0,
    }
}

/// What each house holds at this bank.
pub fn deposit_balances<'l>(lines: impl IntoIterator<Item = &'l Line>, bank: &str) -> BTreeMap<String, i64> {
    let mut balances = BTreeMap::new();
    for line in lines {
        if line.counterparty.as_deref() != Some(bank) || sign_of(&line.kind) == 0 {
            continue;
        }
        if let Some((house, _)) = holder_of(line) {
            *balances.entry(house.to_owned()).or_default() += sign_of(&line.kind) * line.amount;
        }
    }
    balances
}

fn deposit_balance(journal: &Journal, house: &str, bank: &str) -> i64 {
    deposit_balances(journal.lines(), bank).get(house).copied().unwrap_or(0)
}

/// Why a household's move was not made.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    ZeroAmount,
    InsufficientFunds,
    InsufficientDeposit,
    AlreadyMade,
}

pub struct Move<'a> {
    pub house: &'a str,
    pub bank: &'a str,
    pub amount: i64,
    pub description: String,
    /// Set for the household's own monthly move, none for the player's.
    pub business_key: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Way {
    Deposit,
    Withdrawal,
}

/// Moves money between a house's account and its savings: the house's line, then the bank's. `None`: made.
pub fn move_savings(journal: &mut Journal, chart: &Chart, hamlet_id: &str, date: Date, way: Way, asked: Move) -> Result<Option<Refusal>, LedgerError> {
    let amount = round_half_up(asked.amount as f64 / 100.0) * 100;
    if amount <= 0 {
        return Ok(Some(Refusal::ZeroAmount));
    }
    let (house_type, bank_type) = match way {
        Way::Deposit => {
            if cash_of(journal, hamlet_id, &format!("{}/{PERSONAL_ACCOUNT}", asked.house)) < amount {
                return Ok(Some(Refusal::InsufficientFunds));
            }
            ("deposit", "deposit_received")
        }
        Way::Withdrawal => {
            if deposit_balance(journal, asked.house, asked.bank) < amount {
                return Ok(Some(Refusal::InsufficientDeposit));
            }
            ("withdrawal", "withdrawal_paid")
        }
    };
    let common = Request {
        amount,
        description: asked.description,
        transaction_id: Some(format!("{}#{}", date.turn, journal.lines().len())),
        ..Request::default()
    };
    let house_line = Request {
        kind: house_type.to_owned(),
        account_building_id: Some(asked.house.to_owned()),
        account_kind: Some(PERSONAL_ACCOUNT.to_owned()),
        counterparty: Some(asked.bank.to_owned()),
        business_key: asked.business_key.clone(),
        ..common.clone()
    };
    match record(journal, chart, hamlet_id, date, house_line)? {
        Outcome::Written => {}
        Outcome::Duplicate => return Ok(Some(Refusal::AlreadyMade)),
        Outcome::TreasuryInsufficient => return Ok(Some(Refusal::InsufficientFunds)),
    }
    let bank_line = Request {
        kind: bank_type.to_owned(),
        account_building_id: Some(asked.bank.to_owned()),
        counterparty: Some(asked.house.to_owned()),
        business_key: asked.business_key.map(|key| format!("{key}:bank")),
        ..common
    };
    let (kind, description) = (bank_line.kind.clone(), bank_line.description.clone());
    match record(journal, chart, hamlet_id, date, bank_line)? {
        Outcome::Written => Ok(None),
        _ => Err(LedgerError::NotRecorded { kind, description }),
    }
}

/// The month's saving or drawing of every household, once the pay, the bills and the rents are settled.
#[allow(clippy::too_many_arguments)]
pub fn settle_household_savings(
    journal: &mut Journal,
    chart: &Chart,
    payables: &Payables,
    rules: &BankRules,
    hamlet_id: &str,
    date: Date,
    month_name: &str,
    bank: &str,
    savings_rate: f64,
    households: &[String],
) -> Result<(), LedgerError> {
    let month = date.month_index + 1;
    let previous = match date.month_index {
        0 => date.year.checked_sub(1).map(|year| Span::Month(year, MONTHS_PER_YEAR as u8)),
        _ => Some(Span::Month(date.year, month - 1)),
    };
    let savings = deposit_balances(journal.lines(), bank);
    // A household that owes pays its debt before it saves.
    let in_debt: BTreeSet<String> = payables
        .open(journal.lines())?
        .into_iter()
        .filter(|debt| debt.account_kind.as_deref() == Some(PERSONAL_ACCOUNT))
        .map(|debt| debt.debtor_id)
        .collect();

    for house in households {
        let account = format!("{house}/{PERSONAL_ACCOUNT}");
        let flows = |span: Span| journal.fold().cash_flows_of(Some(&account), Some(hamlet_id), span);
        let income = flows(Span::Month(date.year, month)).iter().filter(|(other, _)| !SAVINGS_ACCOUNTS.contains(&&***other)).map(|(_, flow)| flow.r#in).sum();
        let spending =
            previous.map_or(0, |span| flows(span).iter().filter(|(other, _)| !SAVINGS_ACCOUNTS.contains(&&***other)).map(|(_, flow)| flow.out).sum());
        let cash = cash_of(journal, hamlet_id, &account);
        let (deposit, withdraw) = rules.savings_move(cash, income, spending, savings.get(house).copied().unwrap_or(0), savings_rate);
        let (way, amount, label, key) = if deposit > 0 && !in_debt.contains(house) {
            (Way::Deposit, deposit, "Épargne du mois", "household_saving")
        } else if withdraw > 0 {
            (Way::Withdrawal, withdraw, "Retrait sur l'épargne", "household_drawing")
        } else {
            continue;
        };
        // A move the household cannot make, or made already this month, is no defect.
        let asked = Move {
            house,
            bank,
            amount,
            description: format!("{label} - {month_name} {}", date.year),
            business_key: Some(format!("{key}:{hamlet_id}:{house}:{}:{}", date.year, date.month_index)),
        };
        move_savings(journal, chart, hamlet_id, date, way, asked)?;
    }
    Ok(())
}

/// The interest each (house, bank) pair earned over a year, on the lowest balance of each month, in the order the pairs first saved.
pub fn deposit_interests(lines: &[Line], year: u32, rate: f64) -> Vec<(String, String, i64)> {
    struct Pair {
        house: String,
        bank: String,
        opening: i64,
        months: [i64; MONTHS_PER_YEAR as usize],
    }
    let mut pairs: Vec<Pair> = Vec::new();
    for line in newest_first(lines) {
        let sign = sign_of(&line.kind);
        let (Some((house, _)), Some(bank), true) = (holder_of(line), &line.counterparty, sign != 0 && line.year() <= year) else {
            continue;
        };
        let at = pairs.iter().position(|pair| pair.house == house && &pair.bank == bank).unwrap_or_else(|| {
            pairs.push(Pair { house: house.to_owned(), bank: bank.clone(), opening: 0, months: [0; MONTHS_PER_YEAR as usize] });
            pairs.len() - 1
        });
        match line.month {
            Some(month) if line.year() == year => pairs[at].months[usize::from(month) - 1] += sign * line.amount,
            _ => pairs[at].opening += sign * line.amount,
        }
    }
    pairs
        .into_iter()
        .filter_map(|pair| {
            let mut balance = pair.opening;
            let mut earned = 0;
            for movement in pair.months {
                let closing = balance + movement;
                earned += balance.min(closing).max(0);
                balance = closing;
            }
            let interest = rate_of(earned, rate, 1, MONTHS_PER_YEAR);
            (interest > 0).then_some((pair.house, pair.bank, interest))
        })
        .collect()
}

/// Once a year, on the last month: the interest is added to the savings, on both sides. `standing` names the buildings by their id.
pub fn settle_deposit_interest(
    journal: &mut Journal,
    chart: &Chart,
    hamlet_id: &str,
    delivered: Date,
    rate: f64,
    standing: &BTreeMap<String, String>,
) -> Result<(), LedgerError> {
    if i64::from(delivered.month_index) != MONTHS_PER_YEAR - 1 {
        return Ok(());
    }
    for (house, bank, interest) in deposit_interests(journal.lines(), delivered.year, rate) {
        // A house that left with its savings returned has closed its account.
        if !standing.contains_key(&house) && deposit_balance(journal, &house, &bank) == 0 {
            continue;
        }
        let name = |id: &str| standing.get(id).ok_or_else(|| LedgerError::Unnamed { building: id.to_owned() });
        let common = Request {
            amount: interest,
            description: format!("Intérêts d'épargne : {} à {} - année {}", name(&house)?, name(&bank)?, delivered.year),
            transaction_id: Some(format!("deposit_interest:{house}:{bank}:{}:{}", delivered.year, delivered.month_index)),
            ..Request::default()
        };
        let key = |kind: &str| Some(format!("{kind}:{house}:{bank}:{}:{}", delivered.year, delivered.month_index));
        let credited = Request {
            kind: "od_deposit_interest_credited".to_owned(),
            business_key: key("od_deposit_interest_credited"),
            account_building_id: Some(house.clone()),
            account_kind: Some(PERSONAL_ACCOUNT.to_owned()),
            counterparty: Some(bank.clone()),
            ..common.clone()
        };
        must_record(journal, chart, hamlet_id, delivered, credited)?;
        let owed = Request {
            kind: "od_deposit_interest_owed".to_owned(),
            business_key: key("od_deposit_interest_owed"),
            account_building_id: Some(bank.clone()),
            counterparty: Some(house.clone()),
            ..common
        };
        must_record(journal, chart, hamlet_id, delivered, owed)?;
    }
    Ok(())
}
