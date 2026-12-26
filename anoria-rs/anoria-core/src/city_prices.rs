//! What every seller of a city charges at a turn (`listPrices` of `createSupplyContext.js`): the price book opened on what the city's deliveries
//! cost, the wages and upkeep, and the scarcity of the needs. Without the hamlet's settings, the wages, the minimum wage and the contribution
//! rate are the catalog's defaults: those of a city whose settings were never moved and whose labour market has not settled a month.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::book::{Costing, Inflow, Period, PriceBook, scarcity_factor};
use crate::price::{PriceCatalog, Stage};
use crate::producer_inputs::Settings;
use crate::world::{Calendar, World, matches};

const MONTHS_PER_YEAR: i64 = 12;

#[derive(Debug, Clone, PartialEq)]
pub struct SellerPrice {
    /// `producer`, `hub` or `distributor`.
    pub stage: &'static str,
    pub building_id: String,
    pub category: String,
    /// Before tax, in centimes.
    pub price: i64,
}

fn number(value: &Value, what: &str) -> Result<f64, String> {
    value.as_f64().ok_or_else(|| format!("the catalogs give no {what}"))
}

fn goods(catalogs: &Value) -> Result<BTreeSet<&str>, String> {
    let all = catalogs["resourceCategories"]["RESOURCE_CATEGORY_PRESENTATION"].as_object().ok_or("the catalogs give no goods")?;
    Ok(all.iter().filter(|(_, good)| good["kind"] != "service").map(|(name, _)| name.as_str()).collect())
}

/// `pay`: the hamlet's settings and the wages its market has moved; `None` for a city that has none of its own yet.
fn costing(catalogs: &Value, catalog: &PriceCatalog, pay: Option<&Settings>) -> Result<Costing, String> {
    let market = &catalogs["labourMarket"];
    let (floor, employer_contribution_rate) = match pay {
        Some(pay) => (pay.floor, pay.employer_rate),
        None => {
            let floor = &catalogs["derived"]["minimumWageFloor"];
            let floor = if floor.is_null() { None } else { Some(number(floor, "minimum wage")?) };
            let rates = &catalogs["fiscalRates"]["DEFAULT_HAMLET_FISCAL_RATES"];
            (floor, number(&rates["employerContributionRate"], "contribution rate")?)
        }
    };
    let mut costing = Costing { employer_contribution_rate, ..Costing::default() };
    for building_type in catalog.building_types() {
        let upkeep = number(&catalogs["derived"]["maintenanceByType"][building_type], &format!("upkeep of {building_type}"))?;
        costing.maintenance_by_type.insert(building_type.to_owned(), upkeep);
        if let Some(workforce) = catalog.workforce(building_type).map_err(|error| format!("{error:?}"))? {
            let listed = &market["START_WAGE_BY_SKILL"][workforce.skill];
            let start = number(if listed.is_null() { &market["START_WAGE_BASE"] } else { listed }, &format!("first wage of {}", workforce.skill))?;
            // The rate in force: the one the market last moved, or the trade's first wage while it never did (a skill has one level).
            let moved = pay.and_then(|pay| pay.wage_rates.get(&format!("{}:1", workforce.skill)));
            let wage = moved.copied().unwrap_or(start);
            costing.wage_by_skill.insert(workforce.skill.to_owned(), floor.map_or(wage, |floor| floor.max(wage)));
        }
    }
    Ok(costing)
}

/// What the buyers were delivered over the months that cost what is sold now, by buyer and good.
fn inflows(transactions: &[Value], goods: &BTreeSet<&str>, window: (u32, u32)) -> Result<Vec<Inflow>, String> {
    let mut sums: BTreeMap<(String, String), Inflow> = BTreeMap::new();
    for row in transactions {
        let stage = match row["transactionType"].as_str() {
            Some("source_to_hub" | "hub_to_hub") => Stage::Hub,
            Some("source_to_distributor") => Stage::Distributor,
            _ => continue,
        };
        let wrong = || format!("a delivery is missing a figure: {row}");
        let month = row["year"].as_i64().ok_or_else(wrong)? * MONTHS_PER_YEAR + row["month"].as_i64().ok_or_else(wrong)?;
        let Some(category) = row["foodType"].as_str().filter(|category| goods.contains(category)) else {
            continue;
        };
        if month < i64::from(window.0) || month > i64::from(window.1) {
            continue;
        }
        let buyer = row["toId"].as_str().ok_or_else(wrong)?;
        let quantity = row["quantity"].as_f64().ok_or_else(wrong)?;
        let sum = sums.entry((buyer.to_owned(), category.to_owned())).or_insert_with(|| Inflow {
            buyer_id: buyer.to_owned(),
            category: category.to_owned(),
            stage,
            quantity: 0.0,
            amount: 0.0,
        });
        sum.quantity += quantity;
        sum.amount += quantity * row["price"].as_f64().ok_or_else(wrong)?;
    }
    Ok(sums.into_values().collect())
}

