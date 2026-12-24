//! A distributor restocks from its hubs what its consumers still need (`TransferHubToHub.js`), spread over the goods by what it spends on
//! each (`ExpenditureSharePolicy.js`) and as far as its money goes.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::ages;
use crate::book::PriceBook;
use crate::distribute::fair_shares;
use crate::harvest::is_operational;
use crate::links::{Requirement, goods, range_of, rank_hubs, with_role};
use crate::price::{PriceCatalog, PriceError};
use crate::serving;
use crate::turn::Economy;
use crate::world::{Calendar, Stock, World, add, amount_of, matches, normalise, take};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Moved {
    pub source_id: String,
    pub category: String,
    pub amount: i64,
    /// What a unit was paid on average, in centimes.
    pub unit_price: i64,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Draw {
    /// Why nothing was bought.
    pub reason: Option<&'static str>,
    pub transfers: Vec<Moved>,
}

impl Draw {
    fn nothing(reason: &'static str) -> Self {
        Self { reason: Some(reason), transfers: Vec::new() }
    }
}

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

/// Age travels with the units: the oldest of the source go first. A good that never goes bad is not aged.
#[allow(clippy::too_many_arguments)]
pub(crate) fn move_ages(
    catalog: &PriceCatalog,
    world: &mut World,
    from_id: &str,
    to_id: &str,
    category: &str,
    amount: i64,
    from_stock: i64,
    to_stock: i64,
    turn: u32,
) -> Result<(), PriceError> {
    let kind = &world.buildings[from_id].kind;
    if catalog.shelf_life_months_at(kind, category)?.is_infinite() {
        return Ok(());
    }
    let book = |id: &str| world.buildings[id].stock_ages.get(category).cloned().unwrap_or_default();
    let (taken, rest) = ages::take_oldest(&ages::reconcile(&book(from_id), from_stock, turn), amount);
    let to = ages::add(&ages::reconcile(&book(to_id), to_stock, turn), &taken);
    for (id, batches) in [(from_id, rest), (to_id, to)] {
        world.buildings.get_mut(id).expect("both sides read above").stock_ages.insert(category.to_owned(), batches);
    }
    Ok(())
}

/// How a buyer spreads its purchase: each unit comes from the good that has had the smallest spend so far.
pub(crate) fn share_by_expenditure(
    caps: &[i64],
    units: i64,
    price_of: impl Fn(usize, i64) -> Result<i64, PriceError>,
    mut budget: i64,
) -> Result<(Vec<i64>, Vec<i64>), PriceError> {
    let mut amounts = vec![0; caps.len()];
    let mut spent: Vec<i64> = vec![0; caps.len()];
    let mut next = Vec::with_capacity(caps.len());
    for (index, cap) in caps.iter().enumerate() {
        next.push(if *cap > 0 { Some(price_of(index, 0)?) } else { None });
    }
    for _ in 0..units.max(0) {
        let pick = (0..caps.len())
            .filter(|index| amounts[*index] < caps[*index])
            .filter_map(|index| next[index].filter(|price| *price <= budget).map(|price| (spent[index], price, index)))
            .min();
        let Some((_, price, pick)) = pick else { break };
        spent[pick] += price;
        budget -= price;
        amounts[pick] += 1;
        next[pick] = if amounts[pick] < caps[pick] { Some(price_of(pick, amounts[pick])?) } else { None };
    }
    Ok((amounts, spent))
}

struct Pull<'a> {
    catalog: &'a PriceCatalog,
    calendar: &'a Calendar,
    days_per_month: u32,
    target_id: &'a str,
    entry: &'a Value,
    demand: i64,
}

