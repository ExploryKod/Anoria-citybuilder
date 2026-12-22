//! The bank and its State's central bank (`BankRefinancing.js`, `BankCompanyCredit.js`): refinancing against collateral, the month's interest and
//! repayments, the centralisation of the books, and the credit to the companies. What is owed is the balance of the accounts in the journal's fold.
//! Amounts are centimes.

use crate::aid::{Company, repayment_of, result_of};
use crate::entry::CASH_ACCOUNTS;
use crate::fold::Span;
use crate::journal::Journal;
use crate::ledger::{Chart, Date, LedgerError, Outcome, Request, cash_of, must_record, record};
use crate::money::{rate_of, round_half_up};
use crate::rates::{BankRules, MONTHS_PER_YEAR, month_interest, refinancing_month, required_reserve, reserves_interest};

const REFINANCING_ACCOUNT: &str = "1649";
const MARGINAL_ACCOUNT: &str = "1648";
const LOANS_ACCOUNT: &str = "274";
const FOUNDING_ACCOUNT: &str = "1021";
const ENDOWMENT_ACCOUNT: &str = "2768";
const TREASURY_ACCOUNT_AT_BANK: &str = "1674";
const DEPOSIT_ACCOUNT: &str = "512";
const SIGHT_DEPOSITS_ACCOUNT: &str = "1651";
const RESERVES_ACCOUNT: &str = "5151";
const RESERVES_HELD_ACCOUNT: &str = "1673";
const ISSUED_MONEY_ACCOUNT: &str = "1678";
const COMPANY_CREDIT_ACCOUNT: &str = "1643";
const CENTRAL_BANK_PREFIX: &str = "central-bank:";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Facility {
    /// The reserve upkeep, at the policy rate.
    Main,
    /// Borrowed at once, to lend: dearer.
    Marginal,
}

/// The bank of a hamlet and the central bank of its State, as they stand.
pub struct Banking<'a> {
    pub hamlet_id: &'a str,
    pub rules: BankRules,
    /// The hamlet's bank, none while none is built.
    pub bank: Option<&'a str>,
    /// Whether this State's central bank works: it alone refinances this State's bank.
    pub refinancing_available: bool,
    pub policy_rate: f64,
    pub reserve_ratio: f64,
    /// The supervisor's verdict: a bank under its minimum capital lends nothing new.
    pub lending_frozen: bool,
    /// The month's name, for the lines' wording.
    pub month_name: &'a str,
}

