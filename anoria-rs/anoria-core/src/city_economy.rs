//! What the rest of the city tells a turn (`Economy`), read at a city's turn: the prices of `city_prices.rs`, the money of the journal, the
//! deliveries, the service cut-offs and the citizens' health. What the turn then spends is taken off (`note`).

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::city_prices::Prices;
use crate::collect::Sellers;
use crate::distribute::{Handed, Households};
use crate::journal::Journal;
use crate::ledger::cash_of;
use crate::people::Citizens;
use crate::price::{PriceCatalog, PriceError};
use crate::serving::Market;
use crate::turn::{Economy, Event};
use crate::world::World;

const MONTHS_PER_YEAR: i64 = 12;

/// What the host has to tell: none of it can be read from the city's files.
#[derive(Debug, Clone, Default)]
pub struct Given {
    /// The world price index of each imported good this month (the game draws it).
    pub world_index: BTreeMap<String, f64>,
    /// The import duty in force on each good, a rate.
    pub import_duty: BTreeMap<String, f64>,
    /// The VAT in force on each good, in percent: nil while nobody can collect it.
    pub vat_rates: BTreeMap<String, f64>,
}

/// What the turn has spent so far, in centimes.
#[derive(Debug, Default)]
struct Spent {
    /// Added to an account's cash (a house's `…/particulier`, or a company's).
    cash: BTreeMap<String, i64>,
    /// What a building has bought of its suppliers, not yet paid.
    bought: BTreeMap<String, i64>,
}

pub struct CityEconomy<'a> {
    catalogs: &'a Value,
    prices: &'a Prices,
    journal: &'a Journal,
    hamlet_id: String,
    days_per_month: i64,
    kinds: BTreeMap<String, String>,
    deliveries: &'a [Value],
    health: BTreeMap<String, (f64, u32)>,
    given: Given,
    spent: RefCell<Spent>,
}

/// The files of a city a turn's economy is read from.
pub struct CityFiles<'a> {
    pub catalogs: &'a Value,
    pub city: &'a Value,
    pub transactions: &'a Value,
}

/// What one house paid for one good in a delivery (`purchasesOfDeliveries`), in centimes.
pub(crate) struct Purchased<'t> {
    pub house: &'t str,
    pub good: &'t str,
    pub units: i64,
    pub paid: i64,
    /// The VAT inside the price paid (`splitVatIncluded`).
    pub vat: i64,
}

/// A delivery's purchases: one per house and good, whatever the prices of its units. A service is billed later, not on delivery.
pub(crate) fn purchases_of<'t>(
    catalog: &PriceCatalog,
    vat_rates: &BTreeMap<String, f64>,
    transfers: &'t [Handed],
) -> Result<Vec<Purchased<'t>>, PriceError> {
    let mut purchases: Vec<Purchased> = Vec::new();
    for handed in transfers {
        let Some(unit_price) = handed.unit_price else { continue };
        if handed.amount <= 0 || catalog.is_service(&handed.category)? {
            continue;
        }
        let (house, good) = (handed.consumer_id.as_str(), handed.category.as_str());
        let at = match purchases.iter().position(|one| one.house == house && one.good == good) {
            Some(at) => at,
            None => {
                purchases.push(Purchased { house, good, units: 0, paid: 0, vat: 0 });
                purchases.len() - 1
            }
        };
        purchases[at].units += handed.amount;
        purchases[at].paid += handed.amount * unit_price;
    }
    for one in &mut purchases {
        let rate = vat_rates.get(one.good).ok_or_else(|| error(format!("no VAT rate for {}", one.good)))?;
        let points = (rate * 100.0).round() as i64;
        let whole = 10_000 + points;
        one.vat = (2 * one.paid * points + whole) / (2 * whole);
    }
    Ok(purchases)
}

fn error(message: impl Into<String>) -> PriceError {
    PriceError::new(message.into())
}

impl<'a> CityEconomy<'a> {
    /// The health of the people who live in the city today, in place of the export's.
    pub fn with_health(mut self, citizens: &Citizens) -> Self {
        self.health = citizens
            .iter()
            .filter(|(_, residents)| !residents.is_empty())
            .map(|(house, residents)| (house.clone(), (residents.iter().map(|citizen| citizen.health).sum(), residents.len() as u32)))
            .collect();
        self
    }