impl Pull<'_> {
    fn from(&self, world: &mut World, economy: &impl Economy, source_id: Option<&str>) -> Result<Draw, PriceError> {
        let Pull { catalog, calendar, target_id, entry, .. } = *self;
        let Some(target) = world.buildings.get(target_id).cloned() else {
            return Ok(Draw::nothing("target_not_found"));
        };
        if !matches(&entry["schedule"], calendar)? {
            return Ok(Draw::nothing("not_transfer_period"));
        }
        if !is_operational(catalog, &target)? {
            return Ok(Draw::nothing("target_not_operational"));
        }
        let link = &entry["hubLink"];
        let kept = link["sourceLinkField"].as_str().and_then(|field| target.links.get(field));
        let Some(source_id) = source_id.or(kept.map(String::as_str)) else {
            return Ok(Draw::nothing("no_source_link"));
        };
        let Some(source) = world.buildings.get(source_id).cloned() else {
            return Ok(Draw::nothing("source_not_found"));
        };
        let hub_role = catalog.role_entry(&source.kind, "hub", None, None)?;
        if hub_role.is_none_or(|role| role["hubLink"].is_null()) {
            return Err(error(format!("the hub \"{}\" declares no hubLink", source.kind)));
        }
        if !is_operational(catalog, &source)? {
            return Ok(Draw::nothing("source_not_operational"));
        }
        if link["selection"] != "nearest" && !source.linked.iter().any(|linked| linked.distributor_id == target_id) {
            return Ok(Draw::nothing("target_not_linked"));
        }

        let categories = goods(entry);
        let total_key = entry["totalKey"]
            .as_str()
            .or((categories.len() == 1).then(|| categories[0]))
            .ok_or_else(|| error(format!("a role of \"{}\" declares no totalKey", target.kind)))?;
        // Each side is read and written by its own keys.
        let (source_categories, source_total) = catalog.role_shape(&source.kind, "hub", categories[0])?;
        let mut source_stock: Stock = source.stocks.clone();
        normalise(&mut source_stock, &source_categories, source_total);
        let mut target_stock: Stock = target.stocks.clone();
        normalise(&mut target_stock, &categories, total_key);

        let wanted = (self.demand - target_stock[total_key]).max(0);
        if wanted <= 0 {
            return Ok(Draw::nothing("no_demand"));
        }
        let held = amount_of(&target.stocks, total_key).max(0);
        let room = entry["maxStock"].as_f64().filter(|max| *max > 0.0).map_or(i64::MAX, |max| (max.floor() as i64 - held).max(0));
        if room <= 0 {
            return Ok(Draw::nothing("target_full"));
        }

        let turn = calendar.turn;
        let asking = wanted.min(room);
        let mut available = Vec::with_capacity(categories.len());
        for category in &categories {
            available.push(serving::available_to(catalog, world, economy, source_id, category, target_id, turn)?);
        }
        // The price and the ages of each good, as they stand before anything leaves.
        let mut pricing: BTreeMap<&str, (i64, ages::Batches)> = BTreeMap::new();
        for (category, cap) in categories.iter().zip(&available) {
            if *cap > 0 {
                let base = economy.selling_price(world, source_id, category)?;
                let book = source.stock_ages.get(*category).map_or(&[][..], Vec::as_slice);
                pricing.insert(category, (base, ages::reconcile(book, amount_of(&source_stock, category), turn as u32)));
            }
        }
        let price_of = |index: usize, nth: i64| {
            let category = categories[index];
            let (base, book) = &pricing[category];
            PriceBook::fresh_unit_price(catalog, *base, &source.kind, category, book, nth, turn as u32, self.days_per_month)
        };
        let budget = economy.purchasing_power(target_id)?;
        let (amounts, spent) = share_by_expenditure(&available, asking, price_of, budget)?;
        // How its ask would split over the goods, unconstrained: what it leaves on the table for those ranked below.
        let desired = fair_shares(&categories.iter().map(|category| amount_of(&source_stock, category)).collect::<Vec<_>>(), asking);

        let mut draw = Draw::default();
        for (index, category) in categories.iter().enumerate() {
            let amount = amounts[index];
            if amount <= 0 {
                continue;
            }
            let (from, to) = (amount_of(&source_stock, category), amount_of(&target_stock, category));
            move_ages(catalog, world, source_id, target_id, category, amount, from, to, turn as u32)?;
            take(&mut source_stock, category, amount, &source_categories, source_total);
            add(&mut target_stock, category, amount, &categories, total_key);
            draw.transfers.push(Moved {
                source_id: source_id.to_owned(),
                category: (*category).to_owned(),
                amount,
                unit_price: (2 * spent[index] + amount) / (2 * amount),
            });
        }
        for (index, category) in categories.iter().enumerate() {
            if desired[index] <= 0 && amounts[index] <= 0 {
                continue;
            }
            serving::take(catalog, world, economy, source_id, category, target_id, amounts[index], turn)?;
            serving::record_demand(world, source_id, category, target_id, turn, desired[index].max(amounts[index]), amounts[index])?;
        }

        if draw.transfers.is_empty() {
            draw.reason = Some(if available.iter().all(|units| *units <= 0) {
                "source_empty"
            } else if budget <= 0 {
                "no_budget"
            } else {
                "nothing_to_transfer"
            });
            return Ok(draw);
        }
        let units: i64 = amounts.iter().sum();
        world.buildings.get_mut(target_id).expect("the target").stocks = target_stock;
        let source = world.buildings.get_mut(source_id).expect("the source");
        source.stocks = source_stock;
        // The pace at which the hub is drawn down: what left it this month, all its targets together.
        let before = source
            .marks
            .last_outflow
            .filter(|(year, month, _)| (*year, *month) == (calendar.year, calendar.month_index))
            .map_or(0, |(.., units)| units);
        source.marks.last_outflow = Some((calendar.year, calendar.month_index, before + units));
        Ok(draw)
    }
}

