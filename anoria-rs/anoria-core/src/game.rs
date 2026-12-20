//! A game the server holds: the city, its journal and deliveries, and the days played on them. A day is the supply's turn; what it sold is
//! written to the journal as the game writes it (`RecordConsumerPurchases.js`) and its deliveries are kept. Wages, bills and the month's
//! accounts are not played: a day past the starting month is refused.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::city::world_from_export;
use crate::city_economy::{CityEconomy, CityFiles, Given, Purchased, purchases_of};
use crate::city_prices::{Prices, calendar_of, open_prices};
use crate::collect::Sellers;
use crate::harvest::Conditions;
use crate::journal::Journal;
use crate::ledger::{Chart, Date, Outcome, Request, record};
use crate::price::PriceCatalog;
use crate::turn::{Event, Turn, run};
use crate::world::World;

/// What the game draws or derives for one month and the server cannot yet: read from the game's recording of that month.
#[derive(Debug, Clone)]
pub struct Month {
    pub given: Given,
    pub yield_factors: BTreeMap<String, f64>,
    pub open_deals: Vec<String>,
    /// The goods whose lack of a seller nearby a house is told of.
    pub reach_categories: Vec<String>,
    /// The goods of each need the houses use up.
    pub needs: Vec<Vec<String>>,
}

impl Month {
    pub fn from_json(recorded: &Value) -> Result<Self, String> {
        let missing = |name: &str| format!("the month's conditions give no {name}");
        let figures = |name: &str| -> Result<BTreeMap<String, f64>, String> {
            let entries = recorded[name].as_object().ok_or_else(|| missing(name))?;
            entries.iter().map(|(key, value)| Ok((key.clone(), value.as_f64().ok_or_else(|| missing(name))?))).collect()
        };
        let names = |value: &Value, name: &str| -> Result<Vec<String>, String> {
            let list = value.as_array().ok_or_else(|| missing(name))?;
            list.iter().map(|item| item.as_str().map(str::to_owned).ok_or_else(|| missing(name))).collect()
        };
        let needs = recorded["needs"].as_array().ok_or_else(|| missing("needs"))?;
        Ok(Self {
            given: Given { world_index: figures("worldIndex")?, import_duty: figures("importDuty")?, vat_rates: figures("vatRates")? },
            yield_factors: figures("yieldFactors")?,
            open_deals: names(&recorded["openDeals"], "openDeals")?,
            reach_categories: names(&recorded["reachCategories"], "reachCategories")?,
            needs: needs.iter().map(|need| names(need, "needs")).collect::<Result<_, _>>()?,
        })
    }
}

pub struct Game {
    catalogs: Value,
    city: Value,
    /// The deliveries, the city's and those of the days played.
    transactions: Value,
    month: Month,
    prices: Prices,
    chart: Chart,
    hamlet_id: String,
    days_per_month: i64,
    pub world: World,
    pub journal: Journal,
    /// The last turn played (the city's own before any).
    pub turn: i64,
}

impl Game {
    pub fn new(catalogs: Value, city: Value, transactions: Value, journal: Journal, month: Month) -> Result<Self, String> {
        let figure = |name: &str| city["config"][name].as_i64().ok_or_else(|| format!("the city export gives no {name}"));
        let (turn, days_per_month) = (figure("turn")?, figure("daysPerMonth")?);
        let catalog = PriceCatalog::from_export(&catalogs).map_err(|error| format!("{error:?}"))?;
        let world = world_from_export(&city, &catalog)?;
        let prices = open_prices(&catalogs, &world, &transactions, turn, days_per_month)?;
        let chart = Chart::from_json(&catalogs).map_err(|error| format!("{error:?}"))?;
        let hamlet_id = city["citizens"][0]["hamletId"].as_str().ok_or("the city's citizens name no hamlet")?.to_owned();
        Ok(Self { catalogs, city, transactions, month, prices, chart, hamlet_id, days_per_month, world, journal, turn })
    }