/// The bank's position, live.
#[derive(Debug, Clone, Copy)]
pub struct Position {
    pub reserves: i64,
    pub sight_deposits: i64,
    pub savings: i64,
    pub reserve_base: i64,
    pub own_cash: i64,
    pub centralised_reserves: i64,
    pub centralised_deposits: i64,
    pub loans: i64,
    pub main: i64,
    pub marginal: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CreditRefusal {
    Capital,
    NoCentralBank,
    Collateral,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cover {
    pub borrowed: i64,
    /// Why the bank cannot do what it was about to do, if it cannot.
    pub refused: Option<CreditRefusal>,
}

impl Banking<'_> {
    pub fn central_bank(&self) -> String {
        format!("{CENTRAL_BANK_PREFIX}{}", self.hamlet_id)
    }

    /// The net debit of a compte of one account, up to the end of `year`.
    fn balance(&self, journal: &Journal, account_key: &str, compte: &str, year: u32) -> i64 {
        journal
            .fold()
            .totals_by_account(self.hamlet_id, Span::Until(year))
            .get(&Some(account_key))
            .and_then(|totals| totals.get(compte))
            .map_or(0, |total| total.debit - total.credit)
    }

    /// What the customers of the State hold at their bank, or in banknotes when there is none.
    fn customers_money(&self, journal: &Journal, bank: Option<&str>, year: u32) -> i64 {
        journal
            .fold()
            .totals_by_account(self.hamlet_id, Span::Until(year))
            .iter()
            .filter(|(account, _)| account.is_some_and(|key| Some(key) != bank && !key.starts_with(CENTRAL_BANK_PREFIX)))
            .filter_map(|(_, totals)| totals.get(DEPOSIT_ACCOUNT))
            .map(|total| total.debit - total.credit)
            .sum()
    }

    pub fn position(&self, journal: &Journal, bank: &str, year: u32) -> Position {
        let net = |compte: &str| self.balance(journal, bank, compte, year);
        let sight_deposits = self.customers_money(journal, Some(bank), year);
        let (own_cash, centralised_reserves, centralised_deposits) = (net(DEPOSIT_ACCOUNT), net(RESERVES_ACCOUNT), -net(SIGHT_DEPOSITS_ACCOUNT));
        let savings = -net("165");
        Position {
            reserves: own_cash + centralised_reserves + sight_deposits - centralised_deposits,
            sight_deposits,
            savings,
            reserve_base: sight_deposits.max(0) + savings.max(0),
            own_cash,
            centralised_reserves,
            centralised_deposits,
            loans: net(LOANS_ACCOUNT),
            main: -net(REFINANCING_ACCOUNT),
            marginal: -net(MARGINAL_ACCOUNT),
        }
    }

    /// Before the bank takes reserves or raises its deposits: what it would lack of the reserve afterwards, the central bank lends it against
    /// collateral, or the operation is refused. `partial` takes what the collateral allows.
    #[allow(clippy::too_many_arguments)]
    pub fn cover_shortfall(
        &self,
        journal: &mut Journal,
        chart: &Chart,
        date: Date,
        bank: &str,
        reserves_out: i64,
        deposits_added: i64,
        facility: Facility,
        partial: bool,
    ) -> Result<Cover, LedgerError> {
        let refused = |reason| Ok(Cover { borrowed: 0, refused: Some(reason) });
        if reserves_out + deposits_added > 0 && self.lending_frozen {
            return refused(CreditRefusal::Capital);
        }
        let position = self.position(journal, bank, date.year);
        let required = required_reserve(position.reserve_base + deposits_added, self.reserve_ratio);
        let shortfall = required + reserves_out - position.reserves;
        if shortfall <= 0 {
            return Ok(Cover { borrowed: 0, refused: None });
        }
        if !self.refinancing_available {
            return refused(CreditRefusal::NoCentralBank);
        }
        let capacity = self.rules.collateral_capacity(position.loans, position.main + position.marginal, reserves_out + deposits_added);
        let lent = if partial { shortfall.min(capacity) } else { shortfall };
        if (!partial && shortfall > capacity) || lent <= 0 {
            return refused(CreditRefusal::Collateral);
        }
        let (kind, label) = match facility {
            Facility::Main => ("refinancing_received", "Refinancement"),
            Facility::Marginal => ("marginal_received", "Prêt marginal"),
        };
        let central = self.central_bank();
        let common = Request {
            amount: lent,
            description: format!("{label} de la banque par la banque centrale ({}.{:02} €)", lent / 100, lent % 100),
            transaction_id: Some(format!("{}#{}", date.turn, journal.lines().len())),
            ..Request::default()
        };
        let received = Request {
            kind: kind.to_owned(),
            account_building_id: Some(bank.to_owned()),
            counterparty: Some(central.clone()),
            ..common.clone()
        };
        must_record(journal, chart, self.hamlet_id, date, received)?;
        let issued = Request {
            kind: "od_refinancing_issued".to_owned(),
            account_building_id: Some(central),
            counterparty: Some(bank.to_owned()),
            ..common
        };
        must_record(journal, chart, self.hamlet_id, date, issued)?;
        Ok(Cover { borrowed: lent, refused: (lent < shortfall).then_some(CreditRefusal::Collateral) })
    }

    /// The bank's books centralised from balances: its cash onto its reserves, its deposits level with its customers' money (unless it is being
    /// liquidated), and the reserves the central bank holds for it level with them.
    pub fn centralise_bank_books(
        &self,
        journal: &mut Journal,
        chart: &Chart,
        date: Date,
        bank: &str,
        sync_deposits: bool,
        key_suffix: &str,
    ) -> Result<(), LedgerError> {
        let central = self.central_bank();
        let position = self.position(journal, bank, date.year);
        let write = |journal: &mut Journal, kind: &str, amount: i64, holder: &str, label: &str| {
            if amount <= 0 {
                return Ok(());
            }
            let request = Request {
                kind: kind.to_owned(),
                amount,
                description: format!("{label} - {} {}", self.month_name, date.year),
                business_key: Some(format!("{kind}:{}:{holder}:{}:{}:{key_suffix}", self.hamlet_id, date.year, date.month_index)),
                account_building_id: Some(holder.to_owned()),
                counterparty: Some(if holder == bank { central.clone() } else { bank.to_owned() }),
                ..Request::default()
            };
            must_record(journal, chart, self.hamlet_id, date, request)
        };
        if position.own_cash > 0 {
            write(journal, "od_bank_cash_to_reserves", position.own_cash, bank, "Trésorerie de la banque portée à ses réserves")?;
        } else {
            write(journal, "od_bank_reserves_to_cash", -position.own_cash, bank, "Paiements de la banque pris sur ses réserves")?;
        }
        let mut reserves = position.own_cash + position.centralised_reserves;
        if sync_deposits {
            let moved = position.sight_deposits - position.centralised_deposits;
            if moved > 0 {
                write(journal, "od_deposits_up", moved, bank, "Dépôts reçus de l’extérieur par ses clients")?;
            } else {
                write(journal, "od_deposits_down", -moved, bank, "Dépôts payés à l’extérieur par ses clients")?;
            }
            reserves = position.reserves;
        }
        let held = journal
            .fold()
            .totals_of(Some(&central), Some(self.hamlet_id), None)
            .get(RESERVES_HELD_ACCOUNT)
            .map_or(0, |total| total.credit - total.debit);
        let moved = reserves - held;
        if moved > 0 {
            write(journal, "od_reserves_held_up", moved, &central, "Réserves de la banque")
        } else {
            write(journal, "od_reserves_held_down", -moved, &central, "Réserves de la banque")
        }
    }

    /// The bank keeps its reserve, then its books are centralised.
    pub fn centralise_bank(&self, journal: &mut Journal, chart: &Chart, date: Date) -> Result<(), LedgerError> {
        let Some(bank) = self.bank else {
            return Ok(());
        };
        self.cover_shortfall(journal, chart, date, bank, 0, 0, Facility::Main, true)?;
        self.centralise_bank_books(journal, chart, date, bank, true, "month")
    }

    /// The Treasury's account the central bank holds, level with the State's money.
    pub fn centralise_treasury(&self, journal: &mut Journal, chart: &Chart, date: Date) -> Result<(), LedgerError> {
        let central = self.central_bank();
        let fold = journal.fold();
        let state_cash: i64 = CASH_ACCOUNTS.iter().map(|compte| fold.balance_of(compte, None, Some(self.hamlet_id), None)).sum();
        let endowed =
            fold.cash_flows_of(None, Some(self.hamlet_id), Span::All).get(FOUNDING_ACCOUNT).map_or(0, |flow| flow.r#in - flow.out);
        let books = fold.totals_of(Some(&central), Some(self.hamlet_id), None);
        let balance = |compte: &str| books.get(compte).map_or(0, |total| total.debit - total.credit);
        let founding = endowed - balance(ENDOWMENT_ACCOUNT);
        let from_public = state_cash + balance(TREASURY_ACCOUNT_AT_BANK) - founding;
        if founding < 0 {
            return Err(LedgerError::EndowmentFell { centimes: founding });
        }
        let write = |journal: &mut Journal, kind: &str, amount: i64, label: &str| {
            if amount == 0 {
                return Ok(());
            }
            let request = Request {
                kind: kind.to_owned(),
                amount,
                description: format!("{label} - {} {}", self.month_name, date.year),
                business_key: Some(format!("{kind}:{}:{}:{}", self.hamlet_id, date.year, date.month_index)),
                account_building_id: Some(central.clone()),
                ..Request::default()
            };
            must_record(journal, chart, self.hamlet_id, date, request)
        };
        write(journal, "od_treasury_founding", founding, "Monnaie créée pour la fondation de l’État")?;
        if from_public > 0 {
            write(journal, "od_treasury_inflow", from_public, "Encaissements du Trésor dans le mois")
        } else {
            write(journal, "od_treasury_outflow", -from_public, "Paiements du Trésor dans le mois")
        }
    }

    /// The money that came from abroad or went there, against the central bank's foreign reserves.
    pub fn centralise_external(&self, journal: &mut Journal, chart: &Chart, date: Date) -> Result<(), LedgerError> {
        let central = self.central_bank();
        let banknotes = if self.bank.is_some() { 0 } else { self.customers_money(journal, None, date.year) };
        let gap = banknotes + self.balance(journal, &central, ISSUED_MONEY_ACCOUNT, date.year);
        if gap == 0 {
            return Ok(());
        }
        let (kind, label) =
            if gap > 0 { ("od_foreign_reserves_in", "Argent venu de l’étranger") } else { ("od_foreign_reserves_out", "Argent payé à l’étranger") };
        let request = Request {
            kind: kind.to_owned(),
            amount: gap.abs(),
            description: format!("{label} - {} {}", self.month_name, date.year),
            business_key: Some(format!("{kind}:{}:{}:{}", self.hamlet_id, date.year, date.month_index)),
            account_building_id: Some(central),
            ..Request::default()
        };
        must_record(journal, chart, self.hamlet_id, date, request)
    }

    /// The monthly premium of the deposit guarantee, on the savings the bank holds.
    fn pay_guarantee_premium(&self, journal: &mut Journal, chart: &Chart, date: Date) -> Result<(), LedgerError> {
        let Some(bank) = self.bank else {
            return Ok(());
        };
        let savings = self.position(journal, bank, date.year).savings;
        let premium = rate_of(savings.max(0), self.rules.guarantee_premium_rate, 1, MONTHS_PER_YEAR);
        if premium <= 0 {
            return Ok(());
        }
        let line = |kind: &str| Request {
            kind: kind.to_owned(),
            amount: premium,
            description: format!("Prime de la garantie des dépôts - {} {}", self.month_name, date.year),
            business_key: Some(format!("{kind}:{}:{bank}:{}:{}", self.hamlet_id, date.year, date.month_index)),
            transaction_id: Some(format!("deposit_guarantee_premium:{bank}:{}:{}", date.year, date.month_index)),
            ..Request::default()
        };
        let paid = Request { account_building_id: Some(bank.to_owned()), ..line("deposit_guarantee_premium") };
        must_record(journal, chart, self.hamlet_id, date, paid)?;
        let received = Request { counterparty: Some(bank.to_owned()), ..line("deposit_guarantee_premium_received") };
        must_record(journal, chart, self.hamlet_id, date, received)
    }

    /// The month's interest and repayments of what the bank owes, and what its spare reserves earn.
    fn settle_refinancing(&self, journal: &mut Journal, chart: &Chart, date: Date) -> Result<(), LedgerError> {
        let Some(bank) = self.bank else {
            return Ok(());
        };
        let central = self.central_bank();
        let rates = self.rules.corridor(self.policy_rate);
        let position = self.position(journal, bank, date.year);
        let pair = |journal: &mut Journal, facility: &str, bank_type: &str, central_type: &str, amount: i64, label: &str| {
            if amount <= 0 {
                return Ok(());
            }
            let common = Request {
                amount,
                description: format!("{label} - {} {}", self.month_name, date.year),
                transaction_id: Some(format!("refinancing:{bank}:{facility}:{bank_type}:{}:{}", date.year, date.month_index)),
                ..Request::default()
            };
            let key = |kind: &str| Some(format!("{kind}:{}:{bank}:{facility}:{}:{}", self.hamlet_id, date.year, date.month_index));
            let of_bank = Request {
                kind: bank_type.to_owned(),
                business_key: key(bank_type),
                account_building_id: Some(bank.to_owned()),
                counterparty: Some(central.clone()),
                ..common.clone()
            };
            must_record(journal, chart, self.hamlet_id, date, of_bank)?;
            let of_central = Request {
                kind: central_type.to_owned(),
                business_key: key(central_type),
                account_building_id: Some(central.clone()),
                counterparty: Some(bank.to_owned()),
                ..common
            };
            must_record(journal, chart, self.hamlet_id, date, of_central)
        };
        if position.main > 0 || position.marginal > 0 {
            let (main, marginal) =
                refinancing_month(position.main, position.marginal, rates, position.reserves, position.reserve_base, self.reserve_ratio);
            pair(journal, "marginal", "refinancing_interest_paid", "od_refinancing_interest_received", marginal.interest_paid, "Intérêts du prêt marginal de la banque")?;
            pair(journal, "marginal", "od_marginal_interest_capitalised", "od_refinancing_interest_accrued", marginal.interest_capitalised, "Intérêts du prêt marginal ajoutés à la dette")?;
            pair(journal, "marginal", "marginal_repaid", "od_refinancing_retired", marginal.repayment, "Prêt marginal remboursé à la banque centrale")?;
            pair(journal, "main", "refinancing_interest_paid", "od_refinancing_interest_received", main.interest_paid, "Intérêts du refinancement de la banque")?;
            pair(journal, "main", "od_refinancing_interest_capitalised", "od_refinancing_interest_accrued", main.interest_capitalised, "Intérêts du refinancement ajoutés à la dette")?;
            pair(journal, "main", "refinancing_repaid", "od_refinancing_retired", main.repayment, "Refinancement remboursé à la banque centrale")?;
        }
        let after = self.position(journal, bank, date.year);
        let earned = reserves_interest(after.reserves, required_reserve(after.reserve_base, self.reserve_ratio), rates.deposit);
        pair(journal, "deposit", "od_reserves_interest_received", "od_reserves_interest_paid", earned, "Intérêts de la facilité de dépôt sur les réserves de la banque")
    }

    /// Each January the central bank pays its State what it earned and has not paid yet.
    fn pay_profit_to_city(&self, journal: &mut Journal, chart: &Chart, date: Date) -> Result<(), LedgerError> {
        if date.month_index != 0 || date.year == 0 {
            return Ok(());
        }
        let central = self.central_bank();
        let profit = {
            let fold = journal.fold();
            let account = Some(central.as_str());
            let result = result_of(fold.totals_by_account(self.hamlet_id, Span::Until(date.year - 1)).get(&account), true);
            let distributed = fold
                .totals_by_account(self.hamlet_id, Span::Until(date.year))
                .get(&account)
                .and_then(|totals| totals.get("457"))
                .map_or(0, |total| total.debit - total.credit);
            result - distributed
        };
        if profit <= 0 {
            return Ok(());
        }
        let line = |kind: &str| Request {
            kind: kind.to_owned(),
            amount: profit,
            description: format!("Résultat de la banque centrale reversé à l’État - année {}", date.year - 1),
            business_key: Some(format!("{kind}:{}:{central}:{}", self.hamlet_id, date.year - 1)),
            transaction_id: Some(format!("central_bank_profit:{central}:{}", date.year - 1)),
            ..Request::default()
        };
        let paid = Request { account_building_id: Some(central.clone()), ..line("od_central_bank_profit_paid") };
        must_record(journal, chart, self.hamlet_id, date, paid)?;
        let received = Request { counterparty: Some(central.clone()), ..line("central_bank_profit_received") };
        must_record(journal, chart, self.hamlet_id, date, received)
    }

    /// The bank's and the central bank's month.
    pub fn settle_month(&self, journal: &mut Journal, chart: &Chart, date: Date) -> Result<(), LedgerError> {
        self.pay_guarantee_premium(journal, chart, date)?;
        self.settle_refinancing(journal, chart, date)?;
        self.pay_profit_to_city(journal, chart, date)?;
        self.centralise_treasury(journal, chart, date)?;
        self.centralise_bank(journal, chart, date)?;
        self.centralise_external(journal, chart, date)
    }

    fn credit_outstanding(&self, journal: &Journal, company: &str, year: u32) -> i64 {
        -self.balance(journal, company, COMPANY_CREDIT_ACCOUNT, year)
    }

    /// A company short of cash for its month borrows the shortfall, up to its ceiling. `monthly_need`: what its month costs at full staffing, in euros, unrounded as the JS keeps it.
    /// Returns what it borrowed.
    pub fn lend(&self, journal: &mut Journal, chart: &Chart, date: Date, company: &str, shortfall: i64, monthly_need: f64) -> Result<i64, LedgerError> {
        let Some(bank) = self.bank.filter(|bank| *bank != company && shortfall > 0) else {
            return Ok(0);
        };
        let appetite = self.rules.company_credit_appetite(self.rules.company_credit_rate(self.policy_rate));
        // In euros, as the JS multiplies it.
        let ceiling = round_half_up(monthly_need * self.rules.company_credit_ceiling_months * appetite * 100.0);
        let amount = shortfall.min(ceiling - self.credit_outstanding(journal, company, date.year));
        if amount <= 0 {
            return Ok(0);
        }
        // The credit creates the company's deposit: it takes no reserves, but the reserve to keep grows.
        if self.cover_shortfall(journal, chart, date, bank, 0, amount, Facility::Marginal, false)?.refused.is_some() {
            return Ok(0);
        }
        let stamp = format!("{}:{}", date.year, date.month_index);
        let line = |kind: &str| Request {
            kind: kind.to_owned(),
            amount,
            description: format!("Crédit de la banque pour payer le mois - {} {}", self.month_name, date.year),
            business_key: Some(format!("{kind}:{}:{company}:{stamp}", self.hamlet_id)),
            transaction_id: Some(format!("bank_credit:{company}:{stamp}")),
            ..Request::default()
        };
        let received = Request {
            account_building_id: Some(company.to_owned()),
            counterparty: Some(bank.to_owned()),
            ..line("bank_credit_received")
        };
        let (kind, description) = (received.kind.clone(), received.description.clone());
        match record(journal, chart, self.hamlet_id, date, received)? {
            Outcome::Written => {}
            Outcome::Duplicate => return Ok(0),
            Outcome::TreasuryInsufficient => return Err(LedgerError::NotRecorded { kind, description }),
        }
        let lent = Request { account_building_id: Some(bank.to_owned()), counterparty: Some(company.to_owned()), ..line("bank_credit_lent") };
        must_record(journal, chart, self.hamlet_id, date, lent)?;
        Ok(amount)
    }

    /// Each company that owes the bank pays its interest, then repays out of the month's profit.
    pub fn settle_company_credit(&self, journal: &mut Journal, chart: &Chart, date: Date, companies: &[Company]) -> Result<(), LedgerError> {
        let Some(bank) = self.bank else {
            return Ok(());
        };
        let yearly_rate = self.rules.company_credit_rate(self.policy_rate);
        // The month's results are read before anything is written.
        let results: Vec<i64> = {
            let totals = journal.fold().totals_by_account(self.hamlet_id, Span::Month(date.year, date.month_index + 1));
            companies.iter().map(|company| result_of(totals.get(&Some(company.id.as_str())), false)).collect()
        };
        for (company, month_result) in companies.iter().zip(results) {
            let id = company.id.as_str();
            let outstanding = self.credit_outstanding(journal, id, date.year);
            if id == bank || outstanding <= 0 {
                continue;
            }
            let cash = cash_of(journal, self.hamlet_id, id);
            let (paid, capitalised) = month_interest(outstanding, yearly_rate, cash);
            let repayment = repayment_of(outstanding + capitalised, month_result - paid - capitalised, cash - paid);
            let pair = |journal: &mut Journal, company_type: &str, bank_type: &str, amount: i64, label: &str| {
                if amount <= 0 {
                    return Ok(());
                }
                let stamp = format!("{}:{}", date.year, date.month_index);
                let common = Request {
                    amount,
                    description: format!("{label} {} - {} {}", company.name, self.month_name, date.year),
                    transaction_id: Some(format!("bank_credit:{id}:{company_type}:{stamp}")),
                    ..Request::default()
                };
                let key = |kind: &str| Some(format!("{kind}:{}:{id}:{stamp}", self.hamlet_id));
                let of_company = Request {
                    kind: company_type.to_owned(),
                    business_key: key(company_type),
                    account_building_id: Some(id.to_owned()),
                    counterparty: Some(bank.to_owned()),
                    ..common.clone()
                };
                must_record(journal, chart, self.hamlet_id, date, of_company)?;
                let of_bank = Request {
                    kind: bank_type.to_owned(),
                    business_key: key(bank_type),
                    account_building_id: Some(bank.to_owned()),
                    counterparty: Some(id.to_owned()),
                    ..common
                };
                must_record(journal, chart, self.hamlet_id, date, of_bank)
            };
            pair(journal, "bank_credit_interest_paid", "bank_credit_interest_received", paid, "Intérêts du crédit de la banque :")?;
            pair(journal, "od_bank_credit_interest_capitalised", "od_bank_credit_interest_accrued", capitalised, "Intérêts du crédit ajoutés à la dette :")?;
            pair(journal, "bank_credit_repaid", "bank_credit_repayment_received", repayment, "Crédit de la banque remboursé :")?;
        }
        Ok(())
    }
}
