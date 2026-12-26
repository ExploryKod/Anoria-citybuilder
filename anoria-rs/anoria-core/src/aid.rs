//! What the companies the city helped owe it back (`SettleCompanyAid.js`, `CompanyAidPolicy.js`, `CompanyAidLedgerPolicy.js`): the interest and
//! the repayment of its loans each month, the dividends each January. Nothing is stored: it is all read from the journal. Shares are millionths.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::fold::{Span, Total};
use crate::journal::{Journal, Line, LoanTerms, newest_first};
use crate::ledger::{Chart, Date, LedgerError, Outcome, Request, cash_of, holder_of, must_record, record};
use crate::money::{rate_of, round_half_up, round_quotient};
use crate::rates::MONTHS_PER_YEAR;
use crate::savings::{Move, Way, move_savings};

pub const SHARE_UNITS: i64 = 1_000_000;

const AID_TYPES: [&str; 10] = [
    "aid_loan_received",
    "aid_loan_repaid",
    "od_aid_loan_abandoned",
    "company_capital_received",
    "shareholder_capital_received",
    "liquidation_surplus_paid",
    "stake_sold",
    "stake_bought",
    "od_stake_left",
    "od_stake_returned",
];

#[derive(Debug, Clone, PartialEq)]
pub struct AidLoan {
    /// The month it was lent, `year × 12 + month index`.
    pub lent_key: i64,
    pub outstanding: i64,
    pub interest_rate: f64,
    pub starts_after_months: u32,
}

#[derive(Debug, Default)]
pub struct Aid {
    pub loans: Vec<AidLoan>,
    pub outstanding: i64,
    pub shareholder_capital: i64,
    pub total_capital: i64,
    pub shareholder_shares: i64,
    pub total_shares: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Holder {
    pub account: String,
    pub holder_id: String,
    pub account_kind: Option<String>,
    pub shares: i64,
    /// What it paid for them.
    pub capital: i64,
}

pub struct Company {
    pub id: String,
    /// Its name in the catalog.
    pub name: String,
}

/// The nominal value of a share, in euros.
pub fn nominal_share_value(catalogs: &Value) -> Result<f64, LedgerError> {
    catalogs["companyAid"]["SHARE_NOMINAL_VALUE"].as_f64().ok_or_else(|| LedgerError::Catalog { what: "companyAid.SHARE_NOMINAL_VALUE".to_owned() })
}

fn shares_of(line: &Line) -> Result<i64, LedgerError> {
    line.shares.ok_or_else(|| LedgerError::NotRecorded { kind: line.kind.clone(), description: format!("no shares: {}", line.description) })
}

/// The aid of one company, from its own lines, in the order they were written.
pub fn company_aid_of<'l>(lines: impl IntoIterator<Item = &'l Line>, company: &str, nominal: f64) -> Result<Aid, LedgerError> {
    let mut aid = Aid::default();
    let mut paid_back = 0;
    for line in lines {
        if line.account_key() != Some(company) {
            continue;
        }
        let amount = line.amount;
        match line.kind.as_str() {
            "aid_loan_received" => {
                let (Some(terms), Some(month)) = (line.loan, line.month) else {
                    return Err(LedgerError::NotRecorded { kind: line.kind.clone(), description: format!("a loan of {company} carries no terms") });
                };
                aid.loans.push(AidLoan {
                    lent_key: i64::from(line.year()) * MONTHS_PER_YEAR + i64::from(month) - 1,
                    outstanding: amount,
                    interest_rate: terms.interest_rate,
                    starts_after_months: terms.interest_starts_after_months,
                });
            }
            "aid_loan_repaid" | "od_aid_loan_abandoned" => paid_back += amount,
            "company_capital_received" | "shareholder_capital_received" => {
                let shares = line.shares.unwrap_or_else(|| round_half_up(amount as f64 / 100.0 / nominal * SHARE_UNITS as f64));
                aid.total_capital += amount;
                aid.total_shares += shares;
                if line.kind == "shareholder_capital_received" {
                    aid.shareholder_shares += shares;
                    aid.shareholder_capital += amount;
                }
            }
            "liquidation_surplus_paid" => aid.total_capital -= amount,
            _ => {}
        }
    }
    // What is paid back takes off the oldest loan first, whatever order the lines come in.
    aid.loans.sort_by_key(|loan| loan.lent_key);
    for loan in &mut aid.loans {
        let taken = loan.outstanding.min(paid_back);
        loan.outstanding -= taken;
        paid_back -= taken;
    }
    aid.outstanding = aid.loans.iter().map(|loan| loan.outstanding).sum();
    Ok(aid)
}

