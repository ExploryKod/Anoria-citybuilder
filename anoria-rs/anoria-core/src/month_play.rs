//! A whole month settled on the first turn of the next one, in the order of the game (`ProcessTurnBudget.js`): the housing tax, the savings'
//! interest and the arrears, the producers' charges, the rents, the company aid, the households' savings, the companies' credit, the bank's
//! month and the closing; then the labour market moves the wages. The hamlet's settings are given, and so is what the price book knows.
//! January settles December with the year's totals (income tax, company tax, dividends, the central bank's result).
//! Left to the game: a company's founding capital, an indexed minimum wage's revaluation, the purge of old years and the flows'
//! compaction.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::aid::{Company, nominal_share_value, settle_company_aid};
use crate::arrears::ArrearsCatalog;
use crate::bank::Banking;
use crate::choices::InForce;
use crate::debts::Payables;
use crate::employment::SkillMarket;
use crate::journal::Journal;
use crate::ledger::{Chart, Date, LedgerError, Request, must_record};
use crate::month_closing::{ClosingCatalog, Month as ClosedMonth, close_month};
use crate::month_end_inputs::{holdings, rentals, spoilage, stock_accounts};
use crate::month_opening::{Opening, open_month};
use crate::mortgages::{Books as MortgageBooks, house_owners, not_the_companys};
use crate::pay::Bands;
use crate::price::PriceCatalog;
use crate::producer::{Building, Enterprise, Month as ProducerMonth, Nature, Rates, Settlement, settle_producer_charges};
use crate::statements::{Books, IncomeStatement};
use crate::producer_inputs::{Settings, goods_pairs, pay_inputs, service_flows};
use crate::rates::BankRules;
use crate::rents::{Settled, rent_debts, settle_house_rents};
use crate::rules::{WageMove, settle_wages};
use crate::savings::settle_household_savings;
use crate::world::World;

/// The hamlet's settings and its bank, as a month finds them.
#[derive(Clone)]
pub struct MonthSettings {
    pay: Settings,
    /// Whether the minimum wage follows the cost of living.
    subsidies: BTreeMap<String, f64>,
    vat_rates: BTreeMap<String, f64>,
    corporate_tax_rate: f64,
    house_subsidy_rate: f64,
    /// The share of every rent the city pays, a fraction.
    housing_aid_rate: f64,
    payout_rate: f64,
    /// The rent control's ceiling of a year's rent, a fraction of the rental value, when it is on.
    rent_cap_rate: Option<f64>,
    policy_rate: f64,
    reserve_ratio: f64,
    refinancing_available: bool,
    lending_frozen: bool,
    deposit_rate: f64,
    housing_tax_rate: f64,
    housing_tax_percent: f64,
    /// The share of its profit the property company keeps, a fraction.
    owner_retention_rate: f64,
}

impl MonthSettings {
    /// From the game's recording of a month's opening (`tests/parity/prefabMonth.test.js`).
    pub fn from_json(recorded: &Value) -> Result<Self, String> {
        let number = |value: &Value, name: &str| value[name].as_f64().ok_or_else(|| format!("the month's settings give no {name}"));
        let flag = |value: &Value, name: &str| value[name].as_bool().ok_or_else(|| format!("the month's settings give no {name}"));
        let table = |name: &str| -> Result<BTreeMap<String, f64>, String> {
            let entries = recorded[name].as_object().ok_or_else(|| format!("the month's settings give no {name}"))?;
            entries
                .iter()
                .map(|(key, value)| Ok((key.clone(), value.as_f64().ok_or_else(|| format!("{name}.{key} is no number"))?)))
                .collect()
        };
        let (salary, bank, control) = (&recorded["salary"], &recorded["bank"], &recorded["rentControl"]);
        let floor = match salary["minimumWageMode"].as_str().ok_or("the month's settings give no minimum wage mode")? {
            "none" => None,
            _ => Some(number(salary, "minimumWage")?),
        };
        let collection = &recorded["taxCollection"];
        let pay = Settings {
            floor,
            income_tax_percent: number(collection, "income")?,
            wage_rates: table("wageRates")?,
            unemployment_rate: number(salary, "unemploymentBenefitRate")?,
            employer_rate: number(salary, "employerContributionRate")?,
            employee_rate: number(salary, "employeeContributionRate")?,
            stipend: number(salary, "administratorStipend")?,
            paid_founders: recorded["paidFounders"].as_i64().ok_or("the month's settings do not say how many founders the hamlet pays")?,
            social_security_covers: recorded["sicknessCover"].as_str().ok_or("the month's settings give no sickness cover")? == "secu",
            insurance_mandatory: flag(recorded, "insuranceMandatory")?,
            bands: Bands {
                threshold1: number(salary, "salaryTaxThreshold1")?,
                rate1: number(salary, "salaryTaxRate1")?,
                threshold2: number(salary, "salaryTaxThreshold2")?,
                rate2: number(salary, "salaryTaxRate2")?,
            },
        };
        Ok(Self {
            pay,
            subsidies: table("subsidies")?,
            vat_rates: table("vatRates")?,
            corporate_tax_rate: number(recorded, "corporateTaxRate")?,
            house_subsidy_rate: number(recorded, "houseSubsidyRate")?,
            housing_aid_rate: number(recorded, "housingAidRate")?,
            payout_rate: number(recorded, "payoutRate")?,
            rent_cap_rate: if flag(control, "enabled")? { Some(number(control, "capRate")?) } else { None },
            policy_rate: number(bank, "rate")?,
            reserve_ratio: number(bank, "reserveRatio")?,
            refinancing_available: flag(bank, "refinancingAvailable")?,
            lending_frozen: flag(bank, "frozen")?,
            deposit_rate: number(recorded, "depositRate")?,
            housing_tax_rate: number(recorded, "housingTaxRate")?,
            housing_tax_percent: number(collection, "housing")?,
            owner_retention_rate: number(recorded, "ownerRetentionRate")?,
        })
    }
}