/// One restock of a distributor entry, and what the distributor keeps of why it did not buy.
pub fn transfer(
    catalog: &PriceCatalog,
    world: &mut World,
    economy: &impl Economy,
    calendar: &Calendar,
    target_id: &str,
    entry: &Value,
    demand: i64,
    days_per_month: u32,
) -> Result<Draw, PriceError> {
    let pull = Pull { catalog, calendar, days_per_month, target_id, entry, demand };
    let link = &entry["hubLink"];
    let draw = match world.buildings.get(target_id).cloned() {
        Some(target) if link["selection"] == "nearest" => {
            let categories = goods(entry);
            let mut allowed = Vec::new();
            for id in with_role(catalog, world, "hub", Some(&categories))? {
                let kind = &world.buildings[&id].kind;
                if link["hubTypes"].as_array().is_none_or(|kinds| kinds.iter().any(|allowed| allowed == kind.as_str())) {
                    allowed.push(id);
                }
            }
            let requirement = Requirement {
                categories,
                range: if link["range"].is_null() { None } else { Some(range_of(&link["range"])?) },
                requires_capacity: false,
                direction_order: &link["directionOrder"],
            };
            let sources = rank_hubs(catalog, world, &target, &allowed, &requirement)?;
            if sources.is_empty() {
                Draw::nothing("no_source_link")
            } else {
                // What ends the whole draw, whichever hub is next: the target's own state, or its demand met.
                let settled = ["target_not_found", "not_transfer_period", "target_not_operational", "no_demand", "target_full"];
                let mut transfers = Vec::new();
                let mut refusal = None;
                for source in sources {
                    let drawn = pull.from(world, economy, Some(&source))?;
                    match drawn.reason {
                        None => transfers.extend(drawn.transfers),
                        Some(reason) => {
                            refusal = refusal.or(Some(reason));
                            if settled.contains(&reason) {
                                break;
                            }
                        }
                    }
                }
                Draw { reason: if transfers.is_empty() { refusal } else { None }, transfers }
            }
        }
        _ => pull.from(world, economy, None)?,
    };

    // Only what is worth saying is kept: a purchase that went through clears what was said.
    let silent = matches!(draw.reason, Some("not_transfer_period" | "no_demand" | "target_not_found"));
    if let Some(target) = world.buildings.get_mut(target_id).filter(|_| !silent) {
        let category = goods(entry)[0];
        match draw.reason {
            None => target.marks.transfer_refusal = None,
            Some(reason) => {
                let same = target.marks.transfer_refusal.as_ref().is_some_and(|(r, c, _)| r == reason && c == category);
                if !same {
                    target.marks.transfer_refusal = Some((reason.to_owned(), category.to_owned(), calendar.turn));
                }
            }
        }
    }
    Ok(draw)
}
