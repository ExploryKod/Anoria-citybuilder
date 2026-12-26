//! Who comes to live in the city, who looks for them, and what those who leave take along (docs/gameplay/IMMIGRATION_AND_PRESTIGE.md): the city's prestige (`PrestigePolicy.js`), the
//! groups that move in (`WelcomeHouseGroups.js`), the explorers (`SendExplorers.js`, `PayExplorer.js`) and the money that goes away (`SettleEmigration.js`).

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::employment::StaffingRule;
use crate::entry::account_key;
use crate::founders::explorers_among_founders;
use crate::housing::{Leaver, TENT_LEVEL, activity_access, max_population, moves, requirement};
use crate::journal::Journal;
use crate::ledger::{Chart, Date, LedgerError, Outcome, Request, cash_of, must_record, record};
use crate::meals::{exploring, provisions_for_groups};
use crate::mortgages::Books;
use crate::people::{Citizen, Citizens, house_ids, is_invalid, noble_level, set_population};
use crate::price::{PriceCatalog, PriceError};
use crate::world::{Booking, Building, Expedition, Move, World, distance};

const PERSONAL_ACCOUNT: &str = "particulier";
/// The household's claim on its bank: its savings.
const SAVINGS_ACCOUNT: &str = "275";
const HEALTH_MAX: i64 = 100;
/// Who told a rich group of the city (`BOOKING_ORIGINS`).
const WEALTH: &str = "wealth";

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

/// A figure of `ImmigrationCatalog.js`.
fn figure(catalog: &PriceCatalog, name: &str) -> Result<i64, PriceError> {
    catalog.figure("immigration", name)?.as_i64().ok_or_else(|| error(format!("immigration.{name} is no whole number")))
}

fn percent(part: i64, whole: i64) -> i64 {
    if whole > 0 { 100 * part / whole } else { 0 }
}

fn is_founders(category: &Value) -> bool {
    category["outsideHealth"] == true
}

fn category<'c>(catalog: &'c PriceCatalog, house: &Building) -> Result<&'c Value, PriceError> {
    catalog.category_of(&house.kind)?.ok_or_else(|| error(format!("\"{}\" is no house", house.kind)))
}

/// The id of a house's social category.
fn group<'c>(catalog: &'c PriceCatalog, house: &Building) -> Result<&'c str, PriceError> {
    catalog.definition(&house.kind)?["residentialGroup"].as_str().ok_or_else(|| error(format!("\"{}\" is no house", house.kind)))
}

/// The figure of each factor a level of prestige can ask for: the inhabitants, the cities the hamlet trades with, and how its settlers live, in percent.
fn measures_of(catalog: &PriceCatalog, world: &World, citizens: &Citizens, houses: &[String], partners: i64) -> Result<BTreeMap<&'static str, i64>, PriceError> {
    let inhabitants = houses.iter().map(|id| world.buildings[id].inhabitants).sum();
    let (mut pop, mut housed, mut comfort, mut demand, mut taken) = (0, 0, 0, 0, 0);
    let (mut people, mut seekers, mut health, mut working) = (0, 0, 0, 0);
    for id in houses {
        let house = &world.buildings[id];
        let category = category(catalog, house)?;
        if is_founders(category) {
            continue;
        }
        let tiers = category["tiers"].as_object().into_iter().flat_map(|tiers| tiers.keys()).filter_map(|tier| tier.parse::<i64>().ok());
        let top = tiers.max().ok_or_else(|| error("a category has no tiers".to_owned()))?;
        pop += house.inhabitants;
        housed += if house.level > TENT_LEVEL { house.inhabitants } else { 0 };
        comfort += house.inhabitants * percent(house.level, top);
        if let Some(eaten) = house.outcomes.get("lastConsumption").filter(|_| house.inhabitants > 0) {
            demand += eaten.demand as i64;
            taken += eaten.taken;
        }
        for citizen in citizens.get(id).into_iter().flatten() {
            people += 1;
            seekers += i64::from(!house.wealthy || citizen.workplace_id.is_some());
            health += citizen.health.floor() as i64;
            working += i64::from(citizen.workplace_id.is_some());
        }
    }
    let homes = if pop > 0 { comfort / pop } else { 0 };
    Ok(BTreeMap::from([
        ("inhabitants", inhabitants),
        ("partners", partners),
        ("food", percent(taken, demand)),
        ("health", percent(health, people * HEALTH_MAX)),
        ("jobs", percent(working, seekers)),
        ("homes", homes),
        ("realHomes", percent(housed, pop)),
    ]))
}

