//! The accounts of a building the player demolishes, closed as a liquidation would (`LiquidateDemolishedBuilding.js`, `LiquidationPlanPolicy.js`):
//! once, all its lines or none. The buildings, the stock's worth and the city's loans from a liquidated bank are given. Amounts are centimes.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::aid::{company_aid_of, stakes_of};
use crate::bank::Banking;
use crate::debts::{Claim, Debt, Payables, plan_company_payments, pay_by_rank};
use crate::journal::{Journal, Line, newest_first};
use crate::ledger::{Chart, Date, LedgerError, Outcome, Request, cash_of, holder_of, record};
use crate::money::rate_of;
use crate::month_closing::{ClosingCatalog, Nature, posted_stock};
use crate::producer::label;

const PERSONAL_ACCOUNT: &str = "particulier";

#[derive(Debug, Clone, Copy)]
pub struct LiquidationRules {
    /// The share of a stock's worth its sale fetches.
    pub recovery_rate: f64,
    /// What the city guarantees each saver of a bank at most.
    pub guarantee_cap: i64,
}

impl LiquidationRules {
    pub fn from_json(catalogs: &Value) -> Result<Self, LedgerError> {
        let figure = |module: &str, name: &str| {
            catalogs[module][name].as_f64().ok_or_else(|| LedgerError::Catalog { what: format!("{module}.{name}") })
        };
        Ok(Self {
            recovery_rate: figure("payables", "LIQUIDATION_RECOVERY_RATE")?,
            guarantee_cap: crate::money::to_centimes(figure("bank", "DEPOSIT_GUARANTEE_CAP")?),
        })
    }
}

/// What one account holds and owes.
#[derive(Debug, Default)]
pub struct Holding {
    pub cash: i64,
    /// Each stock as the books carry it and as it is worth now.
    pub stocks: Vec<(Nature, i64, i64)>,
    pub debts: Vec<Claim>,
    /// The capital the city put in and did not take back.
    pub capital: i64,
    pub aid_loan: i64,
    pub bank_credit: i64,
    /// What a bank collects back before it closes.
    pub collected: i64,
    /// What a bank owes each house.
    pub deposits: Vec<(String, i64)>,
    pub refinancing: i64,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Plan {
    pub stock_out: Vec<(Nature, i64)>,
    pub stock_proceeds: i64,
    pub paid: BTreeMap<String, i64>,
    pub unpaid: BTreeMap<String, i64>,
    pub bank_credit_repaid: i64,
    pub bank_credit_lost: i64,
    pub deposits_paid: BTreeMap<String, i64>,
    pub deposits_guaranteed: BTreeMap<String, i64>,
    pub deposits_lost: BTreeMap<String, i64>,
    pub refinancing_repaid: i64,
    pub refinancing_lost: i64,
    pub loan_repaid: i64,
    pub loan_lost: i64,
    pub surplus_to_city: i64,
    pub holding_loss: i64,
}

/// What the liquidation of one account does: the preview and the lines are this same plan.
pub fn plan_liquidation(holding: &Holding, rules: LiquidationRules) -> Plan {
    let stock_out = holding.stocks.iter().filter(|(_, posted, _)| *posted != 0).map(|(nature, posted, _)| (*nature, *posted)).collect();
    let stock_proceeds: i64 = holding.stocks.iter().map(|(_, _, live)| rate_of((*live).max(0), rules.recovery_rate, 1, 1)).sum();
    let settled = plan_company_payments(holding.cash + stock_proceeds + holding.collected, &holding.debts, &[]);
    let paid: BTreeMap<String, i64> =
        holding.debts.iter().map(|debt| (debt.id.clone(), settled.debt_paid.get(&debt.id).copied().unwrap_or(0))).collect();
    let unpaid = holding.debts.iter().map(|debt| (debt.id.clone(), debt.amount - paid[&debt.id])).collect();

    let mut left = settled.left;
    let take = |left: &mut i64, owed: i64| {
        let repaid = (*left).min(owed).max(0);
        *left -= repaid;
        repaid
    };
    let bank_credit_repaid = take(&mut left, holding.bank_credit);
    // The depositors share what is left in proportion to their savings, all of one rank.
    let claims: Vec<Claim> = holding.deposits.iter().map(|(house, amount)| Claim { id: house.clone(), rank: 0, amount: *amount }).collect();
    let (shared, after_deposits) = pay_by_rank(left, &claims);
    // An account below nothing pays nobody and stays below nothing.
    if left > 0 {
        left = after_deposits;
    }
    let mut plan = Plan { stock_out, stock_proceeds, paid, unpaid, bank_credit_repaid, ..Plan::default() };
    for (house, amount) in &holding.deposits {
        let repaid = shared.get(house).copied().unwrap_or(0);
        let guaranteed = ((*amount).min(rules.guarantee_cap) - repaid).max(0);
        plan.deposits_paid.insert(house.clone(), repaid);
        plan.deposits_guaranteed.insert(house.clone(), guaranteed);
        plan.deposits_lost.insert(house.clone(), amount - repaid - guaranteed);
    }
    plan.bank_credit_lost = holding.bank_credit - bank_credit_repaid;
    plan.refinancing_repaid = take(&mut left, holding.refinancing);
    plan.refinancing_lost = holding.refinancing - plan.refinancing_repaid;
    plan.loan_repaid = take(&mut left, holding.aid_loan);
    plan.loan_lost = holding.aid_loan - plan.loan_repaid;
    plan.surplus_to_city = left.min(holding.capital.max(0)).max(0);
    plan.holding_loss = holding.capital.max(0) - plan.surplus_to_city;
    plan
}

/// An account the building holds that a liquidation closes.
pub struct Account {
    /// `None` for a company's.
    pub kind: Option<String>,
    /// The nature of the stock it carries and what that stock is worth now at cost.
    pub stock: Option<(Nature, i64)>,
}

pub struct Demolition<'a> {
    pub building: &'a str,
    pub accounts: &'a [Account],
    /// The catalog name of each building of the hamlet.
    pub names: &'a BTreeMap<String, String>,
    /// The property company and its business account.
    pub owner: Option<(&'a str, &'a str)>,
    /// What the city still owes of each loan the building lent it: `(loan, amount)`.
    pub city_loans: &'a [(String, i64, i64)],
}