pub(crate) fn calendar_of(catalogs: &Value, turn: i64, days_per_month: i64) -> Result<Calendar, String> {
    let month_index = turn / days_per_month % MONTHS_PER_YEAR;
    let named = |list: &str| {
        catalogs["derived"][list][month_index as usize].as_str().map(str::to_owned).ok_or_else(|| format!("the catalogs give no {list}"))
    };
    Ok(Calendar {
        season: named("seasonByMonth")?,
        month: named("monthIds")?,
        year: turn / (days_per_month * MONTHS_PER_YEAR),
        month_index,
        turn,
        days_per_month,
    })
}

/// The months until the next harvest of the fields that stand; a whole year when there is none.
fn months_to_harvest(catalogs: &Value, world: &World, turn: i64, days_per_month: i64) -> Result<i64, String> {
    let by_type = &catalogs["derived"]["harvestScheduleByType"];
    let schedules: Vec<&Value> = world.buildings.values().map(|building| &by_type[&building.kind]).filter(|schedule| !schedule.is_null()).collect();
    for ahead in 0..=MONTHS_PER_YEAR {
        let calendar = calendar_of(catalogs, turn + ahead * days_per_month, days_per_month)?;
        for schedule in &schedules {
            if matches(schedule, &calendar).map_err(|error| format!("{error:?}"))? {
                return Ok(ahead);
            }
        }
    }
    Ok(MONTHS_PER_YEAR)
}

/// A need whose price follows its stock: its goods, what the city holds of it and what its houses use up.
pub(crate) struct Need<'c> {
    pub(crate) categories: BTreeSet<&'c str>,
    stock: f64,
    demand: f64,
}

pub(crate) fn scarce_needs<'c>(catalogs: &Value, catalog: &'c PriceCatalog, world: &World) -> Result<Vec<Need<'c>>, String> {
    let mut needs = Vec::new();
    for need in catalogs["scarcity"]["SCARCE_NEEDS"].as_array().ok_or("the catalogs give no scarce needs")? {
        let need = need.as_str().ok_or("a scarce need has no name")?;
        let mut categories = BTreeSet::new();
        let (mut stock, mut demand) = (0.0, 0.0);
        for building in world.buildings.values() {
            stock += building.stocks.get(need).copied().unwrap_or(0) as f64;
            let roles = catalog.roles(&building.kind).map_err(|error| format!("{error:?}"))?;
            for role in roles.iter().filter(|role| role["role"] == "consumer" && role["consumption"].as_str().unwrap_or("quantity") == "quantity") {
                let first = role["categories"][0].as_str().ok_or("a consumer names no good")?;
                let (_, total) = catalog.stock_shape(first, role["totalKey"].as_str()).map_err(|error| format!("{error:?}"))?;
                if total != need {
                    continue;
                }
                categories.extend(role["categories"].as_array().into_iter().flatten().filter_map(Value::as_str));
                demand += building.inhabitants as f64 * number(&role["amount"], "what a house uses up")?;
            }
        }
        needs.push(Need { categories, stock, demand });
    }
    Ok(needs)
}

/// The factor on each good's retail price: the scarce needs' from the city's stock, 1 for the others.
fn scarcity(catalogs: &Value, catalog: &PriceCatalog, world: &World, months_to_harvest: i64) -> Result<BTreeMap<String, f64>, String> {
    let mut factors: BTreeMap<String, f64> = goods(catalogs)?.into_iter().map(|good| (good.to_owned(), 1.0)).collect();
    let response = &catalogs["scarcity"]["SCARCITY_RESPONSE"];
    let figure = |name: &str| number(&response[name], name);
    for Need { categories, stock, demand } in scarce_needs(catalogs, catalog, world)? {
        let cover = if demand > 0.0 { stock / demand } else { months_to_harvest as f64 };
        let factor =
            scarcity_factor(cover - months_to_harvest as f64, figure("slopeShort")?, figure("slopeGlut")?, figure("floor")?, figure("cap")?);
        factors.extend(categories.into_iter().map(|category| (category.to_owned(), factor)));
    }
    Ok(factors)
}

