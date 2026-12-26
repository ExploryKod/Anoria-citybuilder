//! What the producers' month is computed from (`createAccountingContext.js`: `listHouses`, `listBuildings`, `getPublicPay`, `getSalaryTax`;
//! `ProducerChargePolicy.js`: who is a company and what it pays a worker; `sumGoodsFlowsByPair`), read from the city's rows, its
//! deliveries and the catalog: the households, the posts they hold, the State's pay, the income tax bands and the goods sold between
//! buildings, the services delivered to the houses, the houses' businesses and owner, the upkeep. The insurers and what spoilage cost
//! are not derived here yet.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::depots::CrewFacts;
use crate::housing::TENT_LEVEL;
use crate::money::to_centimes;
use crate::pay::Bands;
use crate::people::{seeking_work, skill_level};
use crate::price::PriceCatalog;
use crate::producer::{Enterprise, GoodsPair, Household, Nature, Owner, PaidCrew, PublicPay, ServiceFlow, Words};
use crate::world::{Building, World};

/// The hamlet's settings and the wages its labour market has moved. Amounts are euros.
#[derive(Clone)]
pub struct Settings {
    /// The minimum wage, when the hamlet has one.
    pub floor: Option<f64>,
    /// The share of the income tax that is levied, in percent: its bands are nil with nobody to collect it.
    pub income_tax_percent: f64,
    /// The latest rate of each `skill:level` the market has moved.
    pub wage_rates: BTreeMap<String, f64>,
    pub unemployment_rate: f64,
    pub employer_rate: f64,
    pub employee_rate: f64,
    /// What a founder in a public office is paid a month, and how many there are.
    pub stipend: f64,
    pub paid_founders: i64,
    pub social_security_covers: bool,
    pub insurance_mandatory: bool,
    /// The player's bands, levied only while someone holds their collection.
    pub bands: Bands,
}

/// A building as an employer; the houses of its workers, each with their number.
#[derive(Debug, Clone, PartialEq)]
pub struct Workplace {
    /// An insurance company's premium, a share of a household's net wages.
    pub premium_rate: Option<f64>,
    pub id: String,
    pub name: String,
    /// A company is lucrative: it pays wages.
    pub nature: Nature,
    /// Its upkeep a month.
    pub maintenance: i64,
    /// What a company's month costs at full staffing, its upkeep included: what the bank lends is counted from it.
    pub monthly_need: Option<f64>,
    /// The monthly gross wage of one of its workers, for a company that asks a skill.
    pub wage: Option<f64>,
    pub assigned: Vec<(String, u32)>,
    pub absent: Vec<(String, u32)>,
    /// A construction company's workers, trade by trade.
    pub crews: Vec<PaidCrew>,
    /// A house's businesses; none for another building.
    pub enterprises: Vec<Enterprise>,
}

/// The businesses of a house of a social category, each with the rule of its legal form.
fn enterprises_of(catalog: &PriceCatalog, category: &Value) -> Result<Vec<Enterprise>, String> {
    let forms = catalog.figure("legalForms", "LEGAL_FORMS").map_err(|error| format!("{error:?}"))?;
    let declared = category["enterprises"].as_array().ok_or("a social category declares no enterprise")?;
    declared
        .iter()
        .map(|enterprise| {
            let id = enterprise["id"].as_str().ok_or("an enterprise without an id")?;
            let form = &forms[id];
            let missing = |what: &str| format!("the legal form of \"{id}\" gives no {what}");
            let share = |name: &str| form["regime"]["shares"][name].as_f64().ok_or_else(|| missing(name));
            let words = |name: &str| -> Result<Words, String> {
                let word = |side: &str| form["terms"][name][side].as_str().map(str::to_owned).ok_or_else(|| missing(name));
                Ok(Words { paid: word("paid")?, received: word("received")? })
            };
            Ok(Enterprise {
                id: id.to_owned(),
                label: enterprise["label"].as_str().ok_or_else(|| missing("label"))?.to_owned(),
                sells: enterprise["activity"] == "recipes",
                workers_share: share("workers")?,
                associates_share: share("associates")?,
                taxed: form["regime"]["taxed"].as_bool().ok_or_else(|| missing("tax regime"))?,
                participation: if form["terms"]["participation"].is_null() { None } else { Some(words("participation")?) },
                dividend: words("dividend")?,
            })
        })
        .collect()
}

