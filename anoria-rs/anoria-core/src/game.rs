//! A game the server holds: the city, its journal and deliveries, and the days played on them. A day is the supply's turn; what it sold is
//! written to the journal as the game writes it (`RecordConsumerPurchases.js`) and its deliveries are kept. With the hamlet's choices
//! (`choices.rs`), the first day of a month opens it and settles the month before (`month_play.rs`), across a year's end too. After its supply, each
//! day grows the houses, judges their health on the month's last day and shares the workers out again. Not played yet: the loans' instalments.

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Value, json};

use crate::city::{citizens_from_export, world_from_export};
use crate::city_economy::{CityEconomy, CityFiles, Given, Purchased, purchases_of};
use crate::chance::Chance;
use crate::choices::Choices;
use crate::city_trade::{Duties, TradeLine, TradeState, Traded, Trading};
use crate::city_prices::{Prices, calendar_of, open_prices, stock_value};
use crate::health::{Month as HealthMonth, evolve_health};
use crate::meals::{MealsDay, feed_houses};
use crate::housing::{Evolution, evolve_houses, run_daily_departures, run_monthly_departures, watch_wealthy};
use crate::immigration::{Emigration, ExplorersDay, pay_explorers, populations, send_explorers, settle_emigration, welcome_groups};
use crate::month_play::write_off_vacant_rents;
use crate::price::PriceError;
use crate::rates::MONTHS_PER_YEAR;
use crate::rents::rent_arrears_months;
use crate::collect::Sellers;
use crate::employment::{SkillMarket, StaffingRule, distribute_workers, staffing_plan};
use crate::mortgages::{Books, house_price, household_money, mortgage_missed_months, mortgages_of, property_company, seller_of};
use crate::people::{Citizens, house_ids};
use crate::rules::{WageMove, crop_harvest_factor};
use crate::harvest::Conditions;
use crate::journal::Journal;
use crate::ledger::{Chart, Date, Outcome, Request, cash_of, record, state_cash};
use crate::month_play::{Closing, MonthPrices, MonthSettings, play_month};
use crate::price::PriceCatalog;
use crate::sites::{Site, SiteDay, site_demands, treasury_spent, work_sites};
use crate::turn::{Event, Turn, run};
use crate::world::World;

/// What a month is played under. The starting one is read from the game's recording; the server then derives the taxes and draws the
/// world's prices itself (`choices.rs`), and keeps the rest.
#[derive(Debug, Clone)]
pub struct Month {
    pub given: Given,
    pub yield_factors: BTreeMap<String, f64>,
    pub deal_volumes: BTreeMap<String, i64>,
    /// The goods whose lack of a seller nearby a house is told of.
    pub reach_categories: Vec<String>,
    /// The goods of each need the houses use up.
    pub needs: Vec<Vec<String>>,
    /// How the player staffs each type of workplace.
    pub staffing: Vec<StaffingRule>,
    /// The mode that has defeat: hunger and poor health kill.
    pub lose_mode: bool,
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
            deal_volumes: figures("dealVolumes")?.into_iter().map(|(good, volume)| (good, volume as i64)).collect(),
            reach_categories: names(&recorded["reachCategories"], "reachCategories")?,
            needs: needs.iter().map(|need| names(need, "needs")).collect::<Result<_, _>>()?,
            staffing: staffing_plan(&recorded["staffing"])?,
            lose_mode: recorded["loseMode"].as_bool().ok_or_else(|| missing("loseMode"))?,
        })
    }
}

/// What the game recorded of the player's hamlet: with it the server opens its months by itself.
struct Standing {
    choices: Choices,
    /// The settings a month is settled with, the wages the market has moved included.
    settings: MonthSettings,
}

/// The price book of the month being settled.
struct Booked<'a> {
    prices: &'a Prices,
    world: &'a World,
}

impl Booked<'_> {
    fn price(&self, building: &str, category: &str) -> Result<f64, String> {
        let found = self.world.buildings.get(building).ok_or_else(|| format!("no building {building} to price {category}"))?;
        let Prices { catalog, book, period } = self.prices;
        let centimes = book.selling_price(catalog, building, &found.kind, category, *period).map_err(|error| format!("{error:?}"))?;
        Ok(centimes as f64 / 100.0)
    }
}