/// The facts of the city's prestige level, the last whose thresholds (`asks`) and those of the levels before it are all met; none while nobody has heard of the city.
fn prestige<'c>(catalog: &'c PriceCatalog, measures: &BTreeMap<&str, i64>) -> Result<Option<&'c Value>, PriceError> {
    let levels = catalog.figure("immigration", "PRESTIGE_LEVELS")?.as_array().ok_or_else(|| error("the levels of prestige are no list".to_owned()))?;
    let mut reached = None;
    for level in levels {
        let asks = level["asks"].as_object().ok_or_else(|| error("a level of prestige asks for nothing".to_owned()))?;
        for factor in asks.keys() {
            let value = measures.get(factor.as_str()).ok_or_else(|| error(format!("a level of prestige asks for \"{factor}\", which is not measured")))?;
            if *value < fact(&level["asks"], factor)? {
                return Ok(reached);
            }
        }
        reached = Some(level);
    }
    Ok(reached)
}

fn fact(level: &Value, name: &str) -> Result<i64, PriceError> {
    level[name].as_i64().ok_or_else(|| error(format!("a level of prestige gives no {name}")))
}

fn room_of(catalog: &PriceCatalog, house: &Building) -> Result<i64, PriceError> {
    Ok(max_population(category(catalog, house)?, house.level)? - house.inhabitants)
}

/// Whether a house that lost somebody still mourns: somebody must be left to.
fn mourns(catalog: &PriceCatalog, house: &Building, turn: i64) -> Result<bool, PriceError> {
    let Some(dead) = house.last_deaths.as_ref().filter(|_| house.inhabitants > 0) else { return Ok(false) };
    Ok(turn < dead.turn + moves(catalog, "MOURNING_DAYS")?)
}

/// Whether a group would settle in this house.
fn can_take_group(catalog: &PriceCatalog, house: &Building, turn: i64) -> Result<bool, PriceError> {
    Ok(!is_founders(category(catalog, house)?)
        && !(house.wealthy && house.inhabitants > 0)
        && room_of(catalog, house)? >= moves(catalog, "ARRIVAL_MIN_ROOM")?
        && house.departures.is_empty()
        && house.repopulation_bans.is_empty()
        && !mourns(catalog, house, turn)?)
}

/// Whether a place is still to offer there today: no group has booked it, nor just moved in.
fn is_on_offer(catalog: &PriceCatalog, house: &Building, turn: i64) -> Result<bool, PriceError> {
    Ok(house.booking.is_none() && house.moved_in.as_ref().is_none_or(|last| last.turn != turn) && can_take_group(catalog, house, turn)?)
}

fn first_on_offer(catalog: &PriceCatalog, world: &World, houses: &[String], turn: i64) -> Result<Option<String>, PriceError> {
    for id in houses {
        if is_on_offer(catalog, &world.buildings[id], turn)? {
            return Ok(Some(id.clone()));
        }
    }
    Ok(None)
}

/// The booking of a group that has just decided to come.
fn booking(catalog: &PriceCatalog, house: &Building, turn: i64, by: &str, city_id: Option<String>) -> Result<Booking, PriceError> {
    let count = moves(catalog, "HOUSE_GROUP")?.min(room_of(catalog, house)?);
    Ok(Booking { due: turn + moves(catalog, "ARRIVAL_DELAY_DAYS")?, count, by: by.to_owned(), city_id, since: turn })
}

type Newcomer<'a> = dyn FnMut(&str) -> Result<Citizen, PriceError> + 'a;

/// Brings a house to a population; a household begins the day somebody comes to an empty house.
fn settle(house: &mut Building, citizens: &mut Citizens, id: &str, pop: i64, turn: i64, arrival: &mut Newcomer) -> Result<(), PriceError> {
    if house.inhabitants == 0 && pop > 0 {
        house.lived_in_since = Some(turn);
        house.awaiting = None;
        house.wealthy = house.booking.as_ref().is_some_and(|booking| booking.by == WEALTH);
    }
    house.booking = None;
    set_population(house, citizens, id, pop, &mut |id: &str| arrival(id))
}