pub struct PayInputs {
    pub households: Vec<Household>,
    pub workplaces: Vec<Workplace>,
    pub public_pay: PublicPay,
    pub bands: Bands,
    /// The house whose residents own all the houses (the mayor's); none once it is demolished.
    pub owner: Option<Owner>,
}

fn count(value: i64, what: &str, id: &str) -> Result<u32, String> {
    u32::try_from(value).map_err(|_| format!("the {what} of {id} is no count: {value}"))
}

fn sources(shares: &BTreeMap<String, i64>, id: &str) -> Result<Vec<(String, u32)>, String> {
    shares.iter().map(|(house, &workers)| Ok((house.clone(), count(workers, "workers", id)?))).collect()
}

/// What each seller sold of each good to each building in a month, in the order the pairs first traded. A house's own purchases are not
/// here: each is paid when it is made.
pub fn goods_pairs(catalog: &PriceCatalog, deliveries: &[Value], year: u32, month_index: u8) -> Result<Vec<GoodsPair>, String> {
    let goods = catalog.figure("resourceCategories", "RESOURCE_CATEGORY_PRESENTATION").map_err(|error| format!("{error:?}"))?;
    let mut pairs: Vec<(&str, &str, &str, f64)> = Vec::new();
    for row in deliveries {
        let kind = row["transactionType"].as_str();
        if row["year"] != year || row["month"] != month_index || !matches!(kind, Some("source_to_hub" | "hub_to_hub" | "source_to_distributor" | "hub_to_building")) {
            continue;
        }
        let text = |field: &str| row[field].as_str().ok_or_else(|| format!("a delivery without `{field}`: {row}"));
        let number = |field: &str| row[field].as_f64().ok_or_else(|| format!("a delivery without `{field}`: {row}"));
        let good = text("foodType")?;
        // Services and import deals are no goods: they have no price of their own.
        let facts = &goods[good];
        if matches!(facts["kind"].as_str(), Some("service" | "importDeal")) || !facts["standsFor"].is_null() || !facts["baseValue"].is_number() {
            continue;
        }
        let (seller, buyer, amount) = (text("fromId")?, text("toId")?, number("quantity")? * number("price")?);
        match pairs.iter_mut().find(|(from, to, what, _)| *from == seller && *to == buyer && *what == good) {
            Some(pair) => pair.3 += amount,
            None => pairs.push((seller, buyer, good, amount)),
        }
    }
    pairs
        .into_iter()
        .map(|(seller, buyer, good, amount)| {
            let label = goods[good]["label"].as_str().ok_or_else(|| format!("\"{good}\" has no catalog label"))?;
            Ok(GoodsPair {
                seller: seller.to_owned(),
                buyer: Some(buyer.to_owned()),
                good: good.to_owned(),
                label: label.to_owned(),
                amount: to_centimes(amount),
            })
        })
        .collect()
}

/// The units of each service a company delivered to each house in a month (`sumServiceFlows`), in the order they first were.
/// `price_of` gives what the company sold the service at that month, before subsidy and VAT, in euros.
pub fn service_flows(
    catalog: &PriceCatalog,
    deliveries: &[Value],
    year: u32,
    month_index: u8,
    mut price_of: impl FnMut(&str, &str) -> Result<f64, String>,
) -> Result<Vec<ServiceFlow>, String> {
    let goods = catalog.figure("resourceCategories", "RESOURCE_CATEGORY_PRESENTATION").map_err(|error| format!("{error:?}"))?;
    let mut units: Vec<(&str, &str, &str, f64)> = Vec::new();
    for row in deliveries {
        if row["year"] != year || row["month"] != month_index || row["transactionType"] != "distributor_to_consumer" {
            continue;
        }
        let text = |field: &str| row[field].as_str().ok_or_else(|| format!("a delivery without `{field}`: {row}"));
        let service = text("foodType")?;
        if goods[service]["kind"] != "service" {
            continue;
        }
        let quantity = row["quantity"].as_f64().ok_or_else(|| format!("a delivery without `quantity`: {row}"))?;
        let (building, house) = (text("fromId")?, text("toId")?);
        match units.iter_mut().find(|(from, to, what, _)| *from == building && *to == house && *what == service) {
            Some(flow) => flow.3 += quantity,
            None => units.push((building, house, service, quantity)),
        }
    }
    units
        .into_iter()
        .map(|(building, house, service, quantity)| {
            if quantity < 0.0 || quantity.fract() != 0.0 {
                return Err(format!("{building} delivered {quantity} units of \"{service}\": not a count"));
            }
            Ok(ServiceFlow {
                building: building.to_owned(),
                house: house.to_owned(),
                service: service.to_owned(),
                label: goods[service]["label"].as_str().ok_or_else(|| format!("\"{service}\" has no catalog label"))?.to_owned(),
                units: quantity as u32,
                unit_price: price_of(building, service)?,
            })
        })
        .collect()
}

