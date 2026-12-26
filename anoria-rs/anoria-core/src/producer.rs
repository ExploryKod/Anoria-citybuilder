//! The month of the producers' chain (`SettleProducerCharges.js`, `DebtLines.js`): what the State pays the households, the trades, the
//! service bills, each company's wages and charges, the year's taxes and sharing, the spoilage and the insurance. The core holds no building
//! here: the month is given to it as the city knows it, and what the books hold is read from the journal. Money is centimes.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::debts::{Claim, Debt, OpenDebts, Payables, difficulty_months, plan_company_payments};
use crate::journal::{Journal, Line};
use crate::ledger::{Chart, Date, LedgerError, Outcome, Request, cash_of, record};
use crate::mortgages::HouseOwner;
use crate::money::{round_half_up, round_quotient, scale, to_centimes};
use crate::pay::{self, Bands, Premiums, Slot, Withheld};

const PERSONAL_ACCOUNT: &str = "particulier";
const MONTHS_PER_YEAR: u32 = 12;

/// The journal words of each line kind (`LINE_LABELS`).
pub(crate) fn label(kind: &str) -> &'static str {
    match kind {
        "producer_revenue" => "Ventes HT",
        "producer_purchase" => "Achats HT",
        "producer_wage" => "Salaires des ouvriers",
        "household_wage" => "Salaire perçu",
        "employer_contribution" => "Cotisations patronales",
        "social_contribution" => "Cotisations sociales perçues",
        "maintenance" => "Entretien",
        "premises_rent_paid" => "Loyer du local",
        "premises_rent_received" => "Loyer du local perçu",
        "wage_debt_paid" => "Salaires impayés réglés",
        "contribution_debt_paid" => "Cotisations impayées réglées",
        "corporate_tax_debt_paid" => "Impôt sur les sociétés impayé réglé",
        "corporate_tax_debt_received" => "Impôt sur les sociétés impayé encaissé",
        "contribution_debt_received" => "Cotisations impayées encaissées",
        "premises_rent_debt_paid" => "Loyer du local impayé réglé",
        "premises_rent_debt_received" => "Loyer du local impayé encaissé",
        "subsidy_housing_received" => "Subvention entretien des maisons reçue",
        "subsidy_companies" => "Subvention entretien entreprise",
        "subsidy_housing" => "Subvention entretien habitation",
        "corporate_tax" => "Impôt sur les sociétés",
        "corporate_tax_revenue" => "Impôt sur les sociétés perçu",
        "service_sales" => "Ventes de services",
        "service_purchase" => "Achats de services",
        "service_subsidy" => "Subvention versée",
        "service_subsidy_received" => "Subvention reçue",
        "subsidy_companies_received" => "Subvention entretien reçue",
        "vat" => "TVA sur les services",
        "income_tax" => "Impôt sur le revenu retenu",
        "payroll_tax" => "Impôt sur le revenu perçu",
        "income_tax_refund" => "Impôt sur le revenu remboursé",
        "payroll_tax_refund" => "Impôt sur le revenu remboursé aux foyers",
        "unemployment_benefit" => "Allocation chômage versée",
        "household_benefit" => "Allocation chômage perçue",
        "sickness_benefit" => "Indemnités maladie et invalidité versées",
        "household_sickness_benefit" => "Indemnités maladie et invalidité perçues",
        "insurance_benefit" => "Indemnités d’assurance versées",
        "household_insurance_benefit" => "Indemnités d’assurance perçues",
        "salary" => "Traitement versé",
        "public_wage" => "Traitement perçu",
        "liquidation_stock_sale" => "Stock vendu en liquidation",
        "wage_guarantee" => "Salaires impayés avancés par la ville",
        "liquidation_surplus_paid" => "Caisse rendue à la ville",
        "liquidation_surplus_received" => "Capital rendu par une entreprise liquidée",
        "aid_loan_repaid" => "Prêt de la ville remboursé",
        "aid_loan_repayment_received" => "Prêt à une entreprise remboursé",
        other => panic!("[producer] no journal words for the {other} line"),
    }
}

/// The figures of the catalogs the month reads.
#[derive(Debug, Clone)]
pub struct Rates {
    company_upkeep_subsidy: f64,
    public_upkeep_subsidy: f64,
    sickness_indemnity: f64,
    sickness_waiting: f64,
    invalidity_pension: f64,
    insurance_service: String,
    insurance_waiting: i64,
    insurance_indemnity: f64,
    insurance_buffer: f64,
    insolvency_grace: i64,
    /// The payments the State carries as arrears when it cannot make them.
    arrears: BTreeSet<String>,
}