/// The day's group moves in.
fn arrive(catalog: &PriceCatalog, house: &mut Building, citizens: &mut Citizens, id: &str, turn: i64, arrival: &mut Newcomer) -> Result<(), PriceError> {
    let count = moves(catalog, "HOUSE_GROUP")?.min(room_of(catalog, house)?);
    settle(house, citizens, id, house.inhabitants + count, turn, arrival)?;
    house.moved_in = Some(Move { turn, count, cause: None, causes: Vec::new() });
    Ok(())
}

/// Whether an empty house would soon reach the level of the noble trades (`WealthyHomePolicy.js`): all this level asks, but its inhabitants, is there. The needs and the services, which an
/// empty house does not use, are read on the people around too.
fn promises_noble_home(catalog: &PriceCatalog, world: &World, id: &str, houses: &[String], period: i64) -> Result<bool, PriceError> {
    let house = &world.buildings[id];
    let reach = figure(catalog, "WEALTHY_NEIGHBOURHOOD")?;
    let mut homes = vec![house];
    for other_id in houses.iter().filter(|other| *other != id) {
        let other = &world.buildings[other_id];
        if other.inhabitants > 0 && distance(house, other) <= reach && !is_founders(category(catalog, other)?) {
            homes.push(other);
        }
    }
    let access = activity_access(catalog, world, id)?;
    let level = noble_level(catalog)?;
    let rules = category(catalog, house)?["tiers"][level.to_string()]["requirements"].as_array().ok_or_else(|| error(format!("\"{}\" has no level {level}", house.kind)))?;
    for rule in rules.iter().filter(|rule| rule["kind"] != "population") {
        let of_the_place = rule["kind"] == "roadAccess" || rule["kind"] == "activityAccess";
        let mut met = false;
        for home in if of_the_place { &homes[..1] } else { &homes[..] } {
            met |= requirement(rule, home, access, period)?.0;
        }
        if !met {
            return Ok(false);
        }
    }
    Ok(true)
}

/// The groups that move in, those who decide to come by themselves and those who wait for a house. `partners`: the cities the hamlet trades with; `held_at`: the inhabitants every house
/// is held at (cheat); `period`: the number of the month. Returns the houses a rich group has just come to buy.
pub fn welcome_groups(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    turn: i64,
    period: i64,
    partners: i64,
    held_at: Option<i64>,
    arrival: &mut impl FnMut(&str) -> Result<Citizen, PriceError>,
) -> Result<Vec<String>, PriceError> {
    let mut wealthy = Vec::new();
    let houses = house_ids(catalog, world)?;
    if let Some(held) = held_at {
        for id in &houses {
            let house = world.buildings.get_mut(id).expect("a house");
            if house.inhabitants != held {
                settle(house, citizens, id, held, turn, arrival)?;
            }
        }
        return Ok(wealthy);
    }
    let prestige = prestige(catalog, &measures_of(catalog, world, citizens, &houses, partners)?)?;

    for id in &houses {
        let house = world.buildings.get_mut(id).expect("a house");
        let ceiling = max_population(category(catalog, house)?, house.level)?;
        if house.inhabitants > ceiling {
            settle(house, citizens, id, ceiling, turn, arrival)?;
        }
        let Some(due) = house.booking.as_ref().map(|booking| booking.due) else { continue };
        if !can_take_group(catalog, house, turn)? {
            house.booking = None;
        } else if turn >= due {
            if house.inhabitants == 0 && house.booking.as_ref().is_some_and(|booking| booking.by == WEALTH) {
                wealthy.push(id.clone());
            }
            arrive(catalog, house, citizens, id, turn, arrival)?;
        }
    }

    // The list is kept on the founders' house: a hamlet they do not live in has none.
    let mut camp = None;
    let mut standing = BTreeSet::new();
    for id in &houses {
        let house = &world.buildings[id];
        if camp.is_none() && is_founders(category(catalog, house)?) {
            camp = Some(id.clone());
        } else {
            standing.insert(group(catalog, house)?.to_owned());
        }
    }
    let mut applicants = camp.as_ref().map_or_else(BTreeMap::new, |camp| world.buildings[camp].applicants.clone());
    let places = match (&camp, prestige) {
        (Some(_), Some(level)) => fact(level, "waitingGroups")?,
        _ => 0,
    };
    let waiting = |applicants: &BTreeMap<String, i64>| applicants.values().sum::<i64>();
    // A city that attracts less loses the last of the longest list, the first by name among equals.
    while waiting(&applicants) > places {
        let longest = applicants.values().max().copied().unwrap_or(0);
        *applicants.values_mut().find(|groups| **groups == longest).expect("somebody waits") -= 1;
    }
    for id in &houses {
        let house = world.buildings.get_mut(id).expect("a house");
        let Some(groups) = applicants.get_mut(group(catalog, house)?).filter(|groups| **groups > 0) else { continue };
        if is_on_offer(catalog, house, turn)? {
            *groups -= 1;
            arrive(catalog, house, citizens, id, turn, arrival)?;
        }
    }
    let decides = match prestige {
        Some(level) => turn % fact(level, "everyDays")? == 0,
        None => false,
    };
    if decides {
        // A rich group buys an empty house, never a tent, where it will soon live as it means to; when there is none, the group that comes is like the others.
        let level = prestige.expect("a city that is known");
        let every = fact(level, "wealthyEvery")?;
        let mut bought = None;
        if every > 0 && (turn / fact(level, "everyDays")?) % every == 0 {
            for id in &houses {
                let house = &world.buildings[id];
                if bought.is_none() && house.inhabitants == 0 && house.level > TENT_LEVEL && is_on_offer(catalog, house, turn)? && promises_noble_home(catalog, world, id, &houses, period)? {
                    bought = Some(id.clone());
                }
            }
        }
        let by = if bought.is_some() { WEALTH } else { "renown" };
        let free = match bought {
            None => first_on_offer(catalog, world, &houses, turn)?,
            bought => bought,
        };
        if let Some(id) = free {
            let house = world.buildings.get_mut(&id).expect("a house");
            house.booking = Some(booking(catalog, house, turn, by, None)?);
        } else if waiting(&applicants) < places {
            // The shortest list, the first by name among equals.
            let shortest = standing.iter().min_by_key(|group| applicants.get(*group).copied().unwrap_or(0));
            if let Some(group) = shortest {
                *applicants.entry(group.clone()).or_default() += 1;
            }
        }
    }
    applicants.retain(|_, groups| *groups > 0);
    if let Some(camp) = camp {
        world.buildings.get_mut(&camp).expect("a house").applicants = applicants;
    }
    Ok(wealthy)
}