/// A debt released.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Abandoned {
    pub debtor_id: String,
    pub kind: String,
    pub amount: i64,
}

struct AccountPlan {
    kind: Option<String>,
    key: String,
    debts: Vec<(String, Debt)>,
    holding: Holding,
    company_credits: Vec<(String, i64, i64)>,
    marginal_owed: i64,
    is_bank: bool,
    plan: Plan,
}

fn claim_id(debt: &Debt) -> String {
    format!("{}|{}", debt.kind, debt.creditor_id.as_deref().unwrap_or(""))
}

/// The savings each house holds at a bank, the last one to have saved first.
fn depositors(lines: &[Line], bank: &str) -> Vec<(String, i64)> {
    let mut houses: Vec<String> = Vec::new();
    for line in newest_first(lines) {
        if line.counterparty.as_deref() == Some(bank)
            && matches!(line.kind.as_str(), "deposit" | "od_deposit_interest_credited")
            && let Some((house, _)) = holder_of(line)
            && !houses.iter().any(|held| held == house)
        {
            houses.push(house.to_owned());
        }
    }
    let balances = crate::savings::deposit_balances(lines, bank);
    houses.into_iter().filter_map(|house| balances.get(&house).filter(|amount| **amount > 0).map(|amount| (house.clone(), *amount))).collect()
}

/// The lines of one liquidation, written one after the other.
struct Writer<'a> {
    journal: &'a mut Journal,
    chart: &'a Chart,
    banking: &'a Banking<'a>,
    date: Date,
    demolition: &'a Demolition<'a>,
    /// ` - {month} {year}`.
    stamp: String,
}