impl Rates {
    pub fn from_json(catalogs: &Value) -> Result<Self, LedgerError> {
        let figure = |module: &str, name: &str| {
            catalogs[module][name].as_f64().ok_or_else(|| LedgerError::Catalog { what: format!("{module}.{name}") })
        };
        let whole = |module: &str, name: &str| {
            catalogs[module][name].as_i64().ok_or_else(|| LedgerError::Catalog { what: format!("{module}.{name}") })
        };
        Ok(Self {
            company_upkeep_subsidy: figure("producerCharges", "COMPANY_MAINTENANCE_SUBSIDY_PERCENT")?,
            public_upkeep_subsidy: figure("producerCharges", "HOUSING_MAINTENANCE_SUBSIDY_PERCENT")?,
            sickness_indemnity: figure("sicknessCover", "SICKNESS_INDEMNITY_RATE")?,
            sickness_waiting: figure("sicknessCover", "SICKNESS_WAITING_SHARE")?,
            invalidity_pension: figure("sicknessCover", "INVALIDITY_PENSION_RATE")?,
            insurance_service: catalogs["insurance"]["INSURANCE_SERVICE"]
                .as_str()
                .ok_or_else(|| LedgerError::Catalog { what: "insurance.INSURANCE_SERVICE".to_owned() })?
                .to_owned(),
            insurance_waiting: whole("insurance", "INSURANCE_WAITING_MONTHS")?,
            insurance_indemnity: figure("insurance", "INSURANCE_INDEMNITY_RATE")?,
            insurance_buffer: figure("insurance", "INSURANCE_VOLUNTARY_BUFFER_MONTHS")?,
            insolvency_grace: whole("payables", "INSOLVENCY_GRACE_MONTHS")?,
            arrears: catalogs["stateArrears"]["STATE_ARREARS_KINDS"]
                .as_object()
                .ok_or_else(|| LedgerError::Catalog { what: "stateArrears.STATE_ARREARS_KINDS".to_owned() })?
                .keys()
                .cloned()
                .collect(),
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Nature {
    House,
    /// Lucrative: it pays wages and the corporate tax.
    Company,
    Road,
    Other,
}

/// The words of an enterprise's legal form for one line: paid by it, received by the house.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Words {
    pub paid: String,
    pub received: String,
}

/// One enterprise of a house, with the rule of its legal form.
#[derive(Debug, Clone, PartialEq)]
pub struct Enterprise {
    pub id: String,
    pub label: String,
    /// Whether it is the one that makes and sells goods.
    pub sells: bool,
    pub workers_share: f64,
    pub associates_share: f64,
    pub taxed: bool,
    pub participation: Option<Words>,
    pub dividend: Words,
}

impl Enterprise {
    fn account(&self) -> String {
        format!("entreprise:{}", self.id)
    }
}

/// A standing building. Workers are listed by house, in the order the city holds them: the last takes the centime left over.
#[derive(Debug, Clone, PartialEq)]
pub struct Building {
    pub id: String,
    pub name: String,
    pub nature: Nature,
    pub maintenance: i64,
    /// The monthly gross wage of one of its workers, in euros.
    pub wage: Option<f64>,
    pub assigned: Vec<(String, u32)>,
    pub absent: Vec<(String, u32)>,
    pub sick_absent: Vec<(String, u32)>,
    /// A construction company's workers, crew by crew: its trades are not paid the same. Empty for any other building.
    pub crews: Vec<PaidCrew>,
    /// An insurance company's premium, a share of a household's net wages.
    pub premium_rate: Option<f64>,
    pub enterprises: Vec<Enterprise>,
}

/// The workers of a company who are paid the same.
#[derive(Debug, Clone, PartialEq)]
pub struct PaidCrew {
    /// The monthly gross wage of one of them, in euros.
    pub wage: f64,
    pub assigned: Vec<(String, u32)>,
    pub absent: Vec<(String, u32)>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Owner {
    pub id: String,
    pub business_account: String,
    pub rent_margin: f64,
    /// What it asks for itself, a share of the rental value a year.
    pub rent_yield: f64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Household {
    pub id: String,
    pub pop: u32,
    pub invalid: u32,
    pub salaried: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GoodsPair {
    pub seller: String,
    pub buyer: Option<String>,
    pub good: String,
    pub label: String,
    pub amount: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ServiceFlow {
    pub building: String,
    pub house: String,
    pub service: String,
    pub label: String,
    pub units: u32,
    /// Before the subsidy and the VAT, in euros.
    pub unit_price: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PublicPay {
    /// In euros, as the rates are applied to it.
    pub benefit_base: f64,
    pub unemployment_rate: f64,
    pub employer_rate: f64,
    pub employee_rate: f64,
    /// A month of one administrator, in euros.
    pub stipend: f64,
    /// The social security pays the sick.
    pub social_security_covers: bool,
    pub insurance_mandatory: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Month {
    /// When the lines are written.
    pub written: Date,
    /// The month settled.
    pub delivered: Date,
    pub label: String,
    pub buildings: Vec<Building>,
    pub households: Vec<Household>,
    pub owner: Option<Owner>,
    pub pairs: Vec<GoodsPair>,
    pub services: Vec<ServiceFlow>,
    /// Percent per service.
    pub subsidies: BTreeMap<String, f64>,
    pub vat_rates: BTreeMap<String, f64>,
    /// Goods sold to the houses, by seller.
    pub house_sales: Vec<(String, i64)>,
    pub bank_interest: Vec<(String, i64)>,
    /// Building, units thrown away, what they would have sold for.
    pub spoilage: Vec<(String, u32, i64)>,
    pub bands: Bands,
    pub corporate_tax_rate: f64,
    pub house_subsidy_rate: f64,
    pub public_pay: PublicPay,
    /// The houses that are not the property company's.
    pub house_owners: BTreeMap<String, HouseOwner>,
}

impl Month {
    /// The account that bears the upkeep of a house: its building, its kind; none for the hamlet.
    fn bearer_of(&self, house: &str) -> Option<(String, String)> {
        let owner = self.owner.as_ref()?;
        match self.house_owners.get(house) {
            Some(HouseOwner::City) => None,
            Some(HouseOwner::Household) => Some((house.to_owned(), PERSONAL_ACCOUNT.to_owned())),
            None => Some((owner.id.clone(), owner.business_account.clone())),
        }
    }
}

/// What the settlement asks of the parts of the city the core does not hold yet: the bank and the statements.
pub trait Treasurer {
    /// What a company short of cash borrows of its shortfall.
    fn borrow(&mut self, journal: &mut Journal, company: &str, shortfall: i64) -> Result<i64, LedgerError>;
    /// What a household took in over a year, and the income tax withheld from it.
    fn household_year(&mut self, journal: &Journal, house: &str, year: u32) -> (i64, i64);
    /// An account's result before tax over a year, and the corporate tax booked on it.
    fn company_year(&mut self, journal: &Journal, building: &str, account_kind: Option<&str>, year: u32) -> Result<(i64, i64), LedgerError>;
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Settlement {
    /// What the State could not pay, by kind of payment.
    pub state_unpaid: BTreeMap<String, i64>,
    /// The buildings whose upkeep was not paid.
    pub neglected: Vec<String>,
    /// House and service it is cut off from.
    pub cut_offs: Vec<(String, String)>,
}

/// One line to write, and the flow it is a side of.
#[derive(Debug, Clone, Default)]
struct Charge {
    kind: String,
    amount: i64,
    /// `None`: the State.
    holder: Option<String>,
    counterparty: Option<String>,
    account_kind: Option<String>,
    resource: Option<String>,
    flow: Option<String>,
    legs: Option<Vec<crate::entry::Leg>>,
}

fn charge(kind: &str, amount: i64, holder: Option<&str>, counterparty: Option<&str>, flow: Option<String>) -> Charge {
    Charge {
        kind: kind.to_owned(),
        amount,
        holder: holder.map(str::to_owned),
        counterparty: counterparty.map(str::to_owned),
        flow,
        ..Charge::default()
    }
}

fn in_account(charge: Charge, account_kind: &str) -> Charge {
    Charge { account_kind: Some(account_kind.to_owned()), ..charge }
}

/// The State's lines first: what it cannot pay is not received either.
fn state_first(mut charges: Vec<Charge>) -> Vec<Charge> {
    charges.sort_by_key(|charge| charge.holder.is_some());
    charges
}

/// What a household is paid, and what its payer keeps back.
struct Payslip<'p> {
    kind: &'static str,
    house: &'p str,
    gross: i64,
    withheld: Withheld,
    payer: Option<&'p str>,
    flow: String,
    /// Tells this payslip from another of the same kind that month.
    key: String,
    description: String,
}

struct Run<'a> {
    journal: &'a mut Journal,
    chart: &'a Chart,
    payables: &'a Payables,
    rates: &'a Rates,
    hamlet: &'a str,
    month: &'a Month,
    names: BTreeMap<&'a str, &'a str>,
    refused: BTreeSet<String>,
    settlement: Settlement,
}

impl<'a> Run<'a> {
    fn name(&self, id: &str) -> Result<&'a str, LedgerError> {
        self.names.get(id).copied().ok_or_else(|| LedgerError::Catalog { what: format!("name for the building {id}") })
    }

    /// `{kind}:{hamlet}:{building}:{year}:{month}`.
    fn key(&self, kind: &str, building: &str) -> String {
        let date = self.month.delivered;
        format!("{kind}:{}:{building}:{}:{}", self.hamlet, date.year, date.month_index)
    }

    fn trade_key(&self, kind: &str, holder: &str, counterparty: Option<&str>) -> String {
        let date = self.month.delivered;
        format!("{kind}:{}:{holder}:{}:{}:{}", self.hamlet, counterparty.unwrap_or("houses"), date.year, date.month_index)
    }

    fn service_key(&self, kind: &str, holder: &str, counterparty: &str, service: &str) -> String {
        let date = self.month.delivered;
        format!("{kind}:{}:{}:{}:{service}:{holder}:{counterparty}", self.hamlet, date.year, date.month_index)
    }

    fn flow_id(&self, flow: &str) -> String {
        format!("{}:{}:{flow}", self.month.delivered.year, self.month.delivered.month_index)
    }

    /// Writes one request; a month already settled is not charged again. `false`: the State could not pay it.
    fn put(&mut self, date: Date, request: Request) -> Result<bool, LedgerError> {
        let outcome = record(self.journal, self.chart, self.hamlet, date, request)?;
        Ok(outcome != Outcome::TreasuryInsufficient)
    }

    fn line(&mut self, charge: Charge, date: Date, key: String, description: String, building: &str) -> Result<bool, LedgerError> {
        let transaction_id = charge.flow.as_deref().map(|flow| self.flow_id(flow));
        let Charge { kind, amount, holder, counterparty, account_kind, resource, legs, .. } = charge;
        let state = holder.is_none();
        let request = Request {
            kind: kind.clone(),
            amount,
            description: description.clone(),
            business_key: Some(key),
            building_instance_id: Some(building.to_owned()),
            account_building_id: holder,
            account_kind,
            counterparty,
            transaction_id,
            resource,
            legs,
            loan: None,
            shares: None,
            loan_id: None,
        };
        let paid = self.put(date, request)?;
        if !paid && !state {
            return Err(LedgerError::NotRecorded { kind, description });
        }
        Ok(paid)
    }

    /// A line of the settlement: the other side of a payment the State refused is not written, and what the State owes a named creditor is
    /// booked against what it owes. Says whether the line was written.
    fn settle(&mut self, charge: Charge, date: Date, key: String, description: String, building: &str) -> Result<bool, LedgerError> {
        if charge.flow.as_ref().is_some_and(|flow| self.refused.contains(flow)) {
            return Ok(false);
        }
        let (kind, amount, counterparty, flow) = (charge.kind.clone(), charge.amount, charge.counterparty.clone(), charge.flow.clone());
        if self.line(charge, date, key.clone(), description.clone(), building)? {
            return Ok(true);
        }
        self.refused.extend(flow);
        *self.settlement.state_unpaid.entry(kind.clone()).or_default() += amount;
        if self.rates.arrears.contains(&kind)
            && let Some(counterparty) = counterparty
        {
            let owed = self::charge(&format!("od_state_arrears_{kind}"), amount, None, Some(&counterparty), None);
            self.line(owed, date, format!("{key}:arrears"), format!("[OD] {description} : à payer"), building)?;
        }
        Ok(false)
    }

    /// A building's upkeep and what goes with it.
    fn upkeep_line(&mut self, line: Charge, id: &str, note: &str) -> Result<bool, LedgerError> {
        let description = format!("{} {}{note} - {}", label(&line.kind), self.name(id)?, self.month.label);
        let key = self.key(&line.kind, id);
        self.settle(line, self.month.written, key, description, id)
    }

    fn neglect(&mut self, building: &str) {
        if !self.settlement.neglected.iter().any(|id| id == building) {
            self.settlement.neglected.push(building.to_owned());
        }
    }

    fn payslip(&mut self, pay: Payslip<'_>) -> Result<(), LedgerError> {
        let written = self.month.written;
        let Payslip { kind, house, gross, withheld, payer, flow, key, description } = pay;
        let benefit = kind == "household_benefit" || kind == "household_sickness_benefit";
        let legs = pay::payslip_legs(if benefit { "437" } else { "421" }, gross, withheld);
        let line_key = if kind == "household_wage" { self.trade_key(kind, house, payer) } else { self.key(kind, house) };
        let paid = Charge { legs, ..in_account(charge(kind, gross, Some(house), payer, Some(flow.clone())), PERSONAL_ACCOUNT) };
        self.settle(paid, written, line_key, description, house)?;

        let counterparty = payer.unwrap_or(house);
        let kept = [("social_contribution", withheld.contribution), ("payroll_tax", withheld.tax)];
        for (kind, amount) in kept {
            if amount <= 0 {
                continue;
            }
            let line_key = match payer {
                Some(payer) => self.trade_key(kind, payer, Some(house)),
                None => self.key(kind, &key),
            };
            let words = if kind == "payroll_tax" { "du foyer" } else { "sur le salaire de" };
            let description = format!("{} {words} {} - {}", label(kind), self.name(house)?, self.month.label);
            self.settle(charge(kind, amount, None, Some(counterparty), Some(flow.clone())), written, line_key, description, house)?;
        }
        Ok(())
    }

    /// The lines of one service sold to a house: it pays with the VAT, the company sells without it, the State receives it.
    fn service_sale(&self, seller: &str, buyer: &str, service: &str, ttc: i64, ht: i64, vat: i64) -> Vec<Charge> {
        let flow = Some(format!("service:{service}:{seller}:{buyer}"));
        let purchase = in_account(charge("service_purchase", ttc, Some(buyer), Some(seller), flow.clone()), PERSONAL_ACCOUNT);
        let lines = [
            Charge { resource: Some(service.to_owned()), ..purchase },
            charge("service_sales", ht, Some(seller), Some(buyer), flow.clone()),
            charge("vat", vat, None, Some(seller), flow),
        ];
        if ttc <= 0 {
            return Vec::new();
        }
        lines.into_iter().filter(|line| line.amount > 0).collect()
    }

    /// The upkeep lines of a building, its subsidy and its premises rent (`buildingChargeLines`).
    fn upkeep(&self, building: &Building) -> Vec<Charge> {
        let id = building.id.as_str();
        let (cost, owner) = (building.maintenance, self.month.owner.as_ref());
        let company = building.nature == Nature::Company;
        let mut lines: Vec<Charge> = Vec::new();
        let mut add = |kind: &str, amount: i64, holder: Option<&str>, account: Option<&str>, flow: Option<String>| {
            if amount > 0 {
                lines.push(Charge { account_kind: account.map(str::to_owned), ..charge(kind, amount, holder, None, flow) });
            }
        };
        if building.nature == Nature::House {
            // Who bears it: the property company, the household that owns it, or the hamlet for a house it has taken back.
            let bearer = self.month.bearer_of(id);
            let Some((holder, account)) = &bearer else {
                add("subsidy_housing", cost, None, None, None);
                return lines;
            };
            let subsidy = scale(cost, &[self.month.house_subsidy_rate]);
            let flow = Some(format!("subsidy_housing:{id}"));
            let (holder, account) = (Some(holder.as_str()), Some(account.as_str()));
            add("maintenance", cost, holder, account, None);
            add("subsidy_housing_received", subsidy, holder, account, flow.clone());
            add("subsidy_housing", subsidy, None, None, flow);
            return lines;
        }

        let percent = if company { self.rates.company_upkeep_subsidy } else { self.rates.public_upkeep_subsidy };
        let subsidy = scale(cost, &[percent / 100.0]);
        let subsidy_flow = Some(format!("subsidy_companies:{id}"));
        if let Some(owner) = owner.filter(|_| building.nature != Nature::Road) {
            let rent = scale(cost, &[1.0 + owner.rent_margin]);
            let operator = company.then_some(id);
            let flow = Some(format!("rent:{id}"));
            let (holder, account) = (Some(owner.id.as_str()), Some(owner.business_account.as_str()));
            add("premises_rent_paid", rent, operator, None, flow.clone());
            add("premises_rent_received", rent, holder, account, flow);
            add("maintenance", cost, holder, account, None);
            if company {
                add("subsidy_companies_received", subsidy, Some(id), None, subsidy_flow.clone());
                add("subsidy_companies", subsidy, None, None, subsidy_flow);
            }
        } else if company {
            add("maintenance", cost, Some(id), None, None);
            add("subsidy_companies_received", subsidy, Some(id), None, subsidy_flow.clone());
            add("subsidy_companies", subsidy, None, None, subsidy_flow);
        } else {
            add("maintenance", cost - subsidy, None, None, None);
            add("subsidy_housing", subsidy, None, None, None);
        }
        lines
    }

    /// The charge a company could not pay, booked against what it owes, and the State's receivable when it is the creditor.
    fn payable(&mut self, date: Date, kind: &str, debtor: &str, creditor: Option<&str>, amount: i64, description: &str) -> Result<(), LedgerError> {
        let facts = self.payables.kinds.get(kind).ok_or_else(|| LedgerError::Catalog { what: format!("payables.{kind}") })?;
        let line_type = facts.payable.clone();
        let month = format!("{}:{}", self.month.delivered.year, self.month.delivered.month_index);
        let receivable = match kind {
            "corporate_tax" => Some("od_receivable_corporate_tax"),
            "contribution" => Some("od_receivable_contribution"),
            _ => None,
        };
        let city_flow = receivable.map(|_| self.flow_id(&format!("debt_due:{kind}:{debtor}")));
        let rent_flow = (kind == "premises_rent").then(|| self.flow_id(&format!("rent_due:{debtor}")));
        let request = Request {
            kind: line_type.clone(),
            amount,
            description: format!("[OD] {description}"),
            business_key: Some(format!("{line_type}:{}:{debtor}:{}:{month}", self.hamlet, creditor.unwrap_or("city"))),
            building_instance_id: Some(debtor.to_owned()),
            account_building_id: Some(debtor.to_owned()),
            counterparty: creditor.map(str::to_owned),
            transaction_id: rent_flow.or_else(|| city_flow.clone()),
            ..Request::default()
        };
        self.put(date, request)?;
        if let Some(receivable) = receivable {
            let request = Request {
                kind: receivable.to_owned(),
                amount,
                description: format!("[OD] {description} (créance de la ville)"),
                business_key: Some(format!("{receivable}:{}:{debtor}:{month}", self.hamlet)),
                building_instance_id: Some(debtor.to_owned()),
                counterparty: Some(debtor.to_owned()),
                transaction_id: city_flow,
                ..Request::default()
            };
            self.put(date, request)?;
        }
        Ok(())
    }

    /// The rent of premises the owner is owed and has not received.
    fn receivable(&mut self, owner: &Owner, debtor: &str, amount: i64, description: &str) -> Result<(), LedgerError> {
        let date = self.month.delivered;
        let request = Request {
            kind: "od_receivable_premises_rent".to_owned(),
            amount,
            description: format!("[OD] {description}"),
            business_key: Some(format!(
                "od_receivable_premises_rent:{}:{debtor}:{}:{}",
                self.hamlet, date.year, date.month_index
            )),
            building_instance_id: Some(debtor.to_owned()),
            account_building_id: Some(owner.id.clone()),
            account_kind: Some(owner.business_account.clone()),
            counterparty: Some(debtor.to_owned()),
            transaction_id: Some(self.flow_id(&format!("rent_due:{debtor}"))),
            ..Request::default()
        };
        self.put(self.month.written, request)?;
        Ok(())
    }

    /// A company's debt paid off, in whole or in part, and what its creditor receives.
    fn debt_payment(&mut self, debt: &Debt, amount: i64) -> Result<(), LedgerError> {
        let written = self.month.written;
        let settlement = self
            .payables
            .kinds
            .get(&debt.kind)
            .ok_or_else(|| LedgerError::Catalog { what: format!("payables.{}", debt.kind) })?
            .settlement
            .clone();
        let debtor = debt.debtor_id.as_str();
        let creditor = debt.creditor_id.as_deref();
        let creditor_key = creditor.unwrap_or("city");
        let flow = Some(format!("debt:{}:{debtor}:{creditor_key}", debt.kind));
        let pair = format!("{debtor}:{creditor_key}");
        let to = match creditor {
            Some(creditor) => format!(" → {}", self.name(creditor)?),
            None => String::new(),
        };
        let paid = Charge { account_kind: debt.account_kind.clone(), ..charge(&settlement, amount, Some(debtor), creditor, flow.clone()) };
        let description = format!("{} {}{to} - {}", label(&settlement), self.name(debtor)?, self.month.label);
        let key = self.key(&settlement, &pair);
        self.line(paid, written, key, description, debtor)?;

        let (kind, holder, account) = match debt.kind.as_str() {
            "wage" => ("household_wage", creditor, Some(PERSONAL_ACCOUNT.to_owned())),
            "contribution" => ("contribution_debt_received", None, None),
            "corporate_tax" => ("corporate_tax_debt_received", None, None),
            "premises_rent" => {
                let account = self.month.owner.as_ref().map(|owner| owner.business_account.clone());
                ("premises_rent_debt_received", creditor, account)
            }
            other => return Err(LedgerError::Catalog { what: format!("receipt for a debt of kind {other}") }),
        };
        let received = Charge { account_kind: account, ..charge(kind, amount, holder, Some(debtor), flow) };
        let description = format!("{} de {} - {}", label(kind), self.name(debtor)?, self.month.label);
        let key = self.key(kind, &pair);
        self.line(received, written, key, description, debtor)?;
        Ok(())
    }
}

/// A company's payroll of the month.
#[derive(Debug, Clone, Default)]
struct Payroll {
    wages: i64,
    workers: u32,
    /// What each house's workers earn, in the order they come.
    by_house: Vec<(String, i64)>,
    /// Trades that are not paid the same.
    mixed: bool,
}

/// Those of the assigned who work.
fn at_work(assigned: &[(String, u32)], away: &[(String, u32)]) -> Vec<(String, u32)> {
    let away_of = |house: &str| away.iter().find(|(id, _)| id == house).map_or(0, |(_, workers)| *workers);
    assigned.iter().map(|(house, workers)| (house.clone(), workers.saturating_sub(away_of(house)))).collect()
}

/// The payroll of the crews of a company, each paid its own wage.
fn payroll_of(crews: &[(f64, Vec<(String, u32)>)]) -> Payroll {
    let mut payroll = Payroll::default();
    let mut rates = BTreeSet::new();
    for (wage, sources) in crews {
        let workers: u32 = sources.iter().map(|(_, workers)| workers).sum();
        if workers == 0 {
            continue;
        }
        let wages = to_centimes(f64::from(workers) * to_centimes(*wage) as f64 / 100.0);
        rates.insert(to_centimes(*wage));
        payroll.wages += wages;
        payroll.workers += workers;
        for (house, amount) in pay::split_wages(wages, sources) {
            match payroll.by_house.iter_mut().find(|(id, _)| id == house) {
                Some((_, earned)) => *earned += amount,
                None => payroll.by_house.push((house.to_owned(), amount)),
            }
        }
    }
    payroll.mixed = rates.len() > 1;
    payroll
}

struct Bill<'m> {
    flow: &'m ServiceFlow,
    ttc: i64,
    ht: i64,
    vat: i64,
    subsidy: i64,
}

/// What the city pays a house, apart from wages.
#[derive(Default)]
struct Public {
    unemployed: u32,
    benefit: i64,
    allowance: i64,
    stipend: i64,
}

/// The sources of the houses that stand.
fn standing_sources(sources: &[(String, u32)], standing: &BTreeSet<&str>) -> Vec<(String, u32)> {
    sources.iter().filter(|(house, _)| standing.contains(house.as_str())).cloned().collect()
}

/// Settles one delivered month of the hamlet's chain.
pub fn settle_producer_charges(
    journal: &mut Journal,
    chart: &Chart,
    payables: &Payables,
    rates: &Rates,
    hamlet: &str,
    month: &Month,
    treasurer: &mut dyn Treasurer,
) -> Result<Settlement, LedgerError> {
    let standing: BTreeSet<&str> = month.buildings.iter().map(|building| building.id.as_str()).collect();
    let names = month.buildings.iter().map(|building| (building.id.as_str(), building.name.as_str())).collect();
    let mut run =
        Run { journal, chart, payables, rates, hamlet, month, names, refused: BTreeSet::new(), settlement: Settlement::default() };
    let written = month.written;

    // Who sends whom: the assigned, and the ones who work (the absent are not paid).
    let assigned: Vec<Vec<(String, u32)>> = month.buildings.iter().map(|building| standing_sources(&building.assigned, &standing)).collect();
    let absent: Vec<Vec<(String, u32)>> = month.buildings.iter().map(|building| standing_sources(&building.absent, &standing)).collect();
    let working: Vec<Vec<(String, u32)>> = assigned
        .iter()
        .zip(&absent)
        .map(|(sources, away)| at_work(sources, away))
        .collect();

    let pairs: Vec<&GoodsPair> = month
        .pairs
        .iter()
        .filter(|pair| standing.contains(pair.seller.as_str()) && pair.buyer.as_deref().is_none_or(|buyer| standing.contains(buyer)))
        .collect();

    let mut bills: Vec<Bill<'_>> = Vec::new();
    for flow in &month.services {
        if flow.units == 0 || !standing.contains(flow.building.as_str()) || !standing.contains(flow.house.as_str()) {
            continue;
        }
        let percent_of = |table: &BTreeMap<String, f64>, what: &str| {
            table.get(&flow.service).copied().ok_or_else(|| LedgerError::Catalog { what: format!("{what} for {}", flow.service) })
        };
        let gross = to_centimes(f64::from(flow.units) * flow.unit_price);
        let subsidy = scale(gross, &[percent_of(&month.subsidies, "subsidy")? / 100.0]);
        let ht = gross - subsidy;
        let vat = scale(ht, &[percent_of(&month.vat_rates, "VAT rate")? / 100.0]);
        bills.push(Bill { flow, ttc: ht + vat, ht, vat, subsidy });
    }
    let personal = |journal: &Journal, house: &str| cash_of(journal, hamlet, &format!("{house}/{PERSONAL_ACCOUNT}"));
    // Read before any line of the month.
    let funds: BTreeMap<&str, i64> = bills.iter().map(|bill| (bill.flow.house.as_str(), personal(run.journal, &bill.flow.house))).collect();

    let households = &month.households;
    let house_ids: BTreeSet<&str> = households.iter().map(|household| household.id.as_str()).collect();
    let public_pay = month.public_pay;
    let mut public: BTreeMap<&str, Public> = BTreeMap::new();
    for household in households {
        let workers: u32 = assigned.iter().flatten().filter(|(house, _)| *house == household.id).map(|(_, workers)| workers).sum();
        let unemployed = (household.pop - household.invalid).saturating_sub(workers);
        let entry = public.entry(&household.id).or_default();
        entry.unemployed = unemployed;
        entry.benefit = scale(to_centimes(f64::from(unemployed) * public_pay.benefit_base), &[public_pay.unemployment_rate]);
        entry.stipend = to_centimes(f64::from(household.salaried) * public_pay.stipend);
    }

    // The wages the sick miss, in euros, in the order the buildings give them; then the base of the invalid.
    let mut missed: Vec<(String, f64)> = Vec::new();
    let add_missed = |missed: &mut Vec<(String, f64)>, house: &str, amount: f64| match missed.iter_mut().find(|(id, _)| id == house) {
        Some((_, sum)) => *sum += amount,
        None => missed.push((house.to_owned(), amount)),
    };
    let someone_away = absent.iter().any(|sources| !sources.is_empty());
    if someone_away {
        for building in &month.buildings {
            if building.nature != Nature::Company {
                continue;
            }
            let wage = building.wage.ok_or_else(|| LedgerError::Catalog { what: format!("wage for {}", building.id) })?;
            let sick = if building.crews.is_empty() {
                vec![(wage, &building.sick_absent)]
            } else {
                building.crews.iter().map(|crew| (crew.wage, &crew.absent)).collect()
            };
            for (wage, away) in sick {
                for (house, workers) in standing_sources(away, &standing) {
                    add_missed(&mut missed, &house, f64::from(workers) * to_centimes(wage) as f64 / 100.0);
                }
            }
        }
    }
    let invalid: Vec<(&str, f64)> = households
        .iter()
        .filter(|household| household.invalid > 0)
        .map(|household| (household.id.as_str(), f64::from(household.invalid) * public_pay.benefit_base))
        .collect();
    let missed_sick: BTreeMap<String, f64> = missed.iter().cloned().collect();
    for (house, base) in &invalid {
        add_missed(&mut missed, house, *base);
    }
    if public_pay.social_security_covers {
        for (house, _) in &missed {
            let sick = missed_sick.get(house).copied().unwrap_or(0.0);
            let base = invalid.iter().find(|(id, _)| id == house).map_or(0.0, |(_, base)| *base);
            let points = |rate: f64| i128::from(round_half_up(rate * 10_000.0));
            let allowance = round_quotient(
                i128::from(to_centimes(sick)) * points(rates.sickness_indemnity) * points(1.0 - rates.sickness_waiting)
                    + i128::from(to_centimes(base)) * points(rates.invalidity_pension) * 10_000,
                100_000_000,
            );
            if allowance > 0 {
                public.entry(house_ids.get(house.as_str()).copied().ok_or_else(|| LedgerError::Catalog { what: format!("household {house}") })?).or_default().allowance = allowance;
            }
        }
    }

    // Which bills are paid and what each company pays: the wages depend on nothing sold, the bills on the wages.
    let payrolls: Vec<Payroll> = month
        .buildings
        .iter()
        .zip(&working)
        .map(|(building, sources)| {
            if building.nature != Nature::Company {
                return Ok(Payroll::default());
            }
            if !building.crews.is_empty() {
                let present = |crew: &PaidCrew| at_work(&standing_sources(&crew.assigned, &standing), &standing_sources(&crew.absent, &standing));
                return Ok(payroll_of(&building.crews.iter().map(|crew| (crew.wage, present(crew))).collect::<Vec<_>>()));
            }
            match building.wage {
                Some(wage) => Ok(payroll_of(&[(wage, sources.clone())])),
                None if sources.iter().any(|(_, workers)| *workers > 0) => Err(LedgerError::Catalog { what: format!("wage for {}", building.id) }),
                None => Ok(Payroll::default()),
            }
        })
        .collect::<Result<_, _>>()?;
    let mut received: BTreeMap<&str, i64> = BTreeMap::new();
    for payroll in &payrolls {
        for (house, amount) in &payroll.by_house {
            *received.entry(house).or_default() += amount;
        }
    }
    let mut gross: BTreeMap<&str, i64> = public
        .iter()
        .map(|(house, pay)| (*house, pay.benefit + pay.allowance + pay.stipend))
        .filter(|(_, amount)| *amount > 0)
        .collect();
    for (house, wages) in &received {
        *gross.entry(house).or_default() += wages - scale(*wages, &[public_pay.employee_rate]);
    }
    let credit: BTreeMap<&str, i64> =
        gross.iter().map(|(house, amount)| (*house, amount - pay::income_tax(*amount, month.bands))).collect();
    let billed: Vec<(&str, i64)> = bills.iter().map(|bill| (bill.flow.house.as_str(), bill.ttc)).collect();
    let payable = pay::payable_bills(&billed, |house| funds.get(house).copied().unwrap_or(0) + credit.get(house).copied().unwrap_or(0));

    // What each pay keeps back.
    let mut slots: Vec<Slot> = Vec::new();
    for (building, payroll) in month.buildings.iter().zip(&payrolls) {
        for (house, amount) in &payroll.by_house {
            slots.push(Slot { key: format!("wage|{}|{house}", building.id), house_id: house.clone(), wage: true, gross: *amount });
        }
    }
    for (house, pay) in &public {
        for (kind, amount) in [("benefit", pay.benefit), ("sickness", pay.allowance), ("stipend", pay.stipend)] {
            if amount > 0 {
                slots.push(Slot { key: format!("{kind}|{house}"), house_id: (*house).to_owned(), wage: false, gross: amount });
            }
        }
    }
    let withholding = pay::plan_withholding(&slots, public_pay.employee_rate, month.bands);
    let withheld = |key: &str| withholding.get(key).copied().unwrap_or_default();

    // What the State pays the households.
    for household in households {
        let house = household.id.as_str();
        let name = run.name(house)?;
        let Some(pay) = public.get(house) else {
            continue;
        };
        let flows = [
            (
                "unemployment_benefit", "household_benefit", "benefit", pay.benefit,
                format!("{} : {} chôm. pour {name} - {}", label("unemployment_benefit"), pay.unemployed, month.label),
            ),
            (
                "sickness_benefit", "household_sickness_benefit", "sickness", pay.allowance,
                format!("{} pour {name} - {}", label("sickness_benefit"), month.label),
            ),
            (
                "salary", "public_wage", "stipend", pay.stipend,
                format!("{} : {} fondateur(s) pour {name} - {}", label("salary"), household.salaried, month.label),
            ),
        ];
        for (state_kind, house_kind, word, amount, description) in flows {
            if amount <= 0 {
                continue;
            }
            let flow = format!("{word}:{house}");
            let key = run.key(state_kind, house);
            run.settle(charge(state_kind, amount, None, Some(house), Some(flow.clone())), written, key, description, house)?;
            run.payslip(Payslip {
                kind: house_kind,
                house,
                gross: amount,
                withheld: withheld(&format!("{word}|{house}")),
                payer: None,
                flow,
                key: format!("{house}:{word}"),
                description: format!("{} - {}", label(house_kind), month.label),
            })?;
        }
    }

    let types: BTreeMap<&str, &Building> = month.buildings.iter().map(|building| (building.id.as_str(), building)).collect();
    // The account of a house's goods: the enterprise that sells them.
    let selling = |id: &str| -> Result<Option<String>, LedgerError> {
        if !house_ids.contains(id) {
            return Ok(None);
        }
        types
            .get(id)
            .and_then(|building| building.enterprises.iter().find(|enterprise| enterprise.sells))
            .map(|enterprise| Some(enterprise.account()))
            .ok_or_else(|| LedgerError::Catalog { what: format!("selling enterprise for the house {id}") })
    };

    for pair in &pairs {
        if pair.amount <= 0 {
            continue;
        }
        let buyer = pair.buyer.as_deref();
        let flow = format!("trade:{}:{}:{}", pair.seller, buyer.unwrap_or("null"), pair.good);
        let mut sides = vec![("producer_revenue", pair.seller.as_str(), buyer, buyer.map(|_| flow.clone()))];
        if let Some(buyer) = buyer {
            sides.push(("producer_purchase", buyer, Some(pair.seller.as_str()), Some(flow.clone())));
        }
        for (kind, holder, counterparty, flow) in sides {
            let line = Charge {
                account_kind: selling(holder)?,
                resource: Some(pair.good.clone()),
                ..charge(kind, pair.amount, Some(holder), counterparty, flow)
            };
            let with = match counterparty {
                Some(counterparty) => format!(" avec {}", run.name(counterparty)?),
                None => String::new(),
            };
            let description = format!("{} {} : {}{with} - {}", label(kind), pair.label, run.name(holder)?, month.label);
            let key = format!("{}:{}", run.trade_key(kind, holder, counterparty), pair.good);
            run.settle(line, written, key, description, holder)?;
        }
    }

    // The bills paid are sales; the others cut the house off.
    let mut subsidies: BTreeMap<&str, i64> = BTreeMap::new();
    for (bill, paid) in bills.iter().zip(&payable) {
        let ServiceFlow { building, house, service, .. } = bill.flow;
        if !paid {
            run.settlement.cut_offs.push((house.clone(), service.clone()));
            continue;
        }
        for line in run.service_sale(building, house, service, bill.ttc, bill.ht, bill.vat) {
            let counterparty = line.counterparty.clone().unwrap_or_default();
            let holder = line.holder.clone();
            let about = holder.clone().unwrap_or_else(|| counterparty.clone());
            let key = run.service_key(&line.kind, holder.as_deref().unwrap_or("city"), &counterparty, service);
            let description =
                format!("{} {} : {} avec {} - {}", label(&line.kind), bill.flow.label, run.name(building)?, run.name(house)?, month.label);
            run.settle(line, written, key, description, &about)?;
        }
        *subsidies.entry(building.as_str()).or_default() += bill.subsidy;
    }

    let debts: OpenDebts = payables.open(run.journal.lines())?;
    for (index, building) in month.buildings.iter().enumerate() {
        let id = building.id.as_str();
        let company = building.nature == Nature::Company;
        let subsidy = subsidies.get(id).copied().unwrap_or(0);
        let mut aid = Vec::new();
        if subsidy > 0 {
            let flow = Some(format!("service_subsidy:{id}"));
            aid.push(charge("service_subsidy", subsidy, None, Some(id), flow.clone()));
            aid.push(charge("service_subsidy_received", subsidy, Some(id), None, flow));
        }
        for line in state_first(aid) {
            let description = format!("{} {} - {}", label(&line.kind), run.name(id)?, month.label);
            let key = run.key(&line.kind, id);
            run.settle(line, written, key, description, id)?;
        }

        let (rent_lines, upkeep): (Vec<Charge>, Vec<Charge>) = run
            .upkeep(building)
            .into_iter()
            .partition(|line| company && (line.kind == "premises_rent_paid" || line.kind == "premises_rent_received"));
        let bearer = if house_ids.contains(id) { month.bearer_of(id) } else { month.owner.as_ref().map(|owner| (owner.id.clone(), owner.business_account.clone())) };
        let ownerless = match (&bearer, &month.owner) {
            (None, None) if !company && house_ids.contains(id) => " (sans propriétaire : à la charge du hameau)",
            (None, Some(_)) => " (maison de la ville)",
            _ => "",
        };
        // The owner's upkeep comes last, out of what it was paid: the rent of a building the city runs, or its own money for a house. What is not paid is not done.
        let rented = upkeep.iter().any(|line| line.kind == "premises_rent_paid");
        let (mut kept, others): (Vec<Charge>, Vec<Charge>) =
            upkeep.into_iter().partition(|line| line.kind == "maintenance" && line.holder.is_some());
        let kept = kept.pop();
        let mut state_paid = true;
        for line in state_first(others) {
            let state = line.holder.is_none();
            let paid = run.upkeep_line(line, id, ownerless)?;
            state_paid &= paid || !state;
        }

        let mut left = 0;
        if company {
            left = settle_company(&mut run, building, &payrolls[index], &rent_lines, kept, &debts, &withholding, treasurer)?;
        } else {
            let affordable = match (&kept, &bearer) {
                (Some(line), Some((holder, account))) if !rented => {
                    cash_of(run.journal, hamlet, &format!("{holder}/{account}")) >= line.amount
                }
                _ => state_paid,
            };
            if !affordable {
                run.neglect(id);
            } else if let Some(line) = kept {
                run.upkeep_line(line, id, ownerless)?;
            }
        }

        let year = month.delivered.year;
        let closing = u32::from(month.delivered.month_index) == MONTHS_PER_YEAR - 1;
        if closing && company {
            let (result, taxed) = treasurer.company_year(run.journal, id, None, year)?;
            let owed = if result > 0 { scale(result, &[month.corporate_tax_rate]) } else { 0 };
            let due = (owed - taxed).max(0);
            let rank = payables.kinds.get("corporate_tax").ok_or_else(|| LedgerError::Catalog { what: "payables.corporate_tax".to_owned() })?.rank;
            let plan = plan_company_payments(left, &[], &[Claim { id: "tax".to_owned(), rank, amount: due }]);
            let paid = plan.charge_paid.get("tax").copied().unwrap_or(0);
            if paid > 0 {
                let flow = Some(format!("corporate_tax:{id}"));
                let lines = [
                    charge("corporate_tax", paid, Some(id), None, flow.clone()),
                    charge("corporate_tax_revenue", paid, None, None, flow),
                ];
                for line in lines {
                    let description = format!("{} {} - {}", label(&line.kind), run.name(id)?, month.label);
                    let key = run.key(&line.kind, id);
                    run.settle(line, month.delivered, key, description, id)?;
                }
            }
            if due > paid {
                let description = format!("{} {} non payé - {}", label("corporate_tax"), run.name(id)?, month.label);
                run.payable(month.delivered, "corporate_tax", id, None, due - paid, &description)?;
            }
        }

        if closing && house_ids.contains(id) {
            for enterprise in &building.enterprises {
                let account = enterprise.account();
                let (result, _) = treasurer.company_year(run.journal, id, Some(&account), year)?;
                let cash = if result > 0 { cash_of(run.journal, hamlet, &format!("{id}/{account}")) } else { 0 };
                let tax_rate = if enterprise.taxed { month.corporate_tax_rate } else { 0.0 };
                let sharing = pay::share_result(result, cash, enterprise.workers_share, enterprise.associates_share, tax_rate);
                share_lines(&mut run, id, enterprise, sharing)?;
            }
        }
    }

    // What spoilage cost, for the player: it moves no money.
    for (building, units, lost) in &month.spoilage {
        if *lost <= 0 || !standing.contains(building.as_str()) {
            continue;
        }
        let line = Charge { account_kind: selling(building)?, ..charge("info_goods_spoiled", *lost, Some(building), None, None) };
        let s = if *units > 1 { "s" } else { "" };
        let description =
            format!("[Informatif] Avarie {} : {units} unité{s} jetée{s}, manque à gagner - {}", run.name(building)?, month.label);
        let key = run.key("info_goods_spoiled", building);
        run.settle(line, written, key, description, building)?;
    }

    if u32::from(month.delivered.month_index) == MONTHS_PER_YEAR - 1 {
        regularise_income_tax(&mut run, treasurer)?;
    }

    settle_insurance(&mut run, &assigned, &slots, &withholding, &missed)?;
    Ok(run.settlement)
}

/// The month of one company's charges, paid as far as its money goes: the upkeep of its premises first (its rent to the owner, who keeps them up, or its own
/// upkeep when no owner stands), then its old debts and the rest. Returns what it holds once all is paid.
#[allow(clippy::too_many_arguments)]
fn settle_company(
    run: &mut Run<'_>,
    building: &Building,
    payroll: &Payroll,
    rent_lines: &[Charge],
    upkeep: Option<Charge>,
    debts: &OpenDebts,
    withholding: &BTreeMap<String, Withheld>,
    treasurer: &mut dyn Treasurer,
) -> Result<i64, LedgerError> {
    let month = run.month;
    let (written, id) = (month.written, building.id.as_str());
    let wages: Vec<(&str, i64)> = payroll.by_house.iter().filter(|(_, amount)| *amount > 0).map(|(house, amount)| (house.as_str(), *amount)).collect();
    let employer = scale(payroll.wages, &[month.public_pay.employer_rate]);
    let rank = |kind: &str| {
        run.payables.kinds.get(kind).map(|facts| facts.rank).ok_or_else(|| LedgerError::Catalog { what: format!("payables.{kind}") })
    };

    let mut charges = Vec::new();
    for (house, amount) in &wages {
        charges.push(Claim { id: format!("wage|{house}"), rank: rank("wage")?, amount: *amount });
    }
    if employer > 0 {
        charges.push(Claim { id: "contribution".to_owned(), rank: rank("contribution")?, amount: employer });
    }
    // A debt of rent is payable only while the owner it is owed to stands.
    let owner = month.owner.as_ref();
    let mut owed: Vec<(Claim, &Debt)> = Vec::new();
    for debt in debts {
        let payable = debt.kind != "premises_rent" || owner.map(|owner| owner.id.as_str()) == debt.creditor_id.as_deref();
        if debt.debtor_id == id && debt.account_kind.is_none() && payable {
            let claim = Claim {
                id: format!("{}|{}", debt.kind, debt.creditor_id.as_deref().unwrap_or("")),
                rank: rank(&debt.kind)?,
                amount: debt.centimes,
            };
            owed.push((claim, debt));
        }
    }
    let claims: Vec<Claim> = owed.iter().map(|(claim, _)| claim.clone()).collect();

    let mut cash = cash_of(run.journal, run.hamlet, id);
    // Short of cash, it asks the bank before anything becomes a debt.
    let rent_due = rent_lines.first().map_or(0, |rent| rent.amount);
    let own_upkeep = upkeep.as_ref().filter(|line| line.holder.as_deref() == Some(id)).map_or(0, |line| line.amount);
    let due: i64 = claims.iter().chain(&charges).map(|claim| claim.amount).sum::<i64>() + rent_due + own_upkeep;
    if due > cash {
        cash += treasurer.borrow(run.journal, id, due - cash)?;
    }
    let rent_paid = cash.max(0).min(rent_due);
    cash -= rent_paid;
    // The owner keeps up what it is paid for; with no owner, the company keeps up what it can afford.
    let kept_up = rent_paid == rent_due && cash >= own_upkeep;
    if kept_up {
        cash -= own_upkeep;
    } else {
        run.neglect(id);
    }
    let plan = plan_company_payments(cash, &claims, &charges);

    for (claim, debt) in &owed {
        let paid = plan.debt_paid.get(&claim.id).copied().unwrap_or(0);
        if paid > 0 {
            run.debt_payment(debt, paid)?;
        }
    }

    let paid_of = |charge: &str| plan.charge_paid.get(charge).copied().unwrap_or(0);
    let unpaid_of = |charge: &str| plan.charge_unpaid.get(charge).copied().unwrap_or(0);
    for (house, amount) in &wages {
        let claim = format!("wage|{house}");
        let paid = paid_of(&claim);
        let flow = format!("wage:{id}:{house}");
        if paid > 0 {
            let per_worker = to_centimes(payroll.wages as f64 / 100.0 / f64::from(payroll.workers));
            let description = format!(
                "{} {} → {} ({} ouvriers à {:.2} €{}) - {}",
                label("producer_wage"),
                run.name(id)?,
                run.name(house)?,
                payroll.workers,
                per_worker as f64 / 100.0,
                if payroll.mixed { " en moyenne" } else { "" },
                month.label
            );
            let key = run.trade_key("producer_wage", id, Some(house));
            run.settle(charge("producer_wage", paid, Some(id), Some(house), Some(flow.clone())), written, key, description, id)?;
            // Withheld in proportion when only a part of the pay can be paid.
            let planned = withholding.get(&format!("wage|{id}|{house}")).copied().unwrap_or_default();
            let share = |kept: i64| {
                if paid == *amount { kept } else { round_half_up(kept as f64 * paid as f64 / *amount as f64) }
            };
            let description = format!("{} de {} - {}", label("household_wage"), run.name(id)?, month.label);
            run.payslip(Payslip {
                kind: "household_wage",
                house,
                gross: paid,
                withheld: Withheld { contribution: share(planned.contribution), tax: share(planned.tax) },
                payer: Some(id),
                flow,
                key: format!("{id}:{house}"),
                description,
            })?;
        }
        let unpaid = unpaid_of(&claim);
        if unpaid > 0 {
            let description =
                format!("{} {} → {} non payés - {}", label("producer_wage"), run.name(id)?, run.name(house)?, month.label);
            run.payable(written, "wage", id, Some(house), unpaid, &description)?;
        }
    }
    if employer > 0 {
        let paid = paid_of("contribution");
        if paid > 0 {
            let flow = Some(format!("employer_contribution:{id}"));
            let lines = [
                (charge("employer_contribution", paid, Some(id), None, flow.clone()), format!("{} {}", label("employer_contribution"), run.name(id)?)),
                (charge("social_contribution", paid, None, Some(id), flow), format!("{} de {}", label("social_contribution"), run.name(id)?)),
            ];
            for (line, words) in lines {
                let key = run.key(&line.kind, id);
                run.settle(line, written, key, format!("{words} - {}", month.label), id)?;
            }
        }
        let unpaid = unpaid_of("contribution");
        if unpaid > 0 {
            let description = format!("{} {} non payées - {}", label("employer_contribution"), run.name(id)?, month.label);
            run.payable(written, "contribution", id, None, unpaid, &description)?;
        }
    }
    if let [rent, received] = rent_lines {
        let paid = rent_paid;
        if paid > 0 {
            for line in [rent, received] {
                let description = format!("{} {} - {}", label(&line.kind), run.name(id)?, month.label);
                let key = run.key(&line.kind, id);
                run.settle(Charge { amount: paid, ..line.clone() }, written, key, description, id)?;
            }
        }
        let unpaid = rent_due - rent_paid;
        if unpaid > 0 {
            let owner = owner.ok_or_else(|| LedgerError::Catalog { what: "owner of the premises".to_owned() })?;
            let words = format!("{} {}", label("premises_rent_paid"), run.name(id)?);
            run.payable(written, "premises_rent", id, Some(&owner.id), unpaid, &format!("{words} non payé - {}", month.label))?;
            run.receivable(owner, id, unpaid, &format!("{words} à encaisser - {}", month.label))?;
        }
    }
    if kept_up && let Some(line) = upkeep {
        run.upkeep_line(line, id, "")?;
    }
    Ok(plan.left)
}

/// The lines of an enterprise's sharing, dated in the year shared.
fn share_lines(run: &mut Run<'_>, house: &str, enterprise: &Enterprise, sharing: pay::Sharing) -> Result<(), LedgerError> {
    let month = run.month;
    let account = enterprise.account();
    let flow = |what: &str| Some(format!("{what}:{house}:{account}"));
    let side = |kind: &str, amount, holder, counterparty, kind_of_account: Option<&str>, flow| {
        Charge { account_kind: kind_of_account.map(str::to_owned), ..charge(kind, amount, holder, counterparty, flow) }
    };
    let mut lines: Vec<(Charge, String)> = Vec::new();
    if sharing.participation > 0 {
        let words = enterprise
            .participation
            .as_ref()
            .ok_or_else(|| LedgerError::Catalog { what: format!("participation words for {}", enterprise.id) })?;
        lines.push((side("enterprise_participation", sharing.participation, Some(house), Some(house), Some(&account), flow("participation")), words.paid.clone()));
        lines.push((side("household_participation", sharing.participation, Some(house), Some(house), Some(PERSONAL_ACCOUNT), flow("participation")), words.received.clone()));
    }
    if sharing.corporate_tax > 0 {
        lines.push((side("corporate_tax", sharing.corporate_tax, Some(house), None, Some(&account), flow("corporate_tax")), label("corporate_tax").to_owned()));
        lines.push((side("corporate_tax_revenue", sharing.corporate_tax, None, Some(house), None, flow("corporate_tax")), label("corporate_tax_revenue").to_owned()));
    }
    if sharing.dividend > 0 {
        lines.push((side("enterprise_dividend", sharing.dividend, Some(house), Some(house), Some(&account), flow("dividend")), enterprise.dividend.paid.clone()));
        lines.push((side("household_dividend", sharing.dividend, Some(house), Some(house), Some(PERSONAL_ACCOUNT), flow("dividend")), enterprise.dividend.received.clone()));
    }
    for (line, words) in lines {
        let description = format!("{words} {} · {} - {}", run.name(house)?, enterprise.label, month.label);
        let key = run.key(&line.kind, &format!("{house}:{}", enterprise.id));
        run.settle(line, month.delivered, key, description, house)?;
    }
    Ok(())
}

/// The year closes: each household's income tax is computed again on the whole year, and the difference charged or given back.
fn regularise_income_tax(run: &mut Run<'_>, treasurer: &mut dyn Treasurer) -> Result<(), LedgerError> {
    let month = run.month;
    let year = month.delivered.year;
    let months = f64::from(MONTHS_PER_YEAR);
    let bands = Bands { threshold1: month.bands.threshold1 * months, threshold2: month.bands.threshold2 * months, ..month.bands };
    for household in &month.households {
        let house = household.id.as_str();
        let (income, withheld) = treasurer.household_year(run.journal, house, year);
        let balance = pay::income_tax(income, bands) - withheld;
        if balance == 0 {
            continue;
        }
        let (house_kind, city_kind) =
            if balance < 0 { ("income_tax_refund", "payroll_tax_refund") } else { ("income_tax", "payroll_tax") };
        let amount = balance.abs();
        let flow = Some(format!("income_tax_annual:{house}"));
        let about = format!("du foyer {} - régularisation {year}", run.name(house)?);
        // The State's first: a refund it cannot pay is not received.
        let lines = [
            charge(city_kind, amount, None, Some(house), flow.clone()),
            in_account(charge(house_kind, amount, Some(house), None, flow), PERSONAL_ACCOUNT),
        ];
        for line in lines {
            let description = format!("{} {about}", label(&line.kind));
            let key = run.key(&line.kind, &format!("{house}:annual"));
            run.settle(line, month.delivered, key, description, house)?;
        }
    }
    Ok(())
}

/// Each household's months paid to each company, read from its premiums.
fn premiums_paid<'l>(lines: impl IntoIterator<Item = &'l Line>, service: &str) -> Result<BTreeMap<String, Premiums>, LedgerError> {
    let mut paid: BTreeMap<String, Premiums> = BTreeMap::new();
    for line in lines {
        if line.kind != "service_purchase" || line.resource.as_deref() != Some(service) {
            continue;
        }
        let (Some(account), Some(company), Some(month)) = (line.account_key(), line.counterparty.as_deref(), line.month) else {
            return Err(LedgerError::NotRecorded { kind: line.kind.clone(), description: format!("a premium with no company or month: {}", line.description) });
        };
        let house = account.split_once('/').map_or(account, |(house, _)| house);
        // Written the month after the one it pays for.
        let key = i64::from(line.year()) * i64::from(MONTHS_PER_YEAR) + i64::from(month) - 2;
        let companies = paid.entry(house.to_owned()).or_default();
        match companies.iter_mut().find(|(id, _)| id == company) {
            Some((_, months)) => {
                months.insert(key);
            }
            None => companies.push((company.to_owned(), BTreeSet::from([key]))),
        }
    }
    Ok(paid)
}

/// The insurance companies pay what they owe their members, then are paid their premiums.
fn settle_insurance(
    run: &mut Run<'_>,
    assigned: &[Vec<(String, u32)>],
    slots: &[Slot],
    withholding: &BTreeMap<String, Withheld>,
    missed: &[(String, f64)],
) -> Result<(), LedgerError> {
    let (month, rates, written) = (run.month, run.rates, run.month.written);
    let companies: Vec<(&Building, f64, &Vec<(String, u32)>)> = month
        .buildings
        .iter()
        .zip(assigned)
        .filter_map(|(building, sources)| building.premium_rate.map(|rate| (building, rate, sources)))
        .collect();
    if companies.is_empty() {
        return Ok(());
    }
    let standing: BTreeSet<&str> = companies.iter().map(|(company, ..)| company.id.as_str()).collect();
    let month_key = i64::from(month.delivered.year) * i64::from(MONTHS_PER_YEAR) + i64::from(month.delivered.month_index);
    let paid = premiums_paid(run.journal.lines(), &rates.insurance_service)?;
    // The law holds while a company is staffed and not in default.
    let until = (written.year, written.month_index + 1);
    let working = companies.iter().any(|(company, _, sources)| {
        sources.iter().any(|(_, workers)| *workers > 0)
            && difficulty_months(run.payables, run.journal.lines(), &company.id, until) < rates.insolvency_grace
    });
    let law = month.public_pay.insurance_mandatory && working;

    if !missed.is_empty() && !month.public_pay.social_security_covers {
        let mut claims: Vec<(String, Vec<(&str, i64)>)> = Vec::new();
        for (house, wages) in missed {
            let member = pay::membership(paid.get(house), month_key, rates.insurance_waiting, &standing);
            let amount = scale(to_centimes(*wages), &[rates.insurance_indemnity]);
            let Some((company, true)) = member.filter(|_| amount > 0) else {
                continue;
            };
            match claims.iter_mut().find(|(id, _)| id == company) {
                Some((_, list)) => list.push((house, amount)),
                None => claims.push((company.to_owned(), vec![(house, amount)])),
            }
        }
        for (company, list) in claims {
            let reserve = cash_of(run.journal, run.hamlet, &company);
            let amounts = pay::claims_paid(&list.iter().map(|(_, amount)| *amount).collect::<Vec<_>>(), reserve);
            for ((house, _), amount) in list.iter().zip(amounts) {
                if amount <= 0 {
                    continue;
                }
                let flow = Some(format!("insurance_benefit:{company}:{house}"));
                let description = format!("{} indemnise {} - {}", run.name(&company)?, run.name(house)?, month.label);
                let benefit = charge("insurance_benefit", amount, Some(&company), Some(house), flow.clone());
                let key = run.service_key("insurance_benefit", &company, house, &rates.insurance_service);
                run.settle(benefit, written, key, format!("{} : {description}", label("insurance_benefit")), &company)?;
                let received = in_account(charge("household_insurance_benefit", amount, Some(house), Some(&company), flow), PERSONAL_ACCOUNT);
                let key = run.service_key("household_insurance_benefit", house, &company, &rates.insurance_service);
                run.settle(received, written, key, format!("{} : {description}", label("household_insurance_benefit")), house)?;
            }
        }
    }

    // The premiums: a share of the net wages, to the company the household is in, or the one that holds the most per member.
    let mut net: BTreeMap<&str, i64> = BTreeMap::new();
    for slot in slots.iter().filter(|slot| slot.wage) {
        let kept = withholding.get(&slot.key).copied().unwrap_or_default();
        *net.entry(&slot.house_id).or_default() += slot.gross - kept.contribution - kept.tax;
    }
    let member_of = |house: &str| pay::membership(paid.get(house), month_key, 0, &standing).map(|(company, _)| company.to_owned());
    let mut members: BTreeMap<String, u32> = BTreeMap::new();
    for household in &month.households {
        if let Some(company) = member_of(&household.id) {
            *members.entry(company).or_default() += 1;
        }
    }
    let reserves: BTreeMap<&str, i64> =
        companies.iter().map(|(company, ..)| (company.id.as_str(), cash_of(run.journal, run.hamlet, &company.id))).collect();
    for household in &month.households {
        let house = household.id.as_str();
        let wages = net.get(house).copied().unwrap_or(0);
        if wages <= 0 {
            continue;
        }
        let current = member_of(house);
        let company = match &current {
            Some(company) => company.clone(),
            None => pay::company_to_join(companies.iter().map(|(company, ..)| {
                let id = company.id.as_str();
                (id, reserves.get(id).copied().unwrap_or(0), members.get(id).copied().unwrap_or(0))
            }))
            .ok_or_else(|| LedgerError::Catalog { what: "insurance company to join".to_owned() })?
            .to_owned(),
        };
        let rate = companies.iter().find(|(building, ..)| building.id == company).map(|(_, rate, _)| *rate);
        let rate = rate.ok_or_else(|| LedgerError::Catalog { what: format!("premium rate of {company}") })?;
        let premium = scale(wages, &[rate]);
        let cash = cash_of(run.journal, run.hamlet, &format!("{house}/{PERSONAL_ACCOUNT}"));
        if premium <= 0 || cash < premium {
            continue;
        }
        // Not compulsory: it keeps a buffer beyond the premium or goes without.
        if !law && ((cash - premium) as f64) < wages as f64 * rates.insurance_buffer {
            continue;
        }
        if current.is_none() {
            *members.entry(company.clone()).or_default() += 1;
        }
        for line in run.service_sale(&company, house, &rates.insurance_service, premium, premium, 0) {
            let counterparty = line.counterparty.clone().unwrap_or_default();
            let holder = line.holder.clone();
            let about = holder.clone().unwrap_or_else(|| counterparty.clone());
            let key = run.service_key(&line.kind, holder.as_deref().unwrap_or("city"), &counterparty, &rates.insurance_service);
            let description = format!(
                "{} Prime d’assurance : {} avec {} - {}",
                label(&line.kind),
                run.name(&company)?,
                run.name(house)?,
                month.label
            );
            run.settle(line, written, key, description, &about)?;
        }
    }
    Ok(())
}