/// What the explorers' day is played under.
pub struct ExplorersDay<'a> {
    /// The founders' plan: who explores among them.
    pub plan: &'a [StaffingRule],
    pub turn: i64,
    pub days_per_month: i64,
    /// What the State can spend that day, in centimes.
    pub cash: i64,
}

/// A journey that starts, which the city pays.
#[derive(Debug, Clone, PartialEq)]
pub struct Journey {
    pub house_id: String,
    pub city_id: String,
}

/// The explorers come home, reach a city or leave. Returns the journeys that start.
pub fn send_explorers(catalog: &PriceCatalog, world: &mut World, citizens: &Citizens, day: &ExplorersDay) -> Result<Vec<Journey>, PriceError> {
    let turn = day.turn;
    let houses = house_ids(catalog, world)?;
    let cities = catalog.figure("immigration", "EXPLORER_DESTINATIONS")?.as_array().ok_or_else(|| error("the explorers' cities are no list".to_owned()))?;
    let city_at = |at: usize| cities.get(at % cities.len().max(1)).and_then(Value::as_str).ok_or_else(|| error("an explorer has no city to go to".to_owned()));
    let days_per_group = figure(catalog, "EXPEDITION_MEALS_PER_GROUP")?;
    for id in &houses {
        let Some(mut trip) = world.buildings[id].expedition.clone() else { continue };
        let gone = !citizens.get(id).into_iter().flatten().any(|citizen| citizen.id == trip.citizen_id);
        if turn >= trip.back || gone {
            world.buildings.get_mut(id).expect("a house").expedition = None;
        } else if trip.visited < trip.groups && turn >= trip.reaches {
            let place = match &trip.place_id {
                Some(id) => first_on_offer(catalog, world, std::slice::from_ref(id), turn)?,
                None => first_on_offer(catalog, world, &houses, turn)?,
            };
            if let Some(place) = &place {
                let house = world.buildings.get_mut(place).expect("a house");
                house.booking = Some(booking(catalog, house, turn, "explorer", Some(trip.city_id.clone()))?);
            }
            trip.visited += 1;
            trip.found += i64::from(place.is_some());
            if trip.visited < trip.groups {
                let here = cities.iter().position(|city| *city == trip.city_id).ok_or_else(|| error(format!("an explorer is in \"{}\", which is no city of the region", trip.city_id)))?;
                trip.city_id = city_at(here + 1)?.to_owned();
                trip.reaches += days_per_group;
            }
            world.buildings.get_mut(id).expect("a house").expedition = Some(trip);
        }
    }

    let mut to_fill = 0;
    for id in &houses {
        let house = &world.buildings[id];
        to_fill += i64::from(is_on_offer(catalog, house, turn)?) - house.expedition.as_ref().map_or(0, |trip| trip.groups - trip.visited);
    }
    let city_id = city_at(turn as usize)?;
    let max_groups = figure(catalog, "EXPEDITION_MAX_GROUPS")?;
    let (sick_below, invalid_after) = (catalog.health_figure("HEALTH_SICK_BELOW")?, catalog.health_figure("INVALIDITY_MONTHS")?);
    let pay = figure(catalog, "EXPEDITION_PAY")? * 100;
    let founders_ready = explorers_among_founders(catalog, world, day.plan)?;
    let mut cash = day.cash;
    let mut journeys = Vec::new();
    for id in &houses {
        let house = &world.buildings[id];
        let category = category(catalog, house)?;
        let ready = if is_founders(category) { founders_ready } else { exploring(house) };
        let fit = |citizen: &&Citizen| {
            citizen.workplace_id.is_none() && !is_invalid(category, citizen, invalid_after) && citizen.health >= sick_below && citizen.mental_health >= sick_below
        };
        let people = citizens.get(id).map_or(&[][..], Vec::as_slice);
        let traveller = if house.expedition.is_none() && ready > 0 { people.iter().find(fit) } else { None };
        let mut wait = None;
        if let Some(traveller) = traveller {
            let packed = if to_fill > 0 { provisions_for_groups(catalog, house, to_fill.min(max_groups), people.len() as i64 - 1, day.days_per_month, turn)? } else { None };
            if to_fill <= 0 {
                wait = Some("home");
            } else if let Some((groups, table, stocks)) = packed {
                if cash < pay {
                    wait = Some("money");
                } else {
                    cash -= pay;
                    to_fill -= groups;
                    journeys.push(Journey { house_id: id.clone(), city_id: city_id.to_owned() });
                    let trip = Expedition {
                        citizen_id: traveller.id.clone(),
                        city_id: city_id.to_owned(),
                        left: turn,
                        reaches: turn + figure(catalog, "EXPEDITION_REACH_DAYS")?,
                        back: turn + groups * days_per_group,
                        groups,
                        visited: 0,
                        found: 0,
                        place_id: None,
                    };
                    let house = world.buildings.get_mut(id).expect("a house");
                    (house.meal_table, house.stocks, house.expedition) = (Some(table), stocks, Some(trip));
                }
            } else {
                wait = Some("food");
            }
        }
        world.buildings.get_mut(id).expect("a house").expedition_wait = wait.map(str::to_owned);
    }
    Ok(journeys)
}