/// The shares of a company that entitle to its dividends: the city's, and the private holders' in the order they bought.
pub fn shares_held_in(lines: &[Line], company: &str, nominal: f64) -> Result<(i64, Vec<Holder>), LedgerError> {
    let mut city = company_aid_of(lines, company, nominal)?.shareholder_shares;
    let mut holders: Vec<Holder> = Vec::new();
    for line in newest_first(lines).into_iter().filter(|line| line.counterparty.as_deref() == Some(company)) {
        match line.kind.as_str() {
            "stake_sold" => city -= shares_of(line)?,
            "od_stake_returned" => city += shares_of(line)?,
            "stake_bought" | "od_stake_left" => {
                let sign = if line.kind == "stake_bought" { 1 } else { -1 };
                let (shares, capital) = (sign * shares_of(line)?, sign * line.amount);
                let (Some(account), Some((holder_id, account_kind))) = (line.account_key(), holder_of(line)) else {
                    return Err(LedgerError::NotRecorded { kind: line.kind.clone(), description: format!("no buyer: {}", line.description) });
                };
                match holders.iter_mut().find(|holder| holder.account == account) {
                    Some(holder) => {
                        holder.shares += shares;
                        holder.capital += capital;
                    }
                    None => holders.push(Holder {
                        account: account.to_owned(),
                        holder_id: holder_id.to_owned(),
                        account_kind: account_kind.map(str::to_owned),
                        shares,
                        capital,
                    }),
                }
            }
            _ => {}
        }
    }
    holders.retain(|holder| holder.shares > 0);
    Ok((city, holders))
}

/// What a company pays back of a loan this month: its profit, no more than it owes and holds.
pub fn repayment_of(outstanding: i64, month_result: i64, cash: i64) -> i64 {
    outstanding.min(month_result).min(cash).max(0)
}

/// The dividend of one holder for a year.
pub fn dividend_of(shares: i64, total_shares: i64, payout_rate: f64, year_result: i64, accumulated_result: i64, cash: i64) -> i64 {
    let distributable = year_result.min(accumulated_result);
    if distributable <= 0 || shares <= 0 || total_shares <= 0 || cash <= 0 {
        return 0;
    }
    let held = shares.min(total_shares);
    let rate = i128::from(round_half_up(payout_rate * 10_000.0));
    round_quotient(i128::from(distributable) * i128::from(held) * rate, i128::from(total_shares) * 10_000).min(cash)
}

/// Products (7) less charges (6), and the result a purge carried (12) where `carried` asks for it.
pub(crate) fn result_of(totals: Option<&BTreeMap<&str, Total>>, carried: bool) -> i64 {
    totals.into_iter().flatten().fold(0, |result, (account, total)| match account.as_bytes().first() {
        Some(b'7') => result + total.credit - total.debit,
        Some(b'6') => result - (total.debit - total.credit),
        _ if carried && *account == "12" => result + total.credit - total.debit,
        _ => result,
    })
}

/// What a company is worth by its books: its capital, its results, less what it paid out to its shareholders.
pub fn book_equity(totals: &BTreeMap<&str, Total>) -> i64 {
    result_of(Some(totals), true)
        + totals.get("101").map_or(0, |total| total.credit - total.debit)
        - totals.get("457").map_or(0, |total| total.debit - total.credit)
}

