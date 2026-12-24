//! One turn of supply (`RunMonthlyResourceCycle.js`, `RunCityResourceCycle.js`, `UpdateConsumerDistributorReach.js`): the stocks age, the
//! producers make, the hubs collect, the distributors restock and hand out, the houses use up.

use std::collections::BTreeSet;

use crate::ages;
use crate::collect::{Sellers, Transfer};
use crate::distribute::{Handed, Households, consume, deficit, distribute};
use crate::harvest::{self, Conditions, Purchase, is_operational};
use crate::links::{self, entries, goods, holds, range_of, road_met, with_role};
use crate::price::{PriceCatalog, PriceError};
use crate::serving::Market;
use crate::surplus::{HubSale, run_surplus};
use crate::transfer::{Moved, transfer};
use crate::world::{Calendar, World, amount_of, distance, take};

/// What the rest of the game tells a turn.
pub trait Economy: Market + Sellers + Households {
    /// What a buyer may still spend with its suppliers, in centimes; `i64::MAX` when nothing holds it back.
    fn purchasing_power(&self, buyer_id: &str) -> Result<i64, PriceError>;

    /// Told of what the turn just did, so that what it spent is no longer there to spend. An economy whose figures do not move keeps this.
    fn note(&self, _world: &World, _event: &Event) -> Result<(), PriceError> {
        Ok(())
    }
}

pub struct Turn<'a> {
    pub calendar: &'a Calendar,
    pub day_in_month: i64,
    pub days_per_month: u32,
    pub conditions: &'a Conditions,
    /// The goods whose lack of a seller nearby a house is told of.
    pub reach_categories: &'a [String],
    /// The goods of each need the houses use up, in the order they are served.
    pub needs: &'a [Vec<String>],
}

/// What a turn did that the traceability and the accounts keep.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    Spoiled { building_id: String, category: String, quantity: i64 },
    InputPurchase(Purchase),
    HubSale(HubSale),
    Collected { hub_id: String, transfers: Vec<Transfer> },
    Restocked { distributor_id: String, transfers: Vec<Moved> },
    Delivered { distributor_id: String, transfers: Vec<Handed> },
    Consumed { house_id: String, need: String },
}

/// The batches of every perishable good kept are brought in step with its stock, and what outlived its life is thrown away.
fn age_stocks(
    catalog: &PriceCatalog,
    world: &mut World,
    turn: &Turn,
    events: &mut Vec<Event>,
) -> Result<(), PriceError> {
    const KEEPING: [&str; 3] = ["producer", "hub", "distributor"];
    let now = turn.calendar.turn as u32;
    let mut seen = BTreeSet::new();
    for role in KEEPING {
        for id in with_role(catalog, world, role, None)? {
            if !seen.insert(id.clone()) {
                continue;
            }
            let building = world.buildings.get_mut(&id).expect("just listed");
            let mut done = BTreeSet::new();
            for keeping in KEEPING {
                for entry in entries(catalog, &building.kind, keeping)? {
                    for category in goods(entry) {
                        if !done.insert(category) || catalog.is_service(category)? {
                            continue;
                        }
                        if !building.stock_ages.contains_key(category) && amount_of(&building.stocks, category) <= 0 {
                            continue;
                        }
                        let months = catalog.shelf_life_months_at(&building.kind, category)?;
                        if months.is_infinite() {
                            continue;
                        }
                        let before = building.stock_ages.get(category).map_or(&[][..], Vec::as_slice);
                        let reconciled = ages::reconcile(before, amount_of(&building.stocks, category), now);
                        let (kept, lost) = ages::expire(&reconciled, now, months * f64::from(turn.days_per_month));
                        if kept != before {
                            building.stock_ages.insert(category.to_owned(), kept);
                        }
                        if lost > 0 {
                            let (categories, total_key) = catalog.stock_shape(category, entry["totalKey"].as_str())?;
                            take(&mut building.stocks, category, lost, &categories, total_key);
                            events.push(Event::Spoiled { building_id: id.clone(), category: category.to_owned(), quantity: lost });
                        }
                    }
                }
            }
        }
    }
    Ok(())
}

/// The buildings with a consumer role for one of these goods, their road met, within `range` of a building.
fn consumers_around(catalog: &PriceCatalog, world: &World, at: &str, wanted: &[&str], range: i64) -> Result<Vec<String>, PriceError> {
    let origin = &world.buildings[at];
    let mut found = Vec::new();
    for (id, building) in &world.buildings {
        if holds(catalog, building, "consumer", Some(wanted))? && distance(origin, building) <= range && road_met(catalog, building)? {
            found.push(id.clone());
        }
    }
    Ok(found)
}

fn demand_of(catalog: &PriceCatalog, world: &World, consumers: &[String], category: &str) -> Result<i64, PriceError> {
    let mut demand = 0;
    for consumer in consumers.iter().filter_map(|id| world.buildings.get(id)) {
        demand += deficit(catalog, consumer, category)?;
    }
    Ok(demand)
}