impl MonthPrices for Booked<'_> {
    fn service(&self, building: &str, service: &str) -> Result<f64, String> {
        self.price(building, service)
    }

    fn spoiled(&self, building: &str, good: &str) -> Result<f64, String> {
        self.price(building, good)
    }

    fn stock_value(&self, building: &str) -> Result<i64, String> {
        stock_value(self.prices, self.world, building)
    }
}

pub struct Game {
    catalogs: Value,
    city: Value,
    /// The deliveries, the city's and those of the days played.
    transactions: Value,
    month: Month,
    standing: Option<Standing>,
    /// The hamlet's trade with the partner cities; none while it was not given.
    trade: Option<TradeState>,
    prices: Prices,
    chart: Chart,
    hamlet_id: String,
    days_per_month: i64,
    pub world: World,
    pub citizens: Citizens,
    /// The construction sites, the finished ones until the game has put their building on the map.
    pub sites: Vec<Site>,
    chance: RefCell<Box<dyn Chance>>,
    pub journal: Journal,
    /// The wages the labour market moved at the last month settled.
    pub wage_moves: Vec<WageMove>,
    /// The labour market those moves answer.
    pub wage_market: Vec<SkillMarket>,
    /// Who died or left the world in the last day played.
    pub health_deaths: i64,
    pub suicides: i64,
    /// The partner city of the day's trade lines, by their place in the journal.
    pub partners: BTreeMap<usize, String>,
    /// What the last day's month left for the game: the buildings whose upkeep was not paid, what the State left unpaid (centimes),
    /// and the year the housing tax had no collector.
    pub neglected: Vec<String>,
    pub state_unpaid: BTreeMap<String, i64>,
    pub tax_uncollected: Option<i64>,
    /// The last turn played (the city's own before any).
    pub turn: i64,
}

impl Game {
    pub fn new(
        catalogs: Value,
        mut city: Value,
        transactions: Value,
        journal: Journal,
        month: Month,
        chance: Box<dyn Chance>,
    ) -> Result<Self, String> {
        // The game lists its buildings by instance id (their key in its database), and a month is settled in that order: the centimes a
        // share leaves over go to the last payer. A saved city lists them in any order.
        city["buildings"]
            .as_array_mut()
            .ok_or("the city's buildings are not a list")?
            .sort_by(|left, right| left["instanceId"].as_str().cmp(&right["instanceId"].as_str()));
        let figure = |name: &str| city["config"][name].as_i64().ok_or_else(|| format!("the city export gives no {name}"));
        let (turn, days_per_month) = (figure("turn")?, figure("daysPerMonth")?);
        let catalog = PriceCatalog::from_export(&catalogs).map_err(|error| format!("{error:?}"))?;
        let world = world_from_export(&city, &catalog)?;
        let prices = open_prices(&catalogs, &world, &transactions, turn, days_per_month, None)?;
        let chart = Chart::from_json(&catalogs).map_err(|error| format!("{error:?}"))?;
        let hamlet_id = city["config"]["hamletId"].as_str().ok_or("the city names no hamlet")?.to_owned();
        let citizens = citizens_from_export(&city)?;
        let sites = Vec::new();
        let wage_moves = Vec::new();
        Ok(Self { catalogs, city, transactions, month, standing: None, trade: None, prices, chart, hamlet_id, days_per_month, world, citizens, sites, chance: RefCell::new(chance), journal, wage_moves, wage_market: Vec::new(), health_deaths: 0, suicides: 0, partners: BTreeMap::new(), neglected: Vec::new(), state_unpaid: BTreeMap::new(), tax_uncollected: None, turn })
    }

    /// Takes what the game recorded of the hamlet at a month's opening (`tests/parity/prefabMonth.test.js`), so that the game can leave
    /// its starting month.
    pub fn with_choices(mut self, recorded: &Value) -> Result<Self, String> {
        self.standing =
            Some(Standing { choices: Choices::from_json(&recorded["choices"])?, settings: MonthSettings::from_json(recorded)? });
        self.journal.mortgage_fund = recorded["mortgageFund"].as_f64().map(|euros| (euros * 100.0).round() as i64).ok_or("the month's settings give no mortgageFund")?;
        // The book of the running month, at the wages the market has moved.
        let pay = self.standing.as_ref().map(|standing| standing.settings.pay());
        self.prices = open_prices(&self.catalogs, &self.world, &self.transactions, self.turn, self.days_per_month, pay)?;
        Ok(self)
    }