/// `rows` are the city's buildings; `world` the same city with its inhabitants.
pub fn pay_inputs(catalog: &PriceCatalog, rows: &[Value], world: &World, settings: &Settings) -> Result<PayInputs, String> {
    let figure = |module: &str, name: &str| catalog.figure(module, name).map_err(|error| format!("{error:?}"));
    let money_skills = figure("skills", "MONEY_SKILLS")?.as_array().ok_or("the money skills are no list")?;
    let start_base = figure("labourMarket", "START_WAGE_BASE")?.as_f64().ok_or("the base starting wage is no number")?;
    let start_by_skill = figure("labourMarket", "START_WAGE_BY_SKILL")?;
    let floored = |rate: f64| settings.floor.map_or(rate, |floor| rate.max(floor));

    let owner_skill = figure("socialCategories", "OWNER_SKILL")?.as_str().ok_or("the owner skill is no name")?;
    let upkeep = figure("derived", "maintenanceByType")?;

    let mut households = Vec::new();
    let mut workplaces = Vec::new();
    let mut owner = None;
    for row in rows {
        let id = row["instanceId"].as_str().ok_or_else(|| format!("a building without `instanceId`: {row}"))?;
        let kind = row["type"].as_str().ok_or_else(|| format!("a building without `type`: {row}"))?;
        // Trees and rocks are no buildings of the catalog: they employ nobody and cost nothing.
        if row["kind"] == "nature" {
            continue;
        }
        let definition = catalog.definition(kind).map_err(|error| format!("{error:?}"))?;
        let category = catalog.category_of(kind).map_err(|error| format!("{error:?}"))?;
        if let Some(category) = category {
            let building = world.buildings.get(id).ok_or_else(|| format!("the house {id} is not in the world"))?;
            let pop = count(building.inhabitants, "inhabitants", id)?;
            let seeking = count(seeking_work(category, building), "residents who look for a job", id)?;
            let invalid = if seeking > 0 { count(building.invalid_count, "invalid residents", id)? } else { 0 };
            households.push(Household { id: id.to_owned(), pop: seeking, invalid, salaried: if category["seeksWork"] == false && pop > 0 { count(settings.paid_founders, "founders in office", id)? } else { 0 } });
        }
        let skill = definition["employment"]["requiredSkill"].as_str();
        let sells = catalog
            .roles(kind)
            .map_err(|error| format!("{error:?}"))?
            .iter()
            .any(|entry| matches!(entry["role"].as_str(), Some("producer" | "hub" | "distributor")));
        let builds = CrewFacts::of(catalog, kind).map_err(|error| format!("{error:?}"))?.is_some();
        let company = category.is_none() && (sells || builds || skill.is_some_and(|skill| money_skills.iter().any(|money| money == skill)));
        let wage_of = |skill: &str, level: i64| -> Result<f64, String> {
            let rate = match settings.wage_rates.get(&format!("{skill}:{level}")) {
                Some(&rate) => rate,
                None if level == 1 => start_by_skill[skill].as_f64().unwrap_or(start_base),
                None => return Err(format!("the skill \"{skill}\" is asked at level {level}: a skill has one level")),
            };
            Ok(to_centimes(floored(rate)) as f64 / 100.0)
        };
        let wage = match skill {
            Some(skill) if company => Some(wage_of(skill, definition["employment"]["requiredSkillLevel"].as_i64().unwrap_or(1))?),
            _ => None,
        };
        // A type that lists companies (the insurers) is one company per building: its name and premium are the company's.
        let insurer = match definition["companies"].as_array() {
            Some(companies) => {
                let listed = companies.iter().find(|company| company["id"] == row["companyId"]);
                Some(listed.ok_or_else(|| format!("\"{kind}\" lists no company {} ({id})", row["companyId"]))?)
            }
            None => None,
        };
        let premium_rate = match insurer {
            Some(insurer) => Some(insurer["premiumRate"].as_f64().filter(|rate| (0.0..=1.0).contains(rate)).ok_or_else(|| format!("the company of {id} has no premium rate"))?),
            None => None,
        };
        // A tent has no walls to keep up.
        let tent = category.is_some() && row["level"] == TENT_LEVEL;
        let maintenance = if tent { 0 } else { to_centimes(upkeep[kind].as_f64().ok_or_else(|| format!("the catalog gives no upkeep for \"{kind}\""))?) };
        let monthly_need = match wage {
            Some(wage) => {
                let workers = figure("derived", "costedPosts")?[kind].as_f64().ok_or_else(|| format!("\"{kind}\" declares no staff"))?;
                let payroll = to_centimes(workers * wage) as f64 / 100.0;
                Some(payroll * (1.0 + settings.employer_rate) + maintenance as f64 / 100.0)
            }
            None => company.then_some(maintenance as f64 / 100.0),
        };
        let enterprises = match category {
            Some(category) => enterprises_of(catalog, category)?,
            None => Vec::new(),
        };
        let building = world.buildings.get(id);
        if owner.is_none() && category.is_some() {
            let building = building.ok_or_else(|| format!("the house {id} is not in the world"))?;
            // The category holds the owner skill from its first tier, whether or not anyone lives there yet.
            let at_first_tier = Building { level: 1, ..building.clone() };
            if skill_level(catalog, &at_first_tier, owner_skill).map_err(|error| format!("{error:?}"))? >= 1 {
                let rental = enterprises.iter().find(|enterprise| !enterprise.sells).ok_or_else(|| format!("the owner {id} has no rental enterprise"))?;
                let regime = &figure("legalForms", "LEGAL_FORMS")?[&rental.id]["regime"];
                let term = |name: &str| regime[name].as_f64().ok_or_else(|| format!("the legal form of \"{}\" gives no {name}", rental.id));
                owner = Some(Owner {
                    id: id.to_owned(),
                    business_account: format!("entreprise:{}", rental.id),
                    rent_margin: term("rentMargin")?,
                    rent_yield: term("rentYield")?,
                });
            }
        }
        let nature = match category {
            Some(_) => Nature::House,
            None if row["kind"] == "road" => Nature::Road,
            None if company => Nature::Company,
            None => Nature::Other,
        };
        let crews = building.and_then(|building| building.depot.as_ref()).map_or(&[][..], |staff| &staff.crews);
        let crews = crews
            .iter()
            .map(|crew| Ok(PaidCrew { wage: wage_of(&crew.skill, 1)?, assigned: sources(&crew.sources, id)?, absent: sources(&crew.absent, id)? }))
            .collect::<Result<_, String>>()?;
        workplaces.push(Workplace {
            id: id.to_owned(),
            name: insurer.map_or(&definition["displayName"], |insurer| &insurer["name"]).as_str().ok_or_else(|| format!("\"{kind}\" has no catalog name"))?.to_owned(),
            premium_rate,
            nature,
            maintenance,
            monthly_need,
            wage,
            // Who works there is read on the city as it stands, not on the export's row.
            assigned: sources(&building.ok_or_else(|| format!("{id} is not in the world"))?.worker_sources, id)?,
            absent: sources(&building.ok_or_else(|| format!("{id} is not in the world"))?.absent_sources, id)?,
            crews,
            enterprises,
        });
    }

    // What the unemployment benefit is a share of: the lowest wage in force.
    let benefit_base = settings.wage_rates.values().copied().chain([start_base]).map(floored).fold(f64::INFINITY, f64::min);
    // The contributions are withheld with the income tax, by the same founder: with nobody to collect them the social security takes nothing and pays nothing.
    let percent = settings.income_tax_percent;
    let collected = percent > 0.0;
    let public_pay = PublicPay {
        benefit_base,
        unemployment_rate: if collected { settings.unemployment_rate } else { 0.0 },
        employer_rate: settings.employer_rate * percent / 100.0,
        employee_rate: settings.employee_rate * percent / 100.0,
        stipend: settings.stipend,
        social_security_covers: collected && settings.social_security_covers,
        insurance_mandatory: settings.insurance_mandatory,
    };
    let bands = if collected {
        Bands { rate1: settings.bands.rate1 * percent / 100.0, rate2: settings.bands.rate2 * percent / 100.0, ..settings.bands }
    } else {
        Bands { threshold1: 0.0, rate1: 0.0, threshold2: 0.0, rate2: 0.0 }
    };
    Ok(PayInputs { households, workplaces, public_pay, bands, owner })
}