/// Every distributor restocks from its hubs what its consumers still need, then hands out.
fn run_city(
    catalog: &PriceCatalog,
    world: &mut World,
    economy: &impl Economy,
    turn: &Turn,
    events: &mut Vec<Event>,
) -> Result<(), PriceError> {
    let calendar = turn.calendar;
    let distributed: Vec<&str> = links::all_goods(catalog, "distributor")?.into_iter().collect();
    for id in with_role(catalog, world, "distributor", Some(&distributed))? {
        // As it stood when its turn came: a link made now is told of at the next turn.
        let before = world.buildings[&id].clone();
        if !is_operational(catalog, &before)? {
            continue;
        }
        for (index, entry) in entries(catalog, &before.kind, "distributor")?.into_iter().enumerate() {
            let categories = goods(entry);
            let category = categories.first().copied().ok_or_else(|| PriceError::new(format!("{id} distributes no good")))?;
            if entry["range"].is_null() {
                return Err(PriceError::new(format!("\"{}\" role \"distributor\" declares no range", before.kind)));
            }
            let consumers = consumers_around(catalog, world, &id, &categories, range_of(&entry["range"])?)?;
            let field = entry["hubLink"]["sourceLinkField"].as_str();
            if !entry["hubLink"].is_null() {
                if field.is_some_and(|field| !before.links.contains_key(field)) {
                    links::link_entry_to_any_hub(catalog, world, &id, entry)?;
                }
                let demand = demand_of(catalog, world, &consumers, category)?;
                let draw = transfer(catalog, world, economy, calendar, &id, entry, demand, turn.days_per_month)?;
                let marks = &mut world.buildings.get_mut(&id).expect("the distributor").marks;
                if index == 0 {
                    marks.distributor_too_far = field.is_none_or(|field| !before.links.contains_key(field));
                    marks.no_sources_nearby = false;
                }
                if !draw.transfers.is_empty() {
                    marks.last_transaction = Some((calendar.year, calendar.month_index));
                    record(world, economy, events, Event::Restocked { distributor_id: id.clone(), transfers: draw.transfers })?;
                }
            }
            if !consumers.is_empty() {
                let asked: Vec<&str> = consumers.iter().map(String::as_str).collect();
                let done = distribute(
                    catalog,
                    world,
                    economy,
                    economy,
                    calendar,
                    &id,
                    &asked,
                    Some(category),
                    turn.days_per_month,
                )?;
                if !done.transfers.is_empty() {
                    record(world, economy, events, Event::Delivered { distributor_id: id.clone(), transfers: done.transfers })?;
                }
            }
            // A house still waiting once the stall has done what it could.
            if index == 0 && entry["consumption"] != "flag" {
                let demand = demand_of(catalog, world, &consumers, category)?;
                world.buildings.get_mut(&id).expect("the distributor").marks.unmet_demand = demand;
            }
        }
    }
    Ok(())
}

/// Each house no distributor of its needs reaches is told so.
fn update_reach(catalog: &PriceCatalog, world: &mut World, categories: &[String]) -> Result<(), PriceError> {
    let wanted: Vec<&str> = categories.iter().map(String::as_str).collect();
    let Some(&first) = wanted.first() else { return Err(PriceError::new("no good to check the reach of".to_owned())) };
    let sources = with_role(catalog, world, "distributor", Some(&wanted))?;
    for id in with_role(catalog, world, "consumer", Some(&wanted))? {
        let target = &world.buildings[&id];
        let mut reached = false;
        for source in sources.iter().map(|source| &world.buildings[source]) {
            let entry = catalog.role_entry(&source.kind, "distributor", Some(first), None)?;
            let range = entry.map(|entry| &entry["range"]).filter(|range| !range.is_null());
            let range = range.ok_or_else(|| PriceError::new(format!("\"{}\" declares no range for {first}", source.kind)))?;
            if distance(target, source) <= range_of(range)? && road_met(catalog, source)? {
                reached = true;
                break;
            }
        }
        world.buildings.get_mut(&id).expect("a consumer").marks.distributor_too_far = !reached;
    }
    Ok(())
}

pub(crate) fn record(world: &World, economy: &impl Economy, events: &mut Vec<Event>, event: Event) -> Result<(), PriceError> {
    economy.note(world, &event)?;
    events.push(event);
    Ok(())
}

/// One turn of the supply chain, in the game's order.
pub fn run(catalog: &PriceCatalog, world: &mut World, economy: &impl Economy, turn: &Turn) -> Result<Vec<Event>, PriceError> {
    let mut events = Vec::new();
    // First, so what has outlived its life is gone before this turn moves, sells or eats anything.
    age_stocks(catalog, world, turn, &mut events)?;
    for id in with_role(catalog, world, "producer", None)? {
        let bought = harvest::produce(catalog, world, economy, turn.calendar, turn.conditions, &id)?;
        for purchase in bought {
            record(world, economy, &mut events, Event::InputPurchase(purchase))?;
        }
    }
    let collected = run_surplus(catalog, world, economy, turn, &mut events)?;
    for (hub_id, transfers) in collected {
        record(world, economy, &mut events, Event::Collected { hub_id, transfers })?;
    }
    run_city(catalog, world, economy, turn, &mut events)?;
    update_reach(catalog, world, turn.reach_categories)?;
    for need in turn.needs {
        let wanted: Vec<&str> = need.iter().map(String::as_str).collect();
        let first = wanted.first().copied().ok_or_else(|| PriceError::new("a need names no good".to_owned()))?;
        for id in with_role(catalog, world, "consumer", Some(&wanted))? {
            if consume(catalog, world, turn.calendar, &id, Some(first))?.is_none() {
                events.push(Event::Consumed { house_id: id, need: first.to_owned() });
            }
        }
    }
    Ok(events)
}