    /// Takes the hamlet's construction sites.
    pub fn with_sites(mut self, recorded: &Value) -> Result<Self, String> {
        self.sites = recorded.as_array().ok_or("the construction sites are not a list")?.iter().map(Site::from_json).collect::<Result<_, _>>()?;
        Ok(self)
    }

    /// Takes the hamlet's trade with the partner cities: it is played on each month's last day, and says which deals are open. It reads the
    /// customs the player set, so it comes with their choices.
    pub fn with_trade(mut self, recorded: &Value) -> Result<Self, String> {
        if self.standing.is_none() {
            return Err("the trade needs the hamlet's choices: its customs duties".to_owned());
        }
        self.trade = Some(TradeState::from_json(recorded)?);
        Ok(self)
    }

    /// The ids of the houses, tents included.
    pub fn houses(&self) -> Result<Vec<String>, String> {
        house_ids(&self.prices.catalog, &self.world).map_err(|error| format!("{error:?}"))
    }

    /// The deliveries, those of the days played last.
    pub fn transactions(&self) -> &[Value] {
        self.transactions.as_array().map_or(&[], Vec::as_slice)
    }

    /// What the months have drawn that the game keeps (`Choices::drawn`).
    pub fn drawn(&self) -> Option<Value> {
        self.standing.as_ref().map(|standing| standing.choices.drawn())
    }

    pub fn trade(&self) -> Option<&TradeState> {
        self.trade.as_ref()
    }

    /// The name a month's journal lines give it.
    fn month_name(&self, month_index: i64) -> Result<&str, String> {
        let name = usize::try_from(month_index).ok().and_then(|at| self.catalogs["derived"]["monthNames"][at].as_str());
        name.ok_or_else(|| format!("the catalogs name no month {month_index}"))
    }