impl Writer<'_> {
    fn name(&self, id: &str) -> Result<String, LedgerError> {
        self.demolition.names.get(id).cloned().ok_or_else(|| LedgerError::Unnamed { building: id.to_owned() })
    }

    /// A line written once: a duplicate, or a payment the Treasury cannot make, is an error.
    fn put(&mut self, mut request: Request) -> Result<(), LedgerError> {
        request.transaction_id = request.transaction_id.map(|flow| format!("{}:{}:{flow}", self.date.year, self.date.month_index));
        let (kind, description) = (request.kind.clone(), request.description.clone());
        match record(self.journal, self.chart, self.banking.hamlet_id, self.date, request)? {
            Outcome::Written => Ok(()),
            _ => Err(LedgerError::NotRecorded { kind, description }),
        }
    }

    fn line(&self, kind: &str, amount: i64, holder: Option<&str>, counterparty: Option<&str>, flow: Option<String>, suffix: &str) -> Request {
        let building = self.demolition.building;
        Request {
            kind: kind.to_owned(),
            amount,
            account_building_id: holder.map(str::to_owned),
            counterparty: counterparty.map(str::to_owned),
            transaction_id: flow,
            business_key: Some(format!("liquidation:{}:{building}:{suffix}", self.banking.hamlet_id)),
            building_instance_id: Some(building.to_owned()),
            ..Request::default()
        }
    }

    /// A line of money, worded `{words} - {month}`.
    #[allow(clippy::too_many_arguments)]
    fn write(
        &mut self,
        kind: &str,
        amount: i64,
        holder: Option<&str>,
        counterparty: Option<&str>,
        account_kind: Option<&str>,
        flow: Option<String>,
        suffix: &str,
        words: &str,
    ) -> Result<(), LedgerError> {
        let request = Request {
            account_kind: account_kind.map(str::to_owned),
            description: format!("{words}{}", self.stamp),
            ..self.line(kind, amount, holder, counterparty, flow, suffix)
        };
        self.put(request)
    }

    /// An opération diverse: no money moves; its counterparty ties an abandonment to the debt it closes.
    #[allow(clippy::too_many_arguments)]
    fn od(
        &mut self,
        kind: &str,
        amount: i64,
        holder: Option<&str>,
        account_kind: Option<&str>,
        counterparty: Option<&str>,
        suffix: &str,
        words: &str,
    ) -> Result<(), LedgerError> {
        self.write(kind, amount, holder, counterparty, account_kind, None, suffix, &format!("[OD] {words}"))
    }

    fn bank_credit(&mut self, company: &str, bank: &str, repaid: i64, lost: i64, suffix: &str) -> Result<(), LedgerError> {
        if repaid > 0 {
            let flow = Some(format!("liquidation:bank-credit:{company}"));
            let name = self.name(company)?;
            let words = format!("Crédit de la banque remboursé par {name} à la liquidation");
            self.write("bank_credit_repaid", repaid, Some(company), Some(bank), None, flow.clone(), &format!("{suffix}:repaid"), &words)?;
            let words = format!("Crédit remboursé par {name} à la liquidation");
            self.write("bank_credit_repayment_received", repaid, Some(bank), Some(company), None, flow, &format!("{suffix}:received"), &words)?;
        }
        if lost > 0 {
            let words = "Crédit de la banque non remboursé à la liquidation : dette abandonnée";
            self.od("od_bank_credit_abandoned", lost, Some(company), None, Some(bank), &format!("{suffix}:abandoned"), words)?;
            let words = format!("Crédit à {} non remboursé : créance perdue", self.name(company)?);
            self.od("od_bank_credit_loss", lost, Some(bank), None, Some(company), &format!("{suffix}:loss"), &words)?;
        }
        Ok(())
    }

    /// What one account's liquidation writes, in the order of its plan.
    fn account(&mut self, payables: &Payables, account: &AccountPlan) -> Result<(), LedgerError> {
        let demolition = self.demolition;
        let (building, banking, date) = (demolition.building, self.banking, self.date);
        let AccountPlan { kind, key, debts, holding, company_credits, marginal_owed, is_bank, plan } = account;
        let account_kind = kind.as_deref();
        let central = banking.central_bank();
        let central = central.as_str();

        // The bank first collects back what it lent.
        if *is_bank {
            for (loan_id, amount, arrears_interest) in demolition.city_loans {
                let flow = Some(format!("liquidation:city-loan:{building}:{loan_id}"));
                if *arrears_interest > 0 {
                    let paid = Request {
                        loan_id: Some(loan_id.clone()),
                        description: format!("Intérêts en retard payés à la banque liquidée{}", self.stamp),
                        ..self.line("loan_arrears_interest_paid", *arrears_interest, None, Some(building), flow.clone(), &format!("{key}:city-loan-arrears:{loan_id}"))
                    };
                    self.put(paid)?;
                    let received = Request {
                        loan_id: Some(loan_id.clone()),
                        description: format!("Intérêts en retard encaissés à la liquidation{}", self.stamp),
                        ..self.line("loan_interest_received", *arrears_interest, Some(building), None, flow.clone(), &format!("{key}:city-loan-arrears-received:{loan_id}"))
                    };
                    self.put(received)?;
                }
                let paid = Request {
                    loan_id: Some(loan_id.clone()),
                    description: format!("Prêt remboursé à la banque liquidée{}", self.stamp),
                    ..self.line("loan_repayment", *amount, None, Some(building), flow.clone(), &format!("{key}:city-loan:{loan_id}"))
                };
                self.put(paid)?;
                let received = Request {
                    loan_id: Some(loan_id.clone()),
                    description: format!("Prêt de la ville remboursé à la liquidation{}", self.stamp),
                    ..self.line("loan_repayment_received", *amount, Some(building), None, flow, &format!("{key}:city-loan-received:{loan_id}"))
                };
                self.put(received)?;
            }
        }
        for (company, owed, repaid) in company_credits {
            self.bank_credit(company, building, *repaid, owed - repaid, &format!("{key}:company-credit:{company}"))?;
        }
        // Then its books are centralised, and its customers' sight deposits are paid out of its reserves, in banknotes.
        if *is_bank {
            banking.centralise_bank_books(self.journal, self.chart, date, building, true, "liquidation-open")?;
            let sight = banking.position(self.journal, building, date.year).sight_deposits;
            if sight > 0 {
                let suffix = format!("{key}:sight-deposits-released");
                self.od("od_sight_deposits_released", sight, Some(building), None, Some(central), &suffix, "Dépôts des clients rendus en billets")?;
                let suffix = format!("{key}:reserves-released");
                let words = "Réserves de la banque liquidée sorties en billets";
                self.od("od_reserves_released", sight, Some(central), None, Some(building), &suffix, words)?;
            }
        }
        // The stock leaves the books, and is sold at the liquidation rate.
        for (nature, posted) in &plan.stock_out {
            let way = if *posted < 0 { "up" } else { "down" };
            let word = match nature {
                Nature::Merchandise => "merchandise",
                Nature::Production => "production",
            };
            let suffix = format!("{key}:stock:{word}");
            self.od(&format!("od_stock_{way}_{word}"), posted.abs(), Some(building), account_kind, None, &suffix, "Stock soldé à la liquidation")?;
        }
        if plan.stock_proceeds > 0 {
            let words = format!("{} {}", label("liquidation_stock_sale"), self.name(building)?);
            let suffix = format!("{key}:stock-sale");
            self.write("liquidation_stock_sale", plan.stock_proceeds, Some(building), None, account_kind, None, &suffix, &words)?;
        }

        // The creditors are paid by rank, as the month's settlement pays a debt.
        for (id, debt) in debts {
            let paid = plan.paid[id];
            if paid > 0 {
                self.debt_payment(payables, debt, paid)?;
            }
        }
        // What is left of a debt is abandoned: the creditor bears the loss, the city advances the wages.
        for (id, debt) in debts {
            let left = plan.unpaid[id];
            if left <= 0 {
                continue;
            }
            let facts = payables.kinds.get(&debt.kind).ok_or_else(|| LedgerError::Catalog { what: format!("payables.{}", debt.kind) })?;
            let abandonment =
                facts.abandonment.as_deref().ok_or_else(|| LedgerError::Catalog { what: format!("abandonment of a debt of {}", debt.kind) })?;
            let creditor = debt.creditor_id.as_deref();
            let creditor_key = creditor.unwrap_or("city");
            let suffix = format!("{key}:abandoned:{abandonment}:{creditor_key}");
            let words = format!("{} non payés à la liquidation : dette abandonnée", facts.label);
            self.od(abandonment, left, Some(building), account_kind, creditor, &suffix, &words)?;
            if debt.kind == "wage" {
                let Some(creditor) = creditor else {
                    return Err(LedgerError::Catalog { what: format!("house owed the wages of {building}") });
                };
                let flow = Some(format!("liquidation:wage_guarantee:{building}:{creditor}"));
                let words = format!("{} : {}", label("wage_guarantee"), self.name(creditor)?);
                let suffix = format!("{key}:wage-guarantee:{creditor}");
                self.write("wage_guarantee", left, None, Some(creditor), None, flow.clone(), &suffix, &words)?;
                let words = format!("{} de la garantie des salaires", label("household_wage"));
                let suffix = format!("{key}:wage-guarantee-received:{creditor}");
                self.write("household_wage", left, Some(creditor), Some(building), Some(PERSONAL_ACCOUNT), flow, &suffix, &words)?;
            } else {
                let loss = facts.creditor_loss.as_deref().ok_or_else(|| LedgerError::Catalog { what: format!("loss on a debt of {}", debt.kind) })?;
                let (holder, loss_account) = match (debt.kind.as_str(), demolition.owner) {
                    ("premises_rent", Some((owner, account))) => (Some(owner), Some(account)),
                    ("premises_rent", None) => return Err(LedgerError::Catalog { what: format!("owner to bear the rent {building} owes") }),
                    _ => (None, None),
                };
                let suffix = format!("{key}:loss:{loss}:{creditor_key}");
                let words = format!("{} non payés à la liquidation : créance perdue", facts.label);
                self.od(loss, left, holder, loss_account, Some(building), &suffix, &words)?;
            }
        }

        let bank = banking.bank;
        if plan.bank_credit_repaid > 0 || plan.bank_credit_lost > 0 {
            let bank = bank.ok_or_else(|| LedgerError::Catalog { what: format!("bank to settle the credit of {building}") })?;
            self.bank_credit(building, bank, plan.bank_credit_repaid, plan.bank_credit_lost, &format!("{key}:bank-credit"))?;
        }

        // The depositors get their savings as far as the cash goes; the city guarantees up to the cap.
        for (house, _) in &holding.deposits {
            let name = self.name(house)?;
            let repaid = plan.deposits_paid[house];
            if repaid > 0 {
                let flow = Some(format!("liquidation:deposit:{building}:{house}"));
                let words = format!("Épargne rendue par la banque liquidée à {name}");
                let suffix = format!("{key}:deposit-repaid:{house}");
                self.write("withdrawal", repaid, Some(house), Some(building), Some(PERSONAL_ACCOUNT), flow.clone(), &suffix, &words)?;
                let words = format!("Épargne rendue à {name} à la liquidation");
                let suffix = format!("{key}:deposit-paid:{house}");
                self.write("withdrawal_paid", repaid, Some(building), Some(house), None, flow, &suffix, &words)?;
            }
            let (guaranteed, lost) = (plan.deposits_guaranteed[house], plan.deposits_lost[house]);
            if guaranteed + lost > 0 {
                let suffix = format!("{key}:deposit-abandoned:{house}");
                let words = format!("Épargne de {name} que la banque liquidée ne peut rendre");
                self.od("od_deposit_abandoned", guaranteed + lost, Some(building), None, Some(house), &suffix, &words)?;
            }
            if guaranteed > 0 {
                let flow = Some(format!("liquidation:deposit-guarantee:{building}:{house}"));
                let words = format!("Épargne de {name} garantie par la ville (jusqu'au plafond)");
                let suffix = format!("{key}:guarantee:{house}");
                self.write("deposit_guarantee", guaranteed, None, Some(house), None, flow.clone(), &suffix, &words)?;
                let suffix = format!("{key}:guarantee-received:{house}");
                let words = "Épargne rendue par la garantie de la ville";
                self.write("deposit_guarantee_received", guaranteed, Some(house), Some(building), Some(PERSONAL_ACCOUNT), flow, &suffix, words)?;
            }
            if lost > 0 {
                let suffix = format!("{key}:deposit-lost:{house}");
                let words = format!("Épargne de {name} perdue au-delà du plafond de la garantie");
                self.od("od_deposit_lost", lost, Some(house), Some(PERSONAL_ACCOUNT), Some(building), &suffix, &words)?;
            }
        }

        // The central bank is repaid as far as the cash goes, the marginal lending first.
        if plan.refinancing_repaid > 0 || plan.refinancing_lost > 0 {
            let repaid_marginal = (*marginal_owed).min(plan.refinancing_repaid);
            let lost_marginal = marginal_owed - repaid_marginal;
            let facilities = [
                (":marginal", repaid_marginal, lost_marginal, "marginal_repaid", "od_marginal_abandoned", "Prêt marginal"),
                (
                    "",
                    plan.refinancing_repaid - repaid_marginal,
                    plan.refinancing_lost - lost_marginal,
                    "refinancing_repaid",
                    "od_refinancing_abandoned",
                    "Refinancement",
                ),
            ];
            for (tail, repaid, lost, repay, abandon, words) in facilities {
                if repaid > 0 {
                    let flow = Some(format!("liquidation:refinancing:{building}{tail}"));
                    let suffix = format!("{key}:refinancing-repaid{tail}");
                    let text = format!("{words} remboursé à la liquidation");
                    self.write(repay, repaid, Some(building), Some(central), None, flow.clone(), &suffix, &text)?;
                    let suffix = format!("{key}:refinancing-retired{tail}");
                    let text = format!("[OD] {words} remboursé par la banque liquidée");
                    self.write("od_refinancing_retired", repaid, Some(central), Some(building), None, flow, &suffix, &text)?;
                }
                if lost > 0 {
                    let suffix = format!("{key}:refinancing-abandoned{tail}");
                    let text = format!("{words} non remboursé à la liquidation : dette abandonnée");
                    self.od(abandon, lost, Some(building), None, Some(central), &suffix, &text)?;
                    let suffix = format!("{key}:refinancing-loss{tail}");
                    let text = format!("{words} d’une banque liquidée : créance perdue");
                    self.od("od_refinancing_loss", lost, Some(central), None, Some(building), &suffix, &text)?;
                }
            }
        }

        // The city's loan of working capital.
        if plan.loan_repaid > 0 {
            let flow = Some(format!("liquidation:aid-loan:{building}:{key}"));
            let suffix = format!("{key}:aid-loan-repaid");
            self.write("aid_loan_repaid", plan.loan_repaid, Some(building), None, account_kind, flow.clone(), &suffix, label("aid_loan_repaid"))?;
            let suffix = format!("{key}:aid-loan-received");
            let words = label("aid_loan_repayment_received");
            self.write("aid_loan_repayment_received", plan.loan_repaid, None, Some(building), None, flow, &suffix, words)?;
        }
        if plan.loan_lost > 0 {
            let words = "Prêt de la ville non remboursé à la liquidation : dette abandonnée";
            let suffix = format!("{key}:aid-loan-abandoned");
            self.od("od_aid_loan_abandoned", plan.loan_lost, Some(building), account_kind, None, &suffix, words)?;
            let suffix = format!("{key}:aid-loan-loss");
            self.od("od_aid_loan_loss", plan.loan_lost, None, None, Some(building), &suffix, "Prêt à une entreprise liquidée : créance perdue")?;
        }

        // What is left of the cash goes back to the city; the rest of its capital is lost.
        if plan.surplus_to_city > 0 {
            let flow = Some(format!("liquidation:surplus:{building}:{key}"));
            let suffix = format!("{key}:surplus-paid");
            let words = label("liquidation_surplus_paid");
            self.write("liquidation_surplus_paid", plan.surplus_to_city, Some(building), None, account_kind, flow.clone(), &suffix, words)?;
            let suffix = format!("{key}:surplus-received");
            let words = label("liquidation_surplus_received");
            self.write("liquidation_surplus_received", plan.surplus_to_city, None, Some(building), None, flow, &suffix, words)?;
        }
        if plan.holding_loss > 0 && holding.capital > 0 {
            let suffix = format!("{key}:holding");
            self.od("od_holding_written_off", plan.holding_loss, None, None, Some(building), &suffix, "Capital perdu dans une entreprise liquidée")?;
        }

        // The bank's books closed: reserves left below nothing are a debt to the central bank it never repays.
        if *is_bank {
            banking.centralise_bank_books(self.journal, self.chart, date, building, false, "liquidation-close")?;
            let position = banking.position(self.journal, building, date.year);
            let overdraft = -position.centralised_reserves;
            if overdraft > 0 {
                let words = "Découvert à la banque centrale non remboursé : dette abandonnée";
                let suffix = format!("{key}:reserves-overdraft-abandoned");
                self.od("od_reserves_overdraft_abandoned", overdraft, Some(building), None, Some(central), &suffix, words)?;
                let suffix = format!("{key}:reserves-overdraft-loss");
                self.od("od_reserves_overdraft_loss", overdraft, Some(central), None, Some(building), &suffix, "Découvert d’une banque liquidée : créance perdue")?;
            }
        }
        Ok(())
    }

    /// A debt paid: the debtor's line, then what its creditor receives.
    fn debt_payment(&mut self, payables: &Payables, debt: &Debt, amount: i64) -> Result<(), LedgerError> {
        let hamlet = self.banking.hamlet_id;
        let settlement =
            &payables.kinds.get(&debt.kind).ok_or_else(|| LedgerError::Catalog { what: format!("payables.{}", debt.kind) })?.settlement;
        let debtor = debt.debtor_id.as_str();
        let creditor = debt.creditor_id.as_deref();
        let creditor_key = creditor.unwrap_or("city");
        let flow = Some(format!("debt:{}:{debtor}:{creditor_key}:liquidation", debt.kind));
        let owner_account = self.demolition.owner.map(|(_, account)| account);
        let (kind, holder, account) = match debt.kind.as_str() {
            "wage" => ("household_wage", creditor, Some(PERSONAL_ACCOUNT)),
            "contribution" => ("contribution_debt_received", None, None),
            "corporate_tax" => ("corporate_tax_debt_received", None, None),
            "premises_rent" => ("premises_rent_debt_received", creditor, owner_account),
            other => return Err(LedgerError::Catalog { what: format!("receipt for a debt of kind {other}") }),
        };
        let to = match creditor {
            Some(creditor) => format!(" → {}", self.name(creditor)?),
            None => String::new(),
        };
        let debtor_name = self.name(debtor)?;
        let date = self.date;
        let dated = |kind: &str, request: Request| Request {
            business_key: Some(format!("{kind}:{hamlet}:{debtor}:{creditor_key}:liquidation:{}:{}", date.year, date.month_index)),
            building_instance_id: Some(debtor.to_owned()),
            ..request
        };
        let paid = Request {
            account_kind: debt.account_kind.clone(),
            description: format!("{} {debtor_name}{to}{}", label(settlement), self.stamp),
            ..self.line(settlement, amount, Some(debtor), creditor, flow.clone(), "")
        };
        self.put(dated(settlement, paid))?;
        let received = Request {
            account_kind: account.map(str::to_owned),
            description: format!("{} de {debtor_name}{}", label(kind), self.stamp),
            ..self.line(kind, amount, holder, Some(debtor), flow, "")
        };
        self.put(dated(kind, received))
    }
}