/// The shares a contribution buys at the price of a share now: the equity over the shares, never under the minimum.
pub fn shares_bought(prices: &SharePrices, amount: i64, equity: i64, total_shares: i64) -> i64 {
    let units = i128::from(SHARE_UNITS);
    let price = if total_shares > 0 {
        prices.minimum.max(equity as f64 / 100.0 / (total_shares as f64 / SHARE_UNITS as f64))
    } else {
        prices.nominal
    };
    if total_shares > 0 && price > prices.minimum {
        round_quotient(i128::from(amount) * i128::from(total_shares), i128::from(equity))
    } else {
        round_quotient(i128::from(amount) * units, i128::from(round_half_up(price * 100.0)))
    }
}

/// What shares are worth now, by the same price.
pub fn value_of_shares(prices: &SharePrices, shares: i64, equity: i64, total_shares: i64) -> i64 {
    if total_shares > 0 && equity as f64 / 100.0 / (total_shares as f64 / SHARE_UNITS as f64) > prices.minimum {
        return round_quotient(i128::from(equity) * i128::from(shares), i128::from(total_shares));
    }
    let price = if total_shares > 0 { prices.minimum } else { prices.nominal };
    round_quotient(i128::from(round_half_up(price * 100.0)) * i128::from(shares), i128::from(SHARE_UNITS))
}

/// What shares cost the city, at their average price.
pub fn cost_of_shares(aid: &Aid, shares: i64) -> i64 {
    round_quotient(i128::from(aid.shareholder_capital) * i128::from(shares), i128::from(aid.shareholder_shares))
}

/// The shares of a company a building holds.
pub struct Stake {
    pub company: String,
    pub account_kind: Option<String>,
    pub shares: i64,
    /// What it paid for them.
    pub capital: i64,
    /// What they had cost the city.
    pub city_cost: i64,
}

/// The shares a building holds, in the order of the companies' ids: what leaves its books when it is demolished.
pub fn stakes_of(lines: &[Line], holder_id: &str, nominal: f64) -> Result<Vec<Stake>, LedgerError> {
    let companies: std::collections::BTreeSet<&str> = lines
        .iter()
        .filter(|line| line.kind == "stake_bought" && holder_of(line).is_some_and(|(id, _)| id == holder_id))
        .filter_map(|line| line.counterparty.as_deref())
        .collect();
    let mut stakes = Vec::new();
    for company in companies {
        let aid = company_aid_of(lines, company, nominal)?;
        for holder in shares_held_in(lines, company, nominal)?.1.into_iter().filter(|holder| holder.holder_id == holder_id) {
            stakes.push(Stake {
                company: company.to_owned(),
                account_kind: holder.account_kind,
                shares: holder.shares,
                capital: holder.capital,
                city_cost: cost_of_shares(&aid, holder.shares),
            });
        }
    }
    Ok(stakes)
}

/// The nominal and minimum prices of a share, in euros.
#[derive(Debug, Clone, Copy)]
pub struct SharePrices {
    pub nominal: f64,
    pub minimum: f64,
}

impl SharePrices {
    pub fn from_json(catalogs: &Value) -> Result<Self, LedgerError> {
        let figure = |name: &str| catalogs["companyAid"][name].as_f64().ok_or_else(|| LedgerError::Catalog { what: format!("companyAid.{name}") });
        Ok(Self { nominal: figure("SHARE_NOMINAL_VALUE")?, minimum: figure("MINIMUM_SHARE_PRICE")? })
    }
}

/// The forms the city puts money into a company in.
#[derive(Debug, Clone, Copy)]
pub enum Form {
    /// A stake, and dividends.
    Shareholder,
    /// On the terms of the policy in force.
    Loan { interest_rate: f64, starts_after_months: u32 },
    /// Capital with no return.
    Participation,
}