    /// Plays the next day; returns the rows of its deliveries.
    pub fn play_day(&mut self) -> Result<Vec<Value>, String> {
        let turn = self.turn + 1;
        (self.wage_moves, self.wage_market) = (Vec::new(), Vec::new());
        self.partners.clear();
        (self.neglected, self.state_unpaid, self.tax_uncollected) = (Vec::new(), BTreeMap::new(), None);
        let date = calendar_of(&self.catalogs, turn, self.days_per_month)?;
        let opens = (date.year, date.month_index) != (i64::from(self.prices.period.year), i64::from(self.prices.period.month_index));
        if opens && self.standing.is_none() {
            return Err(format!("turn {turn} opens a month and the hamlet's choices were not recorded: the server cannot play it"));
        }
        // The month that opens has its own price book; the one being left still prices what is settled.
        let pay = self.standing.as_ref().map(|standing| standing.settings.pay());
        let opened = if opens {
            Some(open_prices(&self.catalogs, &self.world, &self.transactions, turn, self.days_per_month, pay)?)
        } else {
            None
        };
        let prices = opened.as_ref().unwrap_or(&self.prices);
        // The taxes in force follow the city; the world's prices move when a month opens.
        let mut month = self.month.clone();
        let mut choices = self.standing.as_ref().map(|standing| standing.choices.clone());
        let mut duties = None;
        if let Some(choices) = choices.as_mut() {
            let failed = |error: PriceError| format!("turn {turn}: {error:?}");
            if opens {
                let month_key = date.year * 12 + date.month_index;
                let mut random = || Ok(self.chance.borrow_mut().draw());
                let mut world_climate = || Ok(self.chance.borrow_mut().world_climate_draw());
                month.given.world_index = choices.world_prices(&prices.catalog, month_key, &mut random, &mut world_climate).map_err(failed)?;
                // A new year has its own climate, and the crops yield what it lets them.
                let mut climate = || Ok(self.chance.borrow_mut().climate_draw());
                if let Some(year_factor) = choices.new_climate(&prices.catalog, date.year, &mut climate).map_err(failed)? {
                    for (good, factor) in month.yield_factors.iter_mut() {
                        *factor = crop_harvest_factor(&prices.catalog, good, year_factor).map_err(failed)?;
                    }
                }
            }
            let force = choices.in_force(&prices.catalog, &self.world, &self.journal).map_err(failed)?;
            month.given.vat_rates = force.vat_rates;
            month.given.import_duty = force.import_duty;
            duties = Some(Duties { export: force.export_duty, import: month.given.import_duty.clone() });
        }
        // With the trade given, which deals are open is told by the partners; without it, the month says.
        let mut deal_volumes = month.deal_volumes.clone();
        if let (Some(state), Some(duties)) = (&self.trade, &duties) {
            let files = CityFiles { catalogs: &self.catalogs, city: &self.city, transactions: &self.transactions };
            let economy = CityEconomy::new(&files, &self.world, &self.journal, month.given.clone(), prices)?;
            let trading = Trading {
                catalogs: &self.catalogs,
                catalog: &prices.catalog,
                market: &economy,
                duties,
                world_index: &month.given.world_index,
                calendar: &date,
                turn,
                days_per_month: self.days_per_month,
            };
            deal_volumes = trading.deal_volumes(&self.world, state).map_err(|error| format!("turn {turn}: {error:?}"))?;
        }
        let conditions = Conditions {
            yield_factors: month.yield_factors.iter().map(|(good, factor)| (("climate".to_owned(), good.clone()), *factor)).collect(),
            deal_volumes,
        };
        let day = Turn {
            calendar: &date,
            day_in_month: turn % self.days_per_month + 1,
            days_per_month: self.days_per_month as u32,
            conditions: &conditions,
            reach_categories: &month.reach_categories,
            needs: &month.needs,
        };
        // Played on a copy: a day that fails leaves the city as it was.
        let mut world = self.world.clone();
        let (events, rows) = {
            let files = CityFiles { catalogs: &self.catalogs, city: &self.city, transactions: &self.transactions };
            let economy = CityEconomy::new(&files, &world, &self.journal, month.given.clone(), prices)?.with_health(&self.citizens);
            let events = run(&prices.catalog, &mut world, &economy, &day).map_err(|error| format!("turn {turn}: {error:?}"))?;
            let rows = self.rows_of(&events, &economy, &world, date.year, date.month_index)?;
            (events, rows)
        };
        let stamp = Date { turn: turn as u32, year: date.year as u32, month_index: date.month_index as u8 };
        let spoiled = spoiled_rows(&events, date.year, date.month_index);

        // Once the day's supply is done, as in the game: people arrive, houses change tier, on the month's last day health is judged,
        // then the workers are shared out.
        let mut citizens = self.citizens.clone();
        let chance = &self.chance;
        let failed = |error: PriceError| format!("turn {turn}: {error:?}");
        let month_number = date.month_number();
        // Every house gathers and eats its meal of the day.
        let plans = choices.as_ref().map(|choices| (choices.founder_plan.as_slice(), choices.free_time.as_slice()));
        let (founder_plan, free_time) = plans.ok_or_else(|| format!("turn {turn}: the hamlet's choices were not recorded: who gathers is not known"))?;
        let meal = MealsDay { plan: founder_plan, season: &date.season, month_number, turn, days_per_month: self.days_per_month, can_die: month.lose_mode };
        feed_houses(&prices.catalog, &mut world, &citizens, &meal).map_err(failed)?;
        // The free builders work on the sites, before the day's people arrive.
        let mut sites = self.sites.clone();
        // The day's sales are booked by then, and the State has their VAT.
        let state_holds = state_cash(&self.journal, &self.hamlet_id) + sales_vat(&prices.catalog, &month.given.vat_rates, &events)?;
        let loans = mortgages_of(&self.journal).into_iter().map(|(house, loan)| (house, loan.principal - loan.drawn)).collect();
        let site_lines = {
            let files = CityFiles { catalogs: &self.catalogs, city: &self.city, transactions: &self.transactions };
            let economy = CityEconomy::new(&files, &world, &self.journal, month.given.clone(), prices)?;
            let site_day = SiteDay {
                market: &economy,
                price: &|world: &World, hub: &str, good: &str| economy.selling_price(world, hub, good),
                founder_plan,
                date: stamp,
                cash: state_holds,
                loans: &loans,
                payer_cash: &|id: &str, account: &str| cash_of(&self.journal, &self.hamlet_id, &format!("{id}/{account}")),
                company_cash: &|id: &str| cash_of(&self.journal, &self.hamlet_id, id),
            };
            work_sites(&prices.catalog, &mut world, &mut sites, &site_day).map_err(failed)?
        };
        let mut arrive = |house: &str| chance.borrow_mut().newcomer(&prices.catalog, house, turn);
        // Those who lost patience leave with their money, those who had booked arrive, the explorers go and come.
        let leavers = run_daily_departures(&prices.catalog, &mut world, &mut citizens, turn, &mut arrive).map_err(failed)?;
        let lived_in = populations(&prices.catalog, &world).map_err(failed)?;
        // What the houses they emptied still owe is read on the city as they left it.
        let left_behind = (!leavers.is_empty()).then(|| world.clone());
        let commercial_partners = match &self.trade {
            Some(trade) => trade.trading_partners(turn, self.days_per_month * MONTHS_PER_YEAR).map_err(failed)?,
            None => 0,
        };
        let came_rich = welcome_groups(&prices.catalog, &mut world, &mut citizens, turn, month_number, commercial_partners, None, &mut arrive).map_err(failed)?;
        let company = property_company(&prices.catalog, &world).map_err(failed)?;
        // What each pays for its house; the city receives it when the house was its own.
        let mut bought = Vec::new();
        let mut sold_by_city = 0;
        for id in came_rich {
            let price = house_price(&prices.catalog, &world.buildings[&id]).map_err(failed)?;
            if seller_of(&self.journal, &id, company.as_ref()).is_none() {
                sold_by_city += price;
            }
            bought.push((id, price));
        }
        let explorers = ExplorersDay { plan: founder_plan, turn, days_per_month: self.days_per_month, cash: state_holds + sold_by_city - treasury_spent(&site_lines) };
        let journeys = send_explorers(&prices.catalog, &mut world, &citizens, &explorers).map_err(failed)?;
        let evolution = Evolution { month_number, levels_unlocked: false, held_at: None };
        evolve_houses(&prices.catalog, &mut world, &mut citizens, &evolution, &mut arrive)
            .map_err(failed)?;
        let (mut health_deaths, mut suicides) = (0, 0);
        if day.day_in_month == self.days_per_month {
            let judged = HealthMonth { turn, month_key: turn / self.days_per_month + 1, period: month_number, deaths_enabled: month.lose_mode };
            let found = evolve_health(&prices.catalog, &mut world, &mut citizens, &judged, &mut || Ok(chance.borrow_mut().draw())).map_err(failed)?;
            (health_deaths, suicides) = (found.deaths, found.suicides);
        }
        let demands = site_demands(&prices.catalog, &sites).map_err(failed)?;
        let share_out = |world: &mut World, citizens: &mut Citizens| {
            let distribution = distribute_workers(&prices.catalog, world, citizens, &month.staffing, free_time, &demands, &date.month, day.day_in_month == 1).map_err(failed)?;
            // The supply counts the workers who are there: the sick stay at home.
            for building in world.buildings.values_mut() {
                let absent: i64 = building.absent_sources.values().sum();
                if let Some(workers) = building.workers.as_mut() {
                    *workers -= absent.min(*workers);
                }
            }
            Ok::<_, String>(distribution)
        };
        let distribution = share_out(&mut world, &mut citizens)?;

        // On the month's last day, the trade with the partner cities.
        let mut trade = self.trade.clone();
        let mut traded = Traded::default();
        if let (1, Some(state)) = (day.day_in_month, trade.as_mut()) {
            state.open_new_relations(&self.catalogs, date.month_index).map_err(failed)?;
        }
        if let (true, Some(state), Some(duties)) = (day.day_in_month == self.days_per_month, trade.as_mut(), &duties) {
            let files = CityFiles { catalogs: &self.catalogs, city: &self.city, transactions: &self.transactions };
            let economy = CityEconomy::new(&files, &world, &self.journal, month.given.clone(), prices)?;
            let trading = Trading {
                catalogs: &self.catalogs,
                catalog: &prices.catalog,
                market: &economy,
                duties,
                world_index: &month.given.world_index,
                calendar: &date,
                turn,
                days_per_month: self.days_per_month,
            };
            traded = trading.run(&mut world, state, &mut || chance.borrow_mut().trade_draw()).map_err(failed)?;
        }

        // The day's sales and trade, then the month it closes: all their lines, or none.
        let mut journal = std::mem::take(&mut self.journal);
        let mut partners = BTreeMap::new();
        let written = journal.atomically(|journal| {
            self.book_sales(journal, &prices.catalog, &month.given.vat_rates, &events, stamp)?;
            for request in site_lines {
                let key = request.business_key.clone().unwrap_or_default();
                match record(journal, &self.chart, &self.hamlet_id, stamp, request).map_err(|error| format!("{error:?}"))? {
                    Outcome::Written => {}
                    refused => return Err(format!("the site's line {key} was not written: {refused:?}")),
                }
            }
            let left = calendar_of(&self.catalogs, turn - 1, self.days_per_month)?;
            let closing = Closing {
                hamlet_id: &self.hamlet_id,
                written: stamp,
                delivered: Date { turn: stamp.turn - 1, year: left.year as u32, month_index: left.month_index as u8 },
                month_name: self.month_name(date.month_index)?,
                delivered_label: &format!("{} {}", self.month_name(left.month_index)?, left.year),
                days_per_month: self.days_per_month,
            };
            let rows = self.city["buildings"].as_array().ok_or("the city's buildings are not a list")?;
            let gone = Emigration { stage: "day", leavers: &leavers, populations: &lived_in };
            settle_emigration(journal, &prices.catalog, &self.chart, &self.hamlet_id, stamp, &world, &gone)?;
            if let (Some(left_behind), Some(standing)) = (&left_behind, &self.standing) {
                write_off_vacant_rents(journal, &self.catalogs, &closing, rows, left_behind, &standing.settings)?;
            }
            let fortune = self.catalogs["immigration"]["WEALTHY_FORTUNE"].as_i64().ok_or("the catalog gives no WEALTHY_FORTUNE")? * 100;
            for (id, price) in &bought {
                let kind = &world.buildings[id].kind;
                let name = prices.catalog.definition(kind).map_err(failed)?["displayName"].as_str().ok_or_else(|| format!("\"{kind}\" has no catalog name"))?;
                let books = Books { chart: &self.chart, hamlet_id: &self.hamlet_id, date: stamp };
                books.welcome_wealthy(journal, id, name, fortune, *price, company.as_ref()).map_err(|error| format!("{error:?}"))?;
            }
            pay_explorers(journal, &self.catalogs, &self.chart, &self.hamlet_id, stamp, &journeys)?;
            partners = self.book_trade(journal, &traded.lines, stamp)?;
            let (true, Some(standing), Some(choices)) = (opens, &self.standing, &choices) else { return Ok::<_, String>(None) };
            let deliveries = self.transactions.as_array().ok_or("the deliveries are not a list")?;
            let mut settings = standing.settings.clone();
            settings.apply(&choices.in_force(&prices.catalog, &world, journal).map_err(failed)?);
            let booked = Booked { prices: &self.prices, world: &world };
            let outcome =
                play_month(journal, &self.catalogs, &closing, rows, &world, deliveries, &distribution.labour_market, &mut settings, &booked)?;

            // Then those the month's debts drive away leave, and what the emptied houses owed is abandoned.
            let turns_per_year = (self.days_per_month * 12) as u32;
            let mut signals = BTreeMap::from([("rentUnpaid".to_owned(), rent_arrears_months(journal.lines(), turns_per_year)), ("mortgageUnpaid".to_owned(), mortgage_missed_months(journal))]);
            let month_key = date.year * 12 + date.month_index;
            let disappointed = watch_wealthy(&prices.catalog, &mut world, &citizens, month_key, |id| household_money(journal, &self.hamlet_id, id)).map_err(failed)?;
            signals.insert("disappointed".to_owned(), disappointed);
            let mut arrive = |house: &str| chance.borrow_mut().newcomer(&prices.catalog, house, turn);
            let leavers = run_monthly_departures(&prices.catalog, &mut world, &mut citizens, month_key, turn, &signals, &mut arrive).map_err(failed)?;
            let lived_in = populations(&prices.catalog, &world).map_err(failed)?;
            let gone = Emigration { stage: "month", leavers: &leavers, populations: &lived_in };
            settle_emigration(journal, &prices.catalog, &self.chart, &self.hamlet_id, stamp, &world, &gone)?;
            // Those who left leave their posts: a house never counts more workers than residents.
            if !leavers.is_empty() {
                share_out(&mut world, &mut citizens)?;
            }
            write_off_vacant_rents(journal, &self.catalogs, &closing, rows, &world, &settings)?;
            Ok(Some((outcome, settings)))
        });
        self.journal = journal;
        let mut cut_offs = Vec::new();
        if let Some((outcome, settings)) = written? {
            self.neglected = outcome.settlement.neglected;
            self.state_unpaid = outcome.settlement.state_unpaid;
            self.tax_uncollected = outcome.tax_uncollected.then_some(date.year);
            // A house that did not pay its bill is not served that month.
            for (house, service) in outcome.settlement.cut_offs {
                cut_offs.push(json!({
                    "transactionType": "service_cutoff", "fromId": Value::Null, "toId": house, "foodType": service,
                    "quantity": 1, "price": 0, "year": date.year, "month": date.month_index,
                }));
            }
            self.wage_moves = outcome.wages;
            self.wage_market = distribution.labour_market.clone();
            if let Some(standing) = self.standing.as_mut() {
                standing.settings = settings;
            }
        }
        if let (Some(standing), Some(choices)) = (self.standing.as_mut(), choices) {
            standing.choices = choices;
        }
        self.partners = partners;
        self.citizens = citizens;
        self.sites = sites;
        (self.health_deaths, self.suicides) = (health_deaths, suicides);

        let kept = self.transactions.as_array_mut().ok_or("the deliveries are not a list")?;
        let mut rows = rows;
        rows.extend(cut_offs);
        kept.extend(rows.iter().cloned());
        kept.extend(spoiled);
        kept.extend(traded.rows);
        self.trade = trade;
        if let Some(opened) = opened {
            self.prices = opened;
        }
        self.month = month;
        self.world = world;
        self.turn = turn;
        Ok(rows)
    }

