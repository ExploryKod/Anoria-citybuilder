//! What a year's lines of one account say (`BuildingFinancePolicy.js`): a household's income and the tax taken from it, a company's current result
//! and the tax booked on it. Read from the journal, never stored. With the bank, this is what the producers' month asks for ([`Books`]).
//! A year a purge closed is not read: only the year being settled is.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::bank::Banking;
use crate::journal::Journal;
use crate::ledger::{Chart, Date, LedgerError};
use crate::producer::Treasurer;

/// The model of the compte de résultat: which section the account starting with each prefix belongs to.
#[derive(Debug, Clone)]
pub struct IncomeStatement {
    prefixes: Vec<(String, String)>,
}

impl IncomeStatement {
    pub fn from_json(catalogs: &Value) -> Result<Self, LedgerError> {
        let missing = || LedgerError::Catalog { what: "pcgJournal.INCOME_STATEMENT".to_owned() };
        let mut prefixes = Vec::new();
        for section in catalogs["pcgJournal"]["INCOME_STATEMENT"].as_array().ok_or_else(missing)? {
            let id = section["id"].as_str().ok_or_else(missing)?;
            for line in section["lines"].as_array().ok_or_else(missing)? {
                for prefix in line["accounts"].as_array().ok_or_else(missing)? {
                    prefixes.push((prefix.as_str().ok_or_else(missing)?.to_owned(), id.to_owned()));
                }
            }
        }
        Ok(Self { prefixes })
    }

    /// The section of the line naming the longest start of the account.
    fn section_of(&self, account: &str) -> Result<&str, LedgerError> {
        self.prefixes
            .iter()
            .filter(|(prefix, _)| account.starts_with(prefix.as_str()))
            .max_by_key(|(prefix, _)| prefix.len())
            .map(|(_, section)| section.as_str())
            .ok_or_else(|| LedgerError::Catalog { what: format!("line of the compte de résultat for the account {account}") })
    }

    /// The current result before tax and the tax on profits of one account over a year.
    pub fn result_of(&self, journal: &Journal, account_key: &str, year: u32) -> Result<(i64, i64), LedgerError> {
        let (mut current, mut tax) = (0, 0);
        for line in journal.lines().iter().filter(|line| line.account_key() == Some(account_key) && line.year() == year) {
            let Some(entry) = line.entry() else {
                continue;
            };
            for leg in entry.legs() {
                if !leg.account.starts_with(['6', '7']) {
                    continue;
                }
                match self.section_of(&leg.account)? {
                    "profitTax" => tax += leg.debit - leg.credit,
                    "operatingIncome" | "operatingCharges" | "financialIncome" | "financialCharges" => current += leg.credit - leg.debit,
                    _ => {}
                }
            }
        }
        Ok((current, tax))
    }
}

/// What a household took in over a year, net of its contribution, and the income tax taken from it less what was given back.
pub fn household_year(journal: &Journal, house: &str, year: u32) -> (i64, i64) {
    let account = format!("{house}/particulier");
    let mut by_type: BTreeMap<&str, i64> = BTreeMap::new();
    let (mut contribution, mut withheld) = (0, 0);
    for line in journal.lines().iter().filter(|line| line.account_key() == Some(account.as_str()) && line.year() == year) {
        *by_type.entry(line.kind.as_str()).or_default() += line.amount;
        // What the payer of a pay kept back, read off the payslip's legs.
        let payslip = matches!(line.kind.as_str(), "household_wage" | "public_wage" | "household_benefit" | "household_sickness_benefit");
        for leg in line.entry().filter(|_| payslip).into_iter().flat_map(|entry| entry.legs()) {
            match leg.account.as_str() {
                "431" => contribution += leg.debit - leg.credit,
                "4421" => withheld += leg.debit - leg.credit,
                _ => {}
            }
        }
    }
    let of = |kind: &str| by_type.get(kind).copied().unwrap_or(0);
    let income: i64 = [
        "household_wage",
        "public_wage",
        "household_benefit",
        "household_sickness_benefit",
        "household_insurance_benefit",
        "household_participation",
        "household_dividend",
        "private_dividend_received",
    ]
    .into_iter()
    .map(of)
    .sum();
    (income - contribution, of("income_tax") + withheld - of("income_tax_refund"))
}

/// The bank and the statements, read from the journal: what the producers' month asks for.
pub struct Books<'a> {
    pub banking: &'a Banking<'a>,
    pub chart: &'a Chart,
    pub date: Date,
    pub statement: &'a IncomeStatement,
    /// What each company's month costs at full staffing.
    pub monthly_needs: &'a BTreeMap<String, f64>,
}

impl Treasurer for Books<'_> {
    fn borrow(&mut self, journal: &mut Journal, company: &str, shortfall: i64) -> Result<i64, LedgerError> {
        let need = self.monthly_needs.get(company).ok_or_else(|| LedgerError::Catalog { what: format!("monthly need of {company}") })?;
        self.banking.lend(journal, self.chart, self.date, company, shortfall, *need)
    }

    fn household_year(&mut self, journal: &Journal, house: &str, year: u32) -> (i64, i64) {
        household_year(journal, house, year)
    }

    fn company_year(&mut self, journal: &Journal, building: &str, account_kind: Option<&str>, year: u32) -> Result<(i64, i64), LedgerError> {
        let account = account_kind.map_or_else(|| building.to_owned(), |kind| format!("{building}/{kind}"));
        self.statement.result_of(journal, &account, year)
    }
}