impl MonthSettings {
    /// The hamlet's pay settings, with the wages the market has moved.
    pub fn pay(&self) -> &Settings {
        &self.pay
    }

    /// Takes the values in force in the month, in place of those it holds.
    pub fn apply(&mut self, force: &InForce) {
        self.vat_rates = force.vat_rates.clone();
        self.corporate_tax_rate = force.corporate_tax_rate;
        self.policy_rate = force.policy_rate;
        self.reserve_ratio = force.reserve_ratio;
        self.refinancing_available = force.refinancing_available;
        self.lending_frozen = force.lending_frozen;
        self.deposit_rate = force.deposit_rate;
        self.pay.income_tax_percent = force.tax_collection["income"];
        self.housing_tax_percent = force.tax_collection["housing"];
        self.pay.paid_founders = force.paid_founders;
    }

    /// The wages the month's labour market moves, once the month is paid at the wages in force. A wage the market has moved is kept here.
    fn move_wages(&mut self, catalog: &PriceCatalog, market: &[SkillMarket]) -> Result<Vec<WageMove>, String> {
        let centimes = |euros: f64| (euros * 100.0).round() as i64;
        let mut current = BTreeMap::new();
        for (key, &rate) in &self.pay.wage_rates {
            let (skill, level) = key.split_once(':').ok_or_else(|| format!("the wage \"{key}\" names no level"))?;
            let level = level.parse::<i64>().map_err(|_| format!("the wage \"{key}\" names no level"))?;
            current.insert((skill.to_owned(), level), (centimes(rate), false));
        }
        let moves = settle_wages(catalog, market, &current, self.pay.floor.map(centimes)).map_err(|error| format!("{error:?}"))?;
        for moved in &moves {
            self.pay.wage_rates.insert(format!("{}:{}", moved.skill, moved.level), moved.amount as f64 / 100.0);
        }
        Ok(moves)
    }
}

/// What the price book knows of the month settled.
pub trait MonthPrices {
    /// What a company sold a service at, before subsidy and VAT, in euros.
    fn service(&self, building: &str, service: &str) -> Result<f64, String>;
    /// What a building sells a good at, before tax, in euros: what its spoiled units would have brought.
    fn spoiled(&self, building: &str, good: &str) -> Result<f64, String>;
    /// What a building's stock is worth at cost, in centimes.
    fn stock_value(&self, building: &str) -> Result<i64, String>;
}

/// The month settled and the turn its lines are written on.
pub struct Closing<'a> {
    pub hamlet_id: &'a str,
    pub written: Date,
    pub delivered: Date,
    /// The name of the month the lines are written in.
    pub month_name: &'a str,
    /// The name and year of the month settled.
    pub delivered_label: &'a str,
    pub days_per_month: i64,
}

fn ledger(error: LedgerError) -> String {
    format!("{error:?}")
}