    /// Writes the trade's lines: a merchant house's on its business account, the customs on the city's.
    fn book_trade(&self, journal: &mut Journal, lines: &[TradeLine], stamp: Date) -> Result<BTreeMap<usize, String>, String> {
        let mut partners = BTreeMap::new();
        for line in lines {
            let request = Request {
                kind: line.kind.clone(),
                amount: line.amount,
                description: line.description.clone(),
                account_building_id: line.house.as_ref().map(|(house, _)| house.clone()),
                account_kind: line.house.as_ref().map(|(_, account)| account.clone()),
                ..Request::default()
            };
            let outcome = record(journal, &self.chart, &self.hamlet_id, stamp, request).map_err(|error| error.to_string())?;
            if outcome != Outcome::Written {
                return Err(format!("the journal refused {}: {outcome:?}", line.kind));
            }
            if !line.partner.is_empty() {
                partners.insert(journal.lines().len() - 1, line.partner.clone());
            }
        }
        Ok(partners)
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
                Event::HubSale(sale) => row("hub_to_hub", &sale.seller_id, &sale.buyer_id, &sale.category, sale.quantity, sale.unit_price),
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
    fn book_sales(
        &self,
        journal: &mut Journal,
        catalog: &PriceCatalog,
        vat_rates: &BTreeMap<String, f64>,
        events: &[Event],
        date: Date,
    ) -> Result<(), String> {
        for event in events {
            let Event::Delivered { distributor_id, transfers } = event else { continue };
            let purchases = purchases_of(catalog, vat_rates, transfers).map_err(|error| format!("{error:?}"))?;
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
                    match record(journal, &self.chart, &self.hamlet_id, date, request).map_err(|error| format!("{error:?}"))? {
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

/// The VAT a day's sales bring the State, each sale counted as `book_sales` writes it.
fn sales_vat(catalog: &PriceCatalog, vat_rates: &BTreeMap<String, f64>, events: &[Event]) -> Result<i64, String> {
    let (mut seen, mut total) = (BTreeSet::new(), 0);
    for event in events {
        let Event::Delivered { distributor_id, transfers } = event else { continue };
        for sale in purchases_of(catalog, vat_rates, transfers).map_err(|error| format!("{error:?}"))? {
            if seen.insert((distributor_id.as_str(), sale.house.to_owned(), sale.good.to_owned())) {
                total += sale.vat;
            }
        }
    }
    Ok(total)
}

/// The goods a day saw thrown away, as the game traces them: not deliveries, kept for what the month says they cost.
fn spoiled_rows(events: &[Event], year: i64, month: i64) -> Vec<Value> {
    events
        .iter()
        .filter_map(|event| {
            let Event::Spoiled { building_id, category, quantity } = event else { return None };
            Some(json!({
                "transactionType": "game_event", "event": "goods_spoiled", "fromId": building_id, "quantity": quantity,
                "details": { "good": category }, "year": year, "month": month,
            }))
        })
        .collect()
}