    /// Plays the next day; returns the rows of its deliveries.
    pub fn play_day(&mut self) -> Result<Vec<Value>, String> {
        let turn = self.turn + 1;
        let date = calendar_of(&self.catalogs, turn, self.days_per_month)?;
        if (date.year, date.month_index) != (i64::from(self.prices.period.year), i64::from(self.prices.period.month_index)) {
            return Err(format!("turn {turn} opens a new month: the server does not play the month's accounts (wages, bills) yet"));
        }
        let conditions = Conditions {
            yield_factors: self.month.yield_factors.iter().map(|(good, factor)| (("climate".to_owned(), good.clone()), *factor)).collect(),
            open_deals: self.month.open_deals.iter().cloned().collect(),
        };
        let day = Turn {
            calendar: &date,
            day_in_month: turn % self.days_per_month + 1,
            days_per_month: self.days_per_month as u32,
            conditions: &conditions,
            reach_categories: &self.month.reach_categories,
            needs: &self.month.needs,
        };
        // Played on a copy: a day that fails leaves the city as it was.
        let mut world = self.world.clone();
        let (events, rows) = {
            let files = CityFiles { catalogs: &self.catalogs, city: &self.city, transactions: &self.transactions };
            let economy = CityEconomy::new(&files, &world, &self.journal, self.month.given.clone(), &self.prices)?;
            let events = run(&self.prices.catalog, &mut world, &economy, &day).map_err(|error| format!("turn {turn}: {error:?}"))?;
            let rows = self.rows_of(&events, &economy, &world, date.year, date.month_index)?;
            (events, rows)
        };
        let stamp = Date { turn: turn as u32, year: date.year as u32, month_index: date.month_index as u8 };
        self.book_sales(&events, stamp)?;
        self.transactions.as_array_mut().ok_or("the deliveries are not a list")?.extend(rows.iter().cloned());
        self.world = world;
        self.turn = turn;
        Ok(rows)
    }

    /// The deliveries of a day, as the game traces them.
    fn rows_of(&self, events: &[Event], economy: &CityEconomy, world: &World, year: i64, month: i64) -> Result<Vec<Value>, String> {
        let price = |seller: &str, good: &str| economy.selling_price(world, seller, good).map_err(|error| format!("{error:?}"));
        let mut rows = Vec::new();
        let mut row = |kind: &str, from: &str, to: &str, good: &str, quantity: i64, centimes: i64| {
            rows.push(json!({
                "transactionType": kind, "fromId": from, "toId": to, "foodType": good,
                "quantity": quantity, "price": centimes as f64 / 100.0, "year": year, "month": month,
            }));
        };
        for event in events {
            match event {
                Event::InputPurchase(bought) => {
                    let unit = price(&bought.hub_id, &bought.category)?;
                    row("hub_to_building", &bought.hub_id, &bought.buyer_id, &bought.category, bought.quantity, unit);
                }
                Event::Collected { hub_id, transfers } => {
                    for t in transfers {
                        let unit = price(&t.source_id, &t.category)?;
                        row("source_to_hub", &t.source_id, hub_id, &t.category, t.amount, unit);
                    }
                }
                Event::Restocked { distributor_id, transfers } => {
                    for t in transfers {
                        row("source_to_distributor", &t.source_id, distributor_id, &t.category, t.amount, t.unit_price);
                    }
                }
                Event::Delivered { distributor_id, transfers } => {
                    for t in transfers {
                        let unit = match t.unit_price {
                            Some(unit) => unit,
                            None => price(distributor_id, &t.category)?,
                        };
                        row("distributor_to_consumer", distributor_id, &t.consumer_id, &t.category, t.amount, unit);
                    }
                }
                Event::Spoiled { .. } | Event::Consumed { .. } => {}
            }
        }
        Ok(rows)
    }

    /// Each good a house received is paid: the house the shelf price, the seller the price without VAT, the State the VAT.
    fn book_sales(&mut self, events: &[Event], date: Date) -> Result<(), String> {
        for event in events {
            let Event::Delivered { distributor_id, transfers } = event else { continue };
            let purchases = purchases_of(&self.prices.catalog, &self.month.given.vat_rates, transfers).map_err(|error| format!("{error:?}"))?;
            for Purchased { house, good, units, paid, vat } in purchases {
                let key = format!("{}:{distributor_id}:{house}:{good}:{}", date.turn, self.hamlet_id);
                let seller = Some(distributor_id.clone());
                let house = Some(house.to_owned());
                let lines = [
                    ("consumer_purchase", paid, seller.clone(), house.clone(), Some("particulier".to_owned()), seller.clone(), Some(good.to_owned())),
                    ("producer_revenue", paid - vat, seller.clone(), seller.clone(), None, house.clone(), None),
                    ("vat", vat, None, None, None, None, None),
                ];
                for (kind, amount, building_instance_id, account_building_id, account_kind, counterparty, resource) in lines {
                    // A line of nothing is not written.
                    if amount <= 0 {
                        continue;
                    }
                    let request = Request {
                        kind: kind.to_owned(),
                        amount,
                        description: format!("{kind} {good} x{units}"),
                        business_key: Some(format!("{key}:{kind}")),
                        building_instance_id,
                        account_building_id,
                        account_kind,
                        counterparty,
                        transaction_id: Some(format!("consumer:{key}")),
                        resource,
                        ..Request::default()
                    };
                    match record(&mut self.journal, &self.chart, &self.hamlet_id, date, request).map_err(|error| format!("{error:?}"))? {
                        // A second delivery of the same good to the same house in a day has the same key: written once, as in the game.
                        Outcome::Written | Outcome::Duplicate => {}
                        Outcome::TreasuryInsufficient => return Err(format!("the {kind} line of {key} was refused by the Treasury")),
                    }
                }
            }
        }
        Ok(())
    }
}