/// Once some people have left, on any day or when the month is settled: what a house emptied of its people still owes is abandoned
/// (`WriteOffVacantRentDebts.js`).
pub fn write_off_vacant_rents(
    journal: &mut Journal,
    catalogs: &Value,
    month: &Closing,
    rows: &[Value],
    world: &World,
    settings: &MonthSettings,
) -> Result<(), String> {
    let chart = Chart::from_json(catalogs).map_err(ledger)?;
    let catalog = PriceCatalog::from_export(catalogs).map_err(|error| format!("{error:?}"))?;
    let pay = pay_inputs(&catalog, rows, world, &settings.pay)?;
    let Some(owner) = rentals(&catalog, rows, world, pay.owner.as_ref(), settings.house_subsidy_rate, settings.rent_cap_rate, &not_the_companys(journal))? else {
        return Ok(());
    };
    let debts = rent_debts(journal.lines());
    for (id, building) in &world.buildings {
        let debt = debts.get(id).copied().unwrap_or(0);
        if building.inhabitants >= 1 || debt <= 0 || catalog.category_of(&building.kind).map_err(|error| format!("{error:?}"))?.is_none() {
            continue;
        }
        let date = month.written;
        let request = Request {
            kind: "info_rent_written_off".to_owned(),
            amount: debt,
            description: format!("[Informatif] Loyer impayé abandonné, maison vidée - {}", date.year),
            business_key: Some(format!("info_rent_written_off:{id}:{}:{}:{}", owner.owner_id, date.year, date.month_index)),
            account_building_id: Some(owner.owner_id.clone()),
            account_kind: Some(owner.owner_account.clone()),
            counterparty: Some(id.clone()),
            ..Request::default()
        };
        must_record(journal, &chart, month.hamlet_id, date, request).map_err(ledger)?;
    }
    Ok(())
}

/// What a month settled left for the game to act on.
pub struct MonthOutcome {
    /// The wages the labour market moved.
    pub wages: Vec<WageMove>,
    pub settlement: Settlement,
    /// November came and nobody collects the housing tax.
    pub tax_uncollected: bool,
}