/// The city pays the journeys that start to the explorers' households: its line, then theirs.
pub fn pay_explorers(journal: &mut Journal, catalogs: &Value, chart: &Chart, hamlet_id: &str, date: Date, journeys: &[Journey]) -> Result<(), String> {
    let failed = |error: LedgerError| format!("{error:?}");
    let amount = catalogs["immigration"]["EXPEDITION_PAY"].as_i64().ok_or("the catalog gives no pay to the explorers")? * 100;
    for Journey { house_id, city_id } in journeys {
        let cities = catalogs["worldCities"]["WORLD_CITIES"].as_array().into_iter().flatten();
        let city = cities.into_iter().find(|city| city["id"] == city_id.as_str()).and_then(|city| city["name"].as_str());
        let key = format!("exploration:{}:{house_id}", date.turn);
        let common = Request {
            amount,
            description: format!("Voyage d’un explorateur à {}", city.ok_or_else(|| format!("\"{city_id}\" is no city of the world"))?),
            transaction_id: Some(key.clone()),
            ..Request::default()
        };
        let paid = Request { kind: "exploration_pay".to_owned(), counterparty: Some(house_id.clone()), business_key: Some(key.clone()), ..common.clone() };
        let received = Request {
            kind: "household_exploration_pay".to_owned(),
            account_building_id: Some(house_id.clone()),
            account_kind: Some(PERSONAL_ACCOUNT.to_owned()),
            business_key: Some(format!("{key}:household")),
            ..common
        };
        for request in [paid, received] {
            match record(journal, chart, hamlet_id, date, request).map_err(failed)? {
                Outcome::Written => {}
                refused => return Err(format!("the pay of the journey {key} was not written: {refused:?}")),
            }
        }
    }
    Ok(())
}