    pub fn new(files: &CityFiles<'a>, world: &World, journal: &'a Journal, given: Given, prices: &'a Prices) -> Result<Self, String> {
        let config = &files.city["config"];
        let figure = |name: &str| config[name].as_i64().ok_or_else(|| format!("the city export gives no {name}"));
        let days_per_month = figure("daysPerMonth")?;
        let deliveries = files.transactions.as_array().ok_or("the deliveries are not a list")?;

        let mut health: BTreeMap<String, (f64, u32)> = BTreeMap::new();
        let mut hamlets = BTreeSet::new();
        for citizen in files.city["citizens"].as_array().ok_or("the city export lists no citizen")? {
            let wrong = || format!("a citizen has no home, hamlet or health: {citizen}");
            let house = citizen["houseId"].as_str().ok_or_else(wrong)?;
            hamlets.insert(citizen["hamletId"].as_str().ok_or_else(wrong)?);
            let sum = health.entry(house.to_owned()).or_default();
            sum.0 += citizen["health"].as_f64().ok_or_else(wrong)?;
            sum.1 += 1;
        }
        let [hamlet_id] = hamlets.into_iter().collect::<Vec<_>>()[..] else {
            return Err("a turn is read for one hamlet, the city's citizens live in several or none".to_owned());
        };
        Ok(Self {
            catalogs: files.catalogs,
            prices,
            journal,
            hamlet_id: hamlet_id.to_owned(),
            days_per_month,
            kinds: world.buildings.iter().map(|(id, building)| (id.clone(), building.kind.clone())).collect(),
            deliveries,
            health,
            given,
            spent: RefCell::default(),
        })
    }

    /// An account's cash now: the journal's, and what the turn has moved since.
    pub fn cash(&self, account: &str) -> i64 {
        cash_of(self.journal, &self.hamlet_id, account) + self.spent.borrow().cash.get(account).copied().unwrap_or(0)
    }

    fn buy(&self, buyer_id: &str, category: &str, value: i64) -> Result<(), PriceError> {
        if !self.prices.catalog.is_service(category)? {
            *self.spent.borrow_mut().bought.entry(buyer_id.to_owned()).or_default() += value;
        }
        Ok(())
    }

    /// What a building bought and sold of goods in a month, in centimes.
    fn trade_of(&self, building_id: &str, month: i64) -> Result<(i64, i64), PriceError> {
        let (mut bought, mut sold) = (0.0, 0.0);
        for row in self.deliveries {
            let kind = row["transactionType"].as_str().unwrap_or("");
            if !["source_to_hub", "source_to_distributor", "hub_to_building", "distributor_to_consumer"].contains(&kind) {
                continue;
            }
            let wrong = || error(format!("a delivery is missing a figure: {row}"));
            if row["year"].as_i64().ok_or_else(wrong)? * MONTHS_PER_YEAR + row["month"].as_i64().ok_or_else(wrong)? != month {
                continue;
            }
            let Some(good) = row["foodType"].as_str() else { continue };
            if self.prices.catalog.is_service(good)? {
                continue;
            }
            let buys = kind != "distributor_to_consumer" && row["toId"].as_str() == Some(building_id);
            let sells = kind != "source_to_hub" && row["fromId"].as_str() == Some(building_id);
            if buys || sells {
                let value = row["quantity"].as_f64().ok_or_else(wrong)? * row["price"].as_f64().ok_or_else(wrong)?;
                bought += if buys { value } else { 0.0 };
                sold += if sells { value } else { 0.0 };
            }
        }
        Ok(((bought * 100.0).round() as i64, (sold * 100.0).round() as i64))
    }

    /// The landed price of a unit imported from a city, in centimes; `None` when that city does not offer the good.
    fn import_price(&self, city_id: &str, good: &str) -> Result<Option<f64>, PriceError> {
        let cities = self.catalogs["trade"]["TRADE_CATALOG"].as_array().ok_or_else(|| error("the catalogs give no trade partner"))?;
        let offers = cities.iter().find(|city| city["cityId"] == city_id).and_then(|city| city["offers"].as_array());
        let Some(offer) = offers.and_then(|offers| offers.iter().find(|offer| offer["good"] == good)) else { return Ok(None) };
        let figure = |value: Option<f64>, what: &str| value.ok_or_else(|| error(format!("no {what} of {good} from {city_id}")));
        let quantity = figure(offer["quantityPerOrder"].as_f64(), "quantity per order")?;
        let reference = figure(self.catalogs["derived"]["worldReferencePrices"][good].as_f64(), "world reference price")?;
        let delivery = self.prices.catalog.import_delivery(
            city_id,
            good,
            figure(offer["baseMultiplier"].as_f64(), "premium")?,
            quantity,
            figure(self.given.import_duty.get(good).copied(), "import duty")?,
            figure(self.given.world_index.get(good).copied(), "world price index")?,
            (reference * 100.0).round() as i64,
        )?;
        Ok(Some(delivery.sale as f64 / quantity))
    }
}

impl Sellers for CityEconomy<'_> {
    fn selling_price(&self, world: &World, source_id: &str, category: &str) -> Result<i64, PriceError> {
        let source = world.buildings.get(source_id).ok_or_else(|| error(format!("no building {source_id} to sell {category}")))?;
        self.prices.book.selling_price(&self.prices.catalog, source_id, &source.kind, category, self.prices.period)
    }
}