/// `rows` are the city's buildings, `world` the same city as it stands, `deliveries` those of the month settled at least, `market` what
/// the last distribution of the workers left. Returns the wages the market moved. A month that fails may leave lines behind: play it
/// inside `Journal::atomically`.
pub fn play_month(
    journal: &mut Journal,
    catalogs: &Value,
    month: &Closing,
    rows: &[Value],
    world: &World,
    deliveries: &[Value],
    market: &[SkillMarket],
    settings: &mut MonthSettings,
    prices: &dyn MonthPrices,
) -> Result<MonthOutcome, String> {
    let (date, delivered) = (month.written, month.delivered);
    let chart = Chart::from_json(catalogs).map_err(ledger)?;
    let catalog = PriceCatalog::from_export(catalogs).map_err(|error| format!("{error:?}"))?;
    let arrears = ArrearsCatalog::from_json(catalogs).map_err(ledger)?;
    let payables = Payables::from_json(catalogs).map_err(ledger)?;
    let rates = Rates::from_json(catalogs).map_err(ledger)?;
    let rules = BankRules::from_json(catalogs).map_err(|error| format!("{error:?}"))?;

    // Everything read from the city, before anything is written.
    let pay = pay_inputs(&catalog, rows, world, &settings.pay)?;
    let owner_rentals = rentals(&catalog, rows, world, pay.owner.as_ref(), settings.house_subsidy_rate, settings.rent_cap_rate, &not_the_companys(journal))?;
    let standing: BTreeSet<&str> = pay.workplaces.iter().map(|workplace| workplace.id.as_str()).collect();
    // What a building that is gone threw away costs nobody.
    let thrown: Vec<Value> = deliveries
        .iter()
        .filter(|row| row["transactionType"] == "game_event" && row["fromId"].as_str().is_some_and(|id| standing.contains(id)))
        .cloned()
        .collect();
    let spoiled = spoilage(&thrown, delivered.year, delivered.month_index, |building, good| prices.spoiled(building, good))?;
    let stocks = stock_accounts(&catalog, rows, &pay.workplaces, |building| prices.stock_value(building))?;
    let companies: Vec<Company> = pay
        .workplaces
        .iter()
        .filter(|workplace| workplace.nature == Nature::Company)
        .map(|workplace| Company { id: workplace.id.clone(), name: workplace.name.clone() })
        .collect();
    let savers: Vec<String> = pay.households.iter().filter(|house| world.buildings[&house.id].inhabitants >= 1).map(|house| house.id.clone()).collect();
    let banks: Vec<&str> = rows.iter().filter(|row| row["type"] == "Bank").filter_map(|row| row["instanceId"].as_str()).collect();
    if banks.len() > 1 {
        return Err(format!("the hamlet holds {} banks: the catalog allows one", banks.len()));
    }

    let opening = Opening {
        hamlet_id: month.hamlet_id,
        date,
        delivered,
        month_name: month.month_name,
        housing_tax_rate: settings.housing_tax_rate,
        housing_tax_percent: settings.housing_tax_percent,
        deposit_rate: settings.deposit_rate,
    };
    let tax_uncollected = open_month(journal, &chart, &catalog, &arrears, world, &opening)?;

    let needs = pay.workplaces.iter().filter_map(|workplace| Some((workplace.id.clone(), workplace.monthly_need?))).collect();
    let buildings = pay
        .workplaces
        .into_iter()
        .map(|workplace| Building {
            id: workplace.id,
            name: workplace.name,
            nature: workplace.nature,
            maintenance: workplace.maintenance,
            wage: workplace.wage,
            sick_absent: workplace.absent.clone(),
            assigned: workplace.assigned,
            absent: workplace.absent,
            crews: workplace.crews,
            premium_rate: workplace.premium_rate,
            // The property company keeps a share of its profit to build.
            enterprises: workplace
                .enterprises
                .into_iter()
                .map(|one| if one.id == "rental" { Enterprise { associates_share: one.associates_share * (1.0 - settings.owner_retention_rate), ..one } } else { one })
                .collect(),
        })
        .collect();
    let producers = ProducerMonth {
        written: date,
        delivered,
        label: month.delivered_label.to_owned(),
        buildings,
        households: pay.households,
        owner: pay.owner,
        pairs: goods_pairs(&catalog, deliveries, delivered.year, delivered.month_index)?,
        services: service_flows(&catalog, deliveries, delivered.year, delivered.month_index, |building, service| prices.service(building, service))?,
        subsidies: settings.subsidies.clone(),
        vat_rates: settings.vat_rates.clone(),
        house_sales: Vec::new(),
        bank_interest: Vec::new(),
        spoilage: spoiled,
        bands: pay.bands,
        corporate_tax_rate: settings.corporate_tax_rate,
        house_subsidy_rate: settings.house_subsidy_rate,
        public_pay: pay.public_pay,
        house_owners: house_owners(journal),
    };
    let banking = Banking {
        hamlet_id: month.hamlet_id,
        rules,
        bank: banks.first().copied(),
        refinancing_available: settings.refinancing_available,
        policy_rate: settings.policy_rate,
        reserve_ratio: settings.reserve_ratio,
        lending_frozen: settings.lending_frozen,
        month_name: month.month_name,
    };
    let statement = IncomeStatement::from_json(catalogs).map_err(ledger)?;
    let mut treasurer = Books { banking: &banking, chart: &chart, date, statement: &statement, monthly_needs: &needs };
    let mut settlement =
        settle_producer_charges(journal, &chart, &payables, &rates, month.hamlet_id, &producers, &mut treasurer).map_err(|error| format!("{error:?}"))?;

    if let Some(rentals) = &owner_rentals {
        let last_day = i64::from(delivered.turn);
        let first_day = last_day - last_day % month.days_per_month;
        let settled = Settled { year: delivered.year, month_index: delivered.month_index, label: month.delivered_label.to_owned(), first_day };
        let unpaid = settle_house_rents(journal, &chart, &payables, month.hamlet_id, date, &settled, rentals, settings.housing_aid_rate).map_err(ledger)?;
        if unpaid > 0 {
            *settlement.state_unpaid.entry("housing_aid".to_owned()).or_default() += unpaid;
        }
    }
    // The instalments of the households the city lent to, out of what the month left them.
    let last_day = i64::from(delivered.turn);
    let name_of = |house: &str| {
        let kind = &world.buildings.get(house).ok_or_else(|| format!("the house {house} has a loan and is not in the world"))?.kind;
        catalog.definition(kind).map_err(|error| format!("{error:?}"))?["displayName"].as_str().map(str::to_owned).ok_or_else(|| format!("\"{kind}\" has no catalog name"))
    };
    MortgageBooks { chart: &chart, hamlet_id: month.hamlet_id, date }.settle_month(
        journal,
        (delivered.year, delivered.month_index),
        last_day - last_day % month.days_per_month,
        &name_of,
    )?;
    let nominal = nominal_share_value(catalogs).map_err(ledger)?;
    settle_company_aid(journal, &chart, month.hamlet_id, date, month.month_name, &companies, settings.payout_rate, nominal).map_err(ledger)?;
    if let Some(bank) = banking.bank {
        settle_household_savings(journal, &chart, &payables, &banking.rules, month.hamlet_id, date, month.month_name, bank, settings.deposit_rate, &savers)
            .map_err(ledger)?;
    }
    banking.settle_company_credit(journal, &chart, date, &companies).map_err(ledger)?;
    banking.settle_month(journal, &chart, date).map_err(ledger)?;

    let closed = ClosedMonth {
        hamlet_id: month.hamlet_id.to_owned(),
        turn: date.turn,
        year: date.year,
        month: date.month_index + 1,
        closed_year: delivered.year,
        closed_month_index: u32::from(delivered.month_index),
        label: month.delivered_label.to_owned(),
    };
    let held = owner_rentals.as_ref().map(|rentals| holdings(&catalog, rows, journal, &rentals.owner_id, &rentals.owner_account)).transpose()?;
    let closing_catalog = ClosingCatalog::from_json(catalogs)?;
    close_month(journal, &closing_catalog, &closed, &stocks, held.as_ref()).map_err(|error| error.to_string())?;
    Ok(MonthOutcome { wages: settings.move_wages(&catalog, market)?, settlement, tax_uncollected })
}