/// The player puts money into a company that lives: the city's line first, then the company's. A Treasury that cannot pay is an error.
#[allow(clippy::too_many_arguments)]
pub fn inject_company_aid(
    journal: &mut Journal,
    chart: &Chart,
    prices: &SharePrices,
    hamlet_id: &str,
    date: Date,
    month_name: &str,
    company: &Company,
    amount: i64,
    form: Form,
) -> Result<(), LedgerError> {
    let id = company.id.as_str();
    let loan = match form {
        Form::Loan { interest_rate, starts_after_months } => {
            Some(LoanTerms { interest_rate, interest_starts_after_months: starts_after_months })
        }
        _ => None,
    };
    let shares = match form {
        Form::Shareholder => {
            let aid = company_aid_of(journal.lines(), id, prices.nominal)?;
            let equity = book_equity(&journal.fold().totals_of(Some(id), Some(hamlet_id), None));
            Some(shares_bought(prices, amount, equity, aid.total_shares))
        }
        Form::Participation => Some(0),
        Form::Loan { .. } => None,
    };
    let (paid, received, paid_label, received_label) = match form {
        Form::Shareholder => (
            "shareholder_capital_paid",
            "shareholder_capital_received",
            "Fonds propres versés en tant qu’actionnaire à",
            "Fonds propres reçus de la ville actionnaire par",
        ),
        Form::Loan { .. } => ("aid_loan_paid", "aid_loan_received", "Fonds de roulement prêté à", "Fonds de roulement prêté par la ville à"),
        Form::Participation => ("company_capital_paid", "company_capital_received", "Fonds propres versés à", "Fonds propres reçus de la ville par"),
    };
    for (kind, label, of_company) in [(paid, paid_label, false), (received, received_label, true)] {
        let request = Request {
            kind: kind.to_owned(),
            amount,
            description: format!("{label} {} - {month_name} {}", company.name, date.year),
            business_key: Some(format!("{kind}:{hamlet_id}:{id}:contribution:{}", date.turn)),
            building_instance_id: Some(id.to_owned()),
            account_building_id: of_company.then(|| id.to_owned()),
            counterparty: (!of_company).then(|| id.to_owned()),
            loan,
            shares,
            ..Request::default()
        };
        must_write(journal, chart, hamlet_id, date, request)?;
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SaleRefusal {
    NotEnoughShares,
    NoBuyer,
    BuyerInsufficientFunds,
}

/// Who buys shares from the city: the property company with its business account, or a household with its savings at a bank.
#[derive(Debug, Clone, Copy)]
pub enum Buyer<'a> {
    Owner { id: &'a str, account: &'a str },
    Household { id: &'a str, bank: &'a str },
}

/// The city sells shares it holds at what they are worth now, and books the difference with what they cost it.
#[allow(clippy::too_many_arguments)]
pub fn sell_city_stake(
    journal: &mut Journal,
    chart: &Chart,
    prices: &SharePrices,
    hamlet_id: &str,
    date: Date,
    company: &str,
    shares: i64,
    buyer: Option<Buyer>,
) -> Result<Option<SaleRefusal>, LedgerError> {
    let aid = company_aid_of(journal.lines(), company, prices.nominal)?;
    if shares > shares_held_in(journal.lines(), company, prices.nominal)?.0 {
        return Ok(Some(SaleRefusal::NotEnoughShares));
    }
    let Some(buyer) = buyer else {
        return Ok(Some(SaleRefusal::NoBuyer));
    };
    let equity = book_equity(&journal.fold().totals_of(Some(company), Some(hamlet_id), None));
    let amount = value_of_shares(prices, shares, equity, aid.total_shares);
    let gain = amount - cost_of_shares(&aid, shares);
    let shown = round_half_up(shares as f64 / SHARE_UNITS as f64 * 100.0) as f64 / 100.0;
    let (buyer, account) = match buyer {
        Buyer::Owner { id, account } => {
            if cash_of(journal, hamlet_id, &format!("{id}/{account}")) < amount {
                return Ok(Some(SaleRefusal::BuyerInsufficientFunds));
            }
            (id, account)
        }
        // Savings are drawn in whole euros: what is over stays in the household's cash.
        Buyer::Household { id, bank } => {
            let drawn = Move {
                house: id,
                bank,
                amount: (amount + 99).div_euclid(100) * 100,
                description: format!("Retrait sur l'épargne pour acheter des parts ({shown} parts)"),
                business_key: None,
            };
            if move_savings(journal, chart, hamlet_id, date, Way::Withdrawal, drawn)?.is_some() {
                return Ok(Some(SaleRefusal::BuyerInsufficientFunds));
            }
            (id, "particulier")
        }
    };
    for (kind, of_buyer) in [("stake_sold", false), ("stake_bought", true)] {
        let request = Request {
            kind: kind.to_owned(),
            amount,
            shares: Some(shares),
            description: format!("Parts cédées par la ville ({shown} parts)"),
            business_key: Some(format!("{kind}:{hamlet_id}:{company}:{}", date.turn)),
            building_instance_id: Some(company.to_owned()),
            account_building_id: of_buyer.then(|| buyer.to_owned()),
            account_kind: of_buyer.then(|| account.to_owned()),
            counterparty: Some(company.to_owned()),
            transaction_id: Some(format!("stake:{company}:{}", date.turn)),
            ..Request::default()
        };
        must_write(journal, chart, hamlet_id, date, request)?;
    }
    if gain != 0 {
        let (kind, word) = if gain > 0 { ("od_stake_gain", "Gain") } else { ("od_stake_loss", "Perte") };
        let request = Request {
            kind: kind.to_owned(),
            amount: gain.abs(),
            description: format!("[OD] {word} sur les parts cédées ({shown} parts)"),
            business_key: Some(format!("{kind}:{hamlet_id}:{company}:{}", date.turn)),
            building_instance_id: Some(company.to_owned()),
            counterparty: Some(company.to_owned()),
            ..Request::default()
        };
        must_write(journal, chart, hamlet_id, date, request)?;
    }
    Ok(None)
}

/// A line the player's action must write: a second one, or one the State cannot pay, is refused.
fn must_write(journal: &mut Journal, chart: &Chart, hamlet_id: &str, date: Date, request: Request) -> Result<(), LedgerError> {
    let (kind, description) = (request.kind.clone(), request.description.clone());
    match record(journal, chart, hamlet_id, date, request)? {
        Outcome::Written => Ok(()),
        _ => Err(LedgerError::NotRecorded { kind, description }),
    }
}

/// The month's aid lines of every company, dated `date`. `month_name` words them.
#[allow(clippy::too_many_arguments)]
pub fn settle_company_aid(
    journal: &mut Journal,
    chart: &Chart,
    hamlet_id: &str,
    date: Date,
    month_name: &str,
    companies: &[Company],
    payout_rate: f64,
    nominal: f64,
) -> Result<(), LedgerError> {
    let entries: Vec<Line> = journal.lines().iter().filter(|line| AID_TYPES.contains(&line.kind.as_str())).cloned().collect();
    let month_key = i64::from(date.year) * MONTHS_PER_YEAR + i64::from(date.month_index);
    let january = date.month_index == 0 && date.year > 0;

    // The results are read before anything is written: (month's, year's own, all the years closed).
    let results: Vec<(i64, i64, i64)> = {
        let fold = journal.fold();
        let month = fold.totals_by_account(hamlet_id, Span::Month(date.year, date.month_index + 1));
        let year = january.then(|| fold.totals_by_account(hamlet_id, Span::Year(date.year - 1)));
        let all = january.then(|| fold.totals_by_account(hamlet_id, Span::Until(date.year - 1)));
        companies
            .iter()
            .map(|company| {
                let account = Some(company.id.as_str());
                let of_year = year.as_ref().and_then(|totals| totals.get(&account));
                let carried = of_year.and_then(|totals| totals.get("12")).map_or(0, |total| total.credit - total.debit);
                (
                    result_of(month.get(&account), true),
                    result_of(of_year, true) - carried,
                    result_of(all.as_ref().and_then(|totals| totals.get(&account)), true),
                )
            })
            .collect()
    };

    for (company, (month_result, year_result, accumulated)) in companies.iter().zip(results) {
        let id = &company.id;
        let aid = company_aid_of(&entries, id, nominal)?;
        let line = |kind: &str, amount: i64, label: &str, key: &str, of_company: bool| Request {
            kind: kind.to_owned(),
            amount,
            description: format!("{label} {} - {month_name} {}", company.name, date.year),
            business_key: Some(if key == "state_dividend" {
                format!("{key}:{hamlet_id}:{id}:{}", date.year)
            } else {
                format!("{key}:{hamlet_id}:{id}:{}:{}", date.year, date.month_index)
            }),
            building_instance_id: Some(id.clone()),
            account_building_id: of_company.then(|| id.clone()),
            counterparty: (!of_company).then(|| id.clone()),
            ..Request::default()
        };
        let mut cash = cash_of(journal, hamlet_id, id);

        if aid.outstanding > 0 {
            let due: i64 = aid
                .loans
                .iter()
                .filter(|loan| month_key - loan.lent_key >= i64::from(loan.starts_after_months))
                .map(|loan| rate_of(loan.outstanding, loan.interest_rate, 1, MONTHS_PER_YEAR))
                .sum();
            let interest = cash.max(0).min(due);
            if interest > 0 {
                let paid = line("aid_interest_paid", interest, "Intérêts du prêt de la ville versés par", "aid_interest", true);
                must_record(journal, chart, hamlet_id, date, paid)?;
                let received = line("aid_interest_received", interest, "Intérêts du prêt de la ville reçus de", "aid_interest", false);
                must_record(journal, chart, hamlet_id, date, received)?;
                cash -= interest;
            }
            let repayment = repayment_of(aid.outstanding, month_result, cash);
            if repayment > 0 {
                let paid = line("aid_loan_repaid", repayment, "Prêt de la ville remboursé par", "aid_repayment", true);
                must_record(journal, chart, hamlet_id, date, paid)?;
                let received = line("aid_loan_repayment_received", repayment, "Prêt remboursé par", "aid_repayment", false);
                must_record(journal, chart, hamlet_id, date, received)?;
                cash -= repayment;
            }
        }

        if january && aid.shareholder_capital > 0 {
            let (city, holders) = shares_held_in(&entries, id, nominal)?;
            let dividend = dividend_of(city, aid.total_shares, payout_rate, year_result, accumulated, cash);
            if dividend > 0 {
                let paid = line("state_dividend_paid", dividend, "Dividendes versés à la ville par", "state_dividend", true);
                must_record(journal, chart, hamlet_id, date, paid)?;
                let received = line("state_dividend_received", dividend, "Dividendes reçus de", "state_dividend", false);
                must_record(journal, chart, hamlet_id, date, received)?;
                cash -= dividend;
            }
            for holder in holders {
                let paid = dividend_of(holder.shares, aid.total_shares, payout_rate, year_result, accumulated, cash);
                if paid <= 0 {
                    continue;
                }
                let key = |kind: &str| Some(format!("{kind}:{hamlet_id}:{id}:{}:{}", holder.account, date.year));
                let common = Request {
                    amount: paid,
                    building_instance_id: Some(id.clone()),
                    transaction_id: Some(format!("private_dividend:{id}:{}:{}", holder.account, date.year)),
                    ..Request::default()
                };
                let out = Request {
                    kind: "private_dividend_paid".to_owned(),
                    description: format!("Dividendes versés à un actionnaire par {} - {month_name} {}", company.name, date.year),
                    business_key: key("private_dividend_paid"),
                    account_building_id: Some(id.clone()),
                    counterparty: Some(holder.holder_id.clone()),
                    ..common.clone()
                };
                must_record(journal, chart, hamlet_id, date, out)?;
                let into = Request {
                    kind: "private_dividend_received".to_owned(),
                    description: format!("Dividendes reçus de {} - {month_name} {}", company.name, date.year),
                    business_key: key("private_dividend_received"),
                    account_building_id: Some(holder.holder_id.clone()),
                    account_kind: holder.account_kind.clone(),
                    counterparty: Some(id.clone()),
                    ..common
                };
                must_record(journal, chart, hamlet_id, date, into)?;
                cash -= paid;
            }
        }
    }
    Ok(())
}