/// A month's prices: the catalog they are read from, the book opened for that month, and the month.
pub struct Prices {
    pub catalog: PriceCatalog,
    pub book: PriceBook,
    pub period: Period,
}

/// The price book of a city, opened for the month of a turn on the city as it stands.
pub fn open_prices(
    catalogs: &Value,
    world: &World,
    transactions: &Value,
    turn: i64,
    days_per_month: i64,
    pay: Option<&Settings>,
) -> Result<Prices, String> {
    let rows = transactions.as_array().ok_or("the deliveries are not a list")?;
    let catalog = PriceCatalog::from_export(catalogs).map_err(|error| format!("{error:?}"))?;
    let date = calendar_of(catalogs, turn, days_per_month)?;
    let period = Period { year: date.year as u32, month_index: date.month_index as u32 };
    let window = PriceBook::window(&catalog, period).map_err(|error| format!("{error:?}"))?;
    let mut book = PriceBook::default();
    let harvest = months_to_harvest(catalogs, world, turn, days_per_month)?;
    book.open(
        period,
        &inflows(rows, &goods(catalogs)?, window)?,
        costing(catalogs, &catalog, pay)?,
        scarcity(catalogs, &catalog, world, harvest)?,
    );
    Ok(Prices { catalog, book, period })
}

/// What a building's stock of goods is worth at cost, in centimes (`valueStockOf`).
pub fn stock_value(prices: &Prices, world: &World, building_id: &str) -> Result<i64, String> {
    let Prices { catalog, book, period } = prices;
    let building = world.buildings.get(building_id).ok_or_else(|| format!("no building {building_id} to value the stock of"))?;
    let roles = catalog.roles(&building.kind).map_err(|error| format!("{error:?}"))?;
    let categories: BTreeSet<&str> = roles
        .iter()
        .filter(|role| matches!(role["role"].as_str(), Some("producer" | "hub" | "distributor")))
        .flat_map(|role| role["categories"].as_array().into_iter().flatten())
        .filter_map(Value::as_str)
        .collect();
    let mut value = 0;
    for category in categories {
        let held = building.stocks.get(category).copied().unwrap_or(0);
        if held <= 0 || catalog.is_service(category).map_err(|error| format!("{error:?}"))? {
            continue;
        }
        let cost = book
            .stock_unit_cost(catalog, building_id, &building.kind, category, *period)
            .map_err(|error| format!("the cost of {category} at {building_id}: {error:?}"))?;
        value += held * cost;
    }
    Ok(value)
}

/// The price of every good with a value and every service, seller by seller.
pub fn city_prices(catalogs: &Value, world: &World, transactions: &Value, turn: i64, days_per_month: i64) -> Result<Vec<SellerPrice>, String> {
    let Prices { catalog, book, period } = open_prices(catalogs, world, transactions, turn, days_per_month, None)?;

    let mut prices = Vec::new();
    for stage in ["producer", "hub", "distributor"] {
        for (id, building) in &world.buildings {
            // Every entry of the role: a market holds one per thing it sells.
            let roles = catalog.roles(&building.kind).map_err(|error| format!("{error:?}"))?;
            let categories: BTreeSet<&str> = roles
                .iter()
                .filter(|role| role["role"] == stage)
                .flat_map(|role| role["categories"].as_array().into_iter().flatten())
                .filter_map(Value::as_str)
                .collect();
            for category in categories {
                let priced = catalog.is_service(category).map_err(|error| format!("{error:?}"))?
                    || catalog.base_value(category).map_err(|error| format!("{error:?}"))? > 0;
                if !priced {
                    continue;
                }
                let price = book
                    .selling_price(&catalog, id, &building.kind, category, period)
                    .map_err(|error| format!("the price of {category} at {id}: {error:?}"))?;
                prices.push(SellerPrice { stage, building_id: id.clone(), category: category.to_owned(), price });
            }
        }
    }
    Ok(prices)
}