impl Market for CityEconomy<'_> {
    fn lot_price(&self, world: &World, lot_key: &str, category: &str, turn: i64) -> Result<Option<f64>, PriceError> {
        // A turn's month, counted from the start of the game, is the price book's.
        if turn / self.days_per_month != i64::from(self.prices.period.key()) {
            return Err(error(format!("turn {turn} is not in the month the price book is open for")));
        }
        let producer = lot_key.split('|').next().unwrap_or("");
        if let Some(city_id) = producer.strip_prefix("city:") {
            return self.import_price(city_id, category);
        }
        if !world.buildings.contains_key(producer) {
            return Ok(None);
        }
        Ok(Some(self.selling_price(world, producer, category)? as f64))
    }

    fn external_clients(&self, category: &str) -> Vec<String> {
        let cities = self.catalogs["trade"]["TRADE_CATALOG"].as_array();
        cities
            .into_iter()
            .flatten()
            .filter(|city| city["wants"].as_array().is_some_and(|wants| wants.iter().any(|want| want["merchantGood"] == category)))
            .filter_map(|city| city["cityId"].as_str().map(|id| format!("city:{id}")))
            .collect()
    }
}

impl Households for CityEconomy<'_> {
    fn funds_of(&self, consumer_id: &str) -> Result<i64, PriceError> {
        Ok(self.cash(&format!("{consumer_id}/particulier")))
    }

    fn is_service_cut_off(&self, house_id: &str, service: &str, year: i64, month_index: i64) -> Result<bool, PriceError> {
        Ok(self.deliveries.iter().any(|row| {
            row["transactionType"] == "service_cutoff"
                && row["toId"] == house_id
                && row["foodType"] == service
                && row["year"].as_i64() == Some(year)
                && row["month"].as_i64() == Some(month_index)
        }))
    }

    fn order(&self, rule: &str, houses: &[(&str, i64)]) -> Result<Vec<String>, PriceError> {
        if rule != "lowestHealth" {
            return Err(error(format!("the service queue knows no rule \"{rule}\"")));
        }
        // A house nobody lives in comes after all the others.
        let average = |house: &str| self.health.get(house).map_or(f64::INFINITY, |(sum, people)| sum / f64::from(*people));
        let mut queue: Vec<&str> = houses.iter().map(|(id, _)| *id).collect();
        queue.sort_by(|a, b| average(a).total_cmp(&average(b)).then_with(|| a.cmp(b)));
        Ok(queue.into_iter().map(str::to_owned).collect())
    }
}

impl Economy for CityEconomy<'_> {
    fn purchasing_power(&self, buyer_id: &str) -> Result<i64, PriceError> {
        let kind = self.kinds.get(buyer_id).ok_or_else(|| error(format!("the purchasing power of {buyer_id} was asked, but no such building stands")))?;
        let unlimited = self.prices.catalog.roles(kind)?.iter().any(|role| role["role"] == "hub" && role["unlimitedSupplierCredit"] == true);
        if unlimited {
            return Ok(i64::MAX);
        }
        let stage = self.prices.catalog.stage_of(kind)?.name();
        let months = self.catalogs["valueChain"]["SUPPLIER_CREDIT_MONTHS_BY_STAGE"][stage]
            .as_i64()
            .filter(|months| *months > 0)
            .ok_or_else(|| error(format!("{kind} buys at a stage with no supplier credit declared")))?;
        let month = i64::from(self.prices.period.year) * MONTHS_PER_YEAR + i64::from(self.prices.period.month_index);
        let committed = self.trade_of(buyer_id, month)?.0 + self.spent.borrow().bought.get(buyer_id).copied().unwrap_or(0);
        let mut credit = 0;
        for back in 1..=months {
            credit += self.trade_of(buyer_id, month - back)?.1;
        }
        Ok((self.cash(buyer_id) + credit - committed).max(0))
    }

    fn note(&self, world: &World, event: &Event) -> Result<(), PriceError> {
        match event {
            Event::InputPurchase(bought) => {
                let price = self.selling_price(world, &bought.hub_id, &bought.category)?;
                self.buy(&bought.buyer_id, &bought.category, bought.quantity * price)?;
            }
            Event::Collected { hub_id, transfers } => {
                for transfer in transfers {
                    let price = self.selling_price(world, &transfer.source_id, &transfer.category)?;
                    self.buy(hub_id, &transfer.category, transfer.amount * price)?;
                }
            }
            Event::Restocked { distributor_id, transfers } => {
                for transfer in transfers {
                    self.buy(distributor_id, &transfer.category, transfer.amount * transfer.unit_price)?;
                }
            }
            // A good is paid on delivery: the house pays the shelf price, the seller receives it without the VAT. A service is billed later.
            Event::Delivered { distributor_id, transfers } => {
                for bought in purchases_of(&self.prices.catalog, &self.given.vat_rates, transfers)? {
                    let mut spent = self.spent.borrow_mut();
                    *spent.cash.entry(format!("{}/particulier", bought.house)).or_default() -= bought.paid;
                    *spent.cash.entry(distributor_id.clone()).or_default() += bought.paid - bought.vat;
                }
            }
            Event::Spoiled { .. } | Event::Consumed { .. } => {}
        }
        Ok(())
    }
}