/// Who lives in each house once the leavers of a stage of the day have left it.
pub fn populations(catalog: &PriceCatalog, world: &World) -> Result<BTreeMap<String, i64>, PriceError> {
    Ok(house_ids(catalog, world)?.into_iter().map(|id| (id.clone(), world.buildings[&id].inhabitants)).collect())
}

/// The departures whose money is settled: `stage` is `day`, or `month` for those the month's settlement caused the same day.
pub struct Emigration<'a> {
    pub stage: &'a str,
    pub leavers: &'a [Leaver],
    pub populations: &'a BTreeMap<String, i64>,
}

/// Those who leave take their share of what their household holds; a house nobody lives in any more keeps nothing.
pub fn settle_emigration(
    journal: &mut Journal,
    catalog: &PriceCatalog,
    chart: &Chart,
    hamlet_id: &str,
    date: Date,
    world: &World,
    emigration: &Emigration,
) -> Result<(), String> {
    let failed = |error: LedgerError| format!("{error:?}");
    let bank = world.buildings.iter().find(|(_, building)| building.kind == "Bank").map(|(id, _)| id.clone());
    for (id, &pop) in emigration.populations {
        let leaver = emigration.leavers.iter().find(|leaver| leaver.house_id == *id);
        if pop > 0 && leaver.is_none() {
            continue;
        }
        let account = account_key(Some(id), Some(PERSONAL_ACCOUNT)).map_err(|error| format!("{error:?}"))?.expect("a house's account");
        let share_of = |held: i64| match leaver {
            Some(leaver) if pop > 0 => (held * leaver.left).div_euclid(leaver.before).max(0),
            _ => held.max(0),
        };
        let cash = share_of(cash_of(journal, hamlet_id, &account));
        let savings = if bank.is_some() { share_of(journal.fold().balance_of(SAVINGS_ACCOUNT, Some(&account), Some(hamlet_id), None)) } else { 0 };
        let kind = &world.buildings[id].kind;
        let name = catalog.definition(kind).map_err(|error| format!("{error:?}"))?["displayName"].as_str().ok_or_else(|| format!("\"{kind}\" has no catalog name"))?;
        let key = format!("emigration:{}:{}:{id}", emigration.stage, date.turn);
        let household = |kind: &str, amount: i64, description: String, key: String| Request {
            kind: kind.to_owned(),
            amount,
            description,
            account_building_id: Some(id.clone()),
            account_kind: Some(PERSONAL_ACCOUNT.to_owned()),
            business_key: Some(key),
            ..Request::default()
        };
        if let Some(bank) = bank.as_ref().filter(|_| savings > 0) {
            let key = format!("{key}:savings");
            let line = household("withdrawal", savings, format!("Épargne rendue à ceux qui partent - {name}"), key.clone());
            let line = Request { transaction_id: Some(key.clone()), ..line };
            let paid = Request {
                kind: "withdrawal_paid".to_owned(),
                account_building_id: Some(bank.clone()),
                account_kind: None,
                counterparty: Some(id.clone()),
                business_key: Some(format!("{key}:bank")),
                ..line.clone()
            };
            must_record(journal, chart, hamlet_id, date, Request { counterparty: Some(bank.clone()), ..line }).map_err(failed)?;
            must_record(journal, chart, hamlet_id, date, paid).map_err(failed)?;
        }
        let books = Books { chart, hamlet_id, date };
        let repaid = if pop == 0 { books.leave_house(journal, id, name, cash + savings).map_err(failed)? } else { 0 };
        let taken = cash + savings - repaid;
        if taken == 0 {
            continue;
        }
        let gone = household("emigration_transfer", taken, format!("Argent emporté par ceux qui partent - {name}"), key);
        must_record(journal, chart, hamlet_id, date, gone).map_err(failed)?;
    }
    Ok(())
}