/// Liquidates a building before it leaves the map. A second call finds its lines and does nothing. `banking.bank` is the hamlet's bank.
#[allow(clippy::too_many_arguments)]
pub fn liquidate(
    journal: &mut Journal,
    chart: &Chart,
    payables: &Payables,
    catalog: &ClosingCatalog,
    rules: LiquidationRules,
    nominal_share: f64,
    banking: &Banking<'_>,
    date: Date,
    demolition: &Demolition<'_>,
) -> Result<Vec<Abandoned>, LedgerError> {
    let building = demolition.building;
    let hamlet = banking.hamlet_id;
    let prefix = format!("liquidation:{hamlet}:{building}:");
    if journal.lines().iter().any(|line| line.business_key.as_ref().is_some_and(|key| key.starts_with(&prefix))) {
        return Ok(Vec::new());
    }

    // The whole plan is read before anything is written.
    let open = payables.open(journal.lines())?;
    let bank = banking.bank;
    let mut accounts = Vec::new();
    for account in demolition.accounts {
        let kind = account.kind.as_deref();
        let key = kind.map_or_else(|| building.to_owned(), |kind| format!("{building}/{kind}"));
        let mut debts = Vec::new();
        let mut holding = Holding::default();
        for debt in open.iter().filter(|debt| debt.debtor_id == building && debt.account_kind.as_deref() == kind) {
            let rank = payables.kinds.get(&debt.kind).ok_or_else(|| LedgerError::Catalog { what: format!("payables.{}", debt.kind) })?.rank;
            holding.debts.push(Claim { id: claim_id(debt), rank, amount: debt.centimes });
            debts.push((claim_id(debt), debt.clone()));
        }
        if let Some((nature, live)) = account.stock {
            holding.stocks.push((nature, posted_stock(journal, catalog, Some(&key)), live));
        }
        for line in journal.lines().iter().filter(|line| line.account_key() == Some(key.as_str())) {
            match line.kind.as_str() {
                "company_capital_received" | "shareholder_capital_received" => holding.capital += line.amount,
                "liquidation_surplus_paid" => holding.capital -= line.amount,
                _ => {}
            }
        }
        let is_bank = kind.is_none() && bank == Some(building);
        holding.cash = if is_bank {
            let position = banking.position(journal, building, date.year);
            position.reserves - position.sight_deposits
        } else {
            cash_of(journal, hamlet, &key)
        };
        holding.aid_loan = company_aid_of(journal.lines(), &key, nominal_share)?.outstanding;
        let totals = journal.fold().totals_by_account(hamlet, crate::fold::Span::Until(date.year));
        let credit_of = |account: &str, compte: &str| {
            totals.get(&Some(account)).and_then(|totals| totals.get(compte)).map_or(0, |total| total.credit - total.debit)
        };
        holding.bank_credit = credit_of(&key, "1643");
        let marginal_owed = credit_of(&key, "1648");
        holding.refinancing = credit_of(&key, "1649") + marginal_owed;
        let mut company_credits = Vec::new();
        if is_bank {
            for account in totals.keys().flatten() {
                // A company's own account is its id: every company of the hamlet borrows from its one bank.
                if *account == building || account.contains('/') || account.starts_with("central-bank:") {
                    continue;
                }
                let owed = credit_of(account, "1643");
                if owed > 0 {
                    let repaid = cash_of(journal, hamlet, account).min(owed).max(0);
                    company_credits.push(((*account).to_owned(), owed, repaid));
                }
            }
            holding.deposits = depositors(journal.lines(), building);
            holding.collected = demolition.city_loans.iter().map(|(_, amount, arrears_interest)| amount + arrears_interest).sum::<i64>()
                + company_credits.iter().map(|(_, _, repaid)| repaid).sum::<i64>();
        }
        let plan = plan_liquidation(&holding, rules);
        accounts.push(AccountPlan { kind: account.kind.clone(), key, debts, holding, company_credits, marginal_owed, is_bank, plan });
    }
    // What the building, a house, has saved at the bank.
    let savings = bank
        .filter(|bank| *bank != building)
        .map(|bank| (bank, crate::savings::deposit_balances(journal.lines(), bank).get(building).copied().unwrap_or(0)));
    // The shares of companies it bought from the city go back to it.
    let stakes = stakes_of(journal.lines(), building, nominal_share)?;
    let owed_to_it: Vec<Debt> = open.into_iter().filter(|debt| debt.creditor_id.as_deref() == Some(building)).collect();

    let stamp = format!(" - {} {}", banking.month_name, date.year);
    journal.atomically(|journal| {
        let mut writer = Writer { journal, chart, banking, date, demolition, stamp };
        let mut abandoned = Vec::new();
        // 1. The debts owed to this building can never be paid: their debtors are released.
        for debt in &owed_to_it {
            let facts = payables.kinds.get(&debt.kind).ok_or_else(|| LedgerError::Catalog { what: format!("payables.{}", debt.kind) })?;
            let abandonment =
                facts.abandonment.as_deref().ok_or_else(|| LedgerError::Catalog { what: format!("abandonment of a debt of {}", debt.kind) })?;
            let suffix = format!("abandoned:{abandonment}:{}", debt.debtor_id);
            let words = format!("{} dus à un bâtiment démoli : dette abandonnée", facts.label);
            let account_kind = debt.account_kind.as_deref();
            writer.od(abandonment, debt.centimes, Some(&debt.debtor_id), account_kind, Some(building), &suffix, &words)?;
            abandoned.push(Abandoned { debtor_id: debt.debtor_id.clone(), kind: debt.kind.clone(), amount: debt.centimes });
        }
        // The bank gives the house its savings back.
        if let Some((bank, savings)) = savings.filter(|(_, savings)| *savings > 0) {
            let flow = Some(format!("liquidation:savings:{building}"));
            let words = format!("Épargne rendue à {} à la démolition", writer.name(building)?);
            writer.write("withdrawal", savings, Some(building), Some(bank), Some(PERSONAL_ACCOUNT), flow.clone(), "savings-returned", &words)?;
            writer.write("withdrawal_paid", savings, Some(bank), Some(building), None, flow, "savings-paid", &words)?;
        }
        for stake in &stakes {
            let company = stake.company.as_str();
            let line = |writer: &Writer<'_>, kind: &str, amount: i64, holder: Option<&str>, account_kind: Option<String>| Request {
                account_kind,
                shares: Some(stake.shares),
                description: format!("[OD] Parts d’entreprise revenues à la ville à la démolition{}", writer.stamp),
                ..writer.line(kind, amount, holder, Some(company), None, &format!("{kind}:{company}"))
            };
            let left = line(&writer, "od_stake_left", stake.capital, Some(building), stake.account_kind.clone());
            writer.put(left)?;
            // Shares of a company that is gone are worth nothing to the city.
            if demolition.names.contains_key(company) {
                let returned = line(&writer, "od_stake_returned", stake.city_cost, None, None);
                writer.put(returned)?;
            }
        }
        // 2. Each account the building holds is liquidated.
        for account in &accounts {
            writer.account(payables, account)?;
        }
        Ok(abandoned)
    })
}
