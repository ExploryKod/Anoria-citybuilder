//! A building hands its goods, or its service, to the consumers in its reach (`DistributeResourceToConsumers.js`, `RoundRobinDistribution.js`),
//! and a consumer uses up what it holds (`ConsumeResource.js`).

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::book::PriceBook;
use crate::collect::Sellers;
use crate::harvest::is_operational;
use crate::price::{PriceCatalog, PriceError};
use crate::world::{
    Building, Calendar, CutOff, Missed, Outcome, ShortfallMonth, Shortfalls, World, add, amount_of, matches, normalise, take,
};

/// What the rest of the game tells about the consumers.
pub trait Households {
    /// What a consumer can spend now, in centimes.
    fn funds_of(&self, consumer_id: &str) -> Result<i64, PriceError>;
    fn is_service_cut_off(&self, house_id: &str, service: &str, year: i64, month_index: i64) -> Result<bool, PriceError>;
    /// The houses, `(id, inhabitants)`, in the order a bounded service's rule serves them.
    fn order(&self, rule: &str, houses: &[(&str, i64)]) -> Result<Vec<String>, PriceError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Handed {
    pub consumer_id: String,
    pub category: String,
    pub amount: i64,
    /// What the unit was paid, in centimes; `None` for a service.
    pub unit_price: Option<i64>,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Distribution {
    /// Why nothing was distributed.
    pub reason: Option<&'static str>,
    pub transfers: Vec<Handed>,
}

impl Distribution {
    fn nothing(reason: &'static str) -> Self {
        Self { reason: Some(reason), transfers: Vec::new() }
    }
}

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

fn goods(entry: &Value) -> Vec<&str> {
    entry["categories"].as_array().into_iter().flatten().filter_map(Value::as_str).collect()
}

pub(crate) fn total_key_of<'e>(entry: &'e Value, kind: &str) -> Result<&'e str, PriceError> {
    match (entry["totalKey"].as_str(), goods(entry).as_slice()) {
        (Some(key), _) => Ok(key),
        (None, [only]) => Ok(only),
        _ => Err(error(format!("a role of \"{kind}\" declares no totalKey"))),
    }
}

fn needs_road(catalog: &PriceCatalog, building: &Building) -> Result<bool, PriceError> {
    Ok(catalog.definition(&building.kind)?["requiresRoad"] != false && building.road_count <= 0)
}

fn period_key(unit: &Value, calendar: &Calendar) -> Result<i64, PriceError> {
    match unit.as_str() {
        Some("year") => Ok(calendar.year),
        Some("month") => Ok(calendar.month_number()),
        _ => Err(error(format!("unknown period unit {unit}"))),
    }
}

fn consumer_role<'c>(catalog: &'c PriceCatalog, kind: &str, category: Option<&str>, mode: &str) -> Result<Option<&'c Value>, PriceError> {
    catalog.role_entry(kind, "consumer", category, Some(mode))
}

/// What a consumer uses in one period: its inhabitants times the amount of its need.
fn demand_of(building: &Building, need: &Value) -> f64 {
    building.inhabitants.max(0) as f64 * need["amount"].as_f64().unwrap_or(0.0)
}

/// What a consumer can still take to hold its stock target.
pub(crate) fn deficit(catalog: &PriceCatalog, consumer: &Building, category: &str) -> Result<i64, PriceError> {
    let need = consumer_role(catalog, &consumer.kind, Some(category), "quantity")?;
    let target = need.and_then(|need| Some((need, need["stockTarget"]["periods"].as_f64()?)));
    let Some((need, periods)) = target else {
        return Err(error(format!("\"{}\" holds no stock target for {category}: an unlimited consumer is not ported", consumer.kind)));
    };
    let held = amount_of(&consumer.stocks, total_key_of(need, &consumer.kind)?).max(0);
    Ok(((demand_of(consumer, need) * periods).ceil() as i64 - held).max(0))
}

/// The small needs are filled fully, what is left is shared equally between the others.
pub(crate) fn fair_shares(caps: &[i64], available: i64) -> Vec<i64> {
    let mut order: Vec<usize> = (0..caps.len()).collect();
    order.sort_by_key(|index| caps[*index]);
    let mut shares = vec![0; caps.len()];
    let mut left = available.max(0);
    for (rank, index) in order.iter().enumerate() {
        shares[*index] = caps[*index].min(left / (caps.len() - rank) as i64).max(0);
        left -= shares[*index];
    }
    shares
}

struct Taker {
    id: String,
    cap: i64,
    funds: i64,
}

struct Unmet {
    consumer_id: String,
    unpaid: i64,
    shortage: i64,
}

/// What each consumer is still missing this month, and why.
fn record_shortfalls(world: &mut World, unmet: &[Unmet], need: &str, calendar: &Calendar) {
    for entry in unmet {
        let consumer = world.buildings.get_mut(&entry.consumer_id).expect("a consumer just served");
        let stored = consumer.shortfall_of_supply.take();
        let (mut current, previous) = match stored {
            Some(stored) if stored.current.year == calendar.year && stored.current.month_index == calendar.month_index => {
                (stored.current, stored.previous)
            }
            stored => (
                ShortfallMonth { year: calendar.year, month_index: calendar.month_index, by_need: BTreeMap::new() },
                stored.map(|stored| stored.current),
            ),
        };
        let before: Missed = current.by_need.get(need).cloned().unwrap_or_default();
        let same_day = before.turn == Some(calendar.turn);
        current.by_need.insert(
            need.to_owned(),
            Missed {
                unpaid: before.unpaid - if same_day { before.day_unpaid } else { 0 } + entry.unpaid,
                shortage: before.shortage - if same_day { before.day_shortage } else { 0 } + entry.shortage,
                turn: Some(calendar.turn),
                day_unpaid: entry.unpaid,
                day_shortage: entry.shortage,
            },
        );
        consumer.shortfall_of_supply = Some(Shortfalls { current, previous });
    }
}

/// One pass of a distributor over its consumers. `days_per_month` is the game's calendar, which dates how fresh a unit is.
pub fn distribute(
    catalog: &PriceCatalog,
    world: &mut World,
    sellers: &impl Sellers,
    households: &impl Households,
    calendar: &Calendar,
    source_id: &str,
    consumer_ids: &[&str],
    category: Option<&str>,
    days_per_month: u32,
) -> Result<Distribution, PriceError> {
    let Some(source) = world.buildings.get(source_id).cloned() else {
        return Ok(Distribution::nothing("source_not_found"));
    };
    let entry = catalog.role_entry(&source.kind, "distributor", category, None)?;
    let schedule = entry.map_or(&Value::Null, |entry| &entry["schedule"]);
    if !matches(schedule, calendar)? {
        return Ok(Distribution::nothing("not_distribution_period"));
    }
    if !is_operational(catalog, &source)? {
        return Ok(Distribution::nothing("source_not_operational"));
    }
    let entry = entry.expect("a schedule comes from an entry");
    let categories = goods(entry);
    let mut seen = BTreeSet::new();
    let consumer_ids: Vec<&str> = consumer_ids.iter().copied().filter(|id| !id.is_empty() && seen.insert(*id)).collect();
    if consumer_ids.is_empty() {
        return Ok(Distribution::nothing("no_consumers"));
    }
    if entry["consumption"] == "flag" {
        return serve(catalog, world, households, calendar, source_id, &source, entry, &consumer_ids);
    }

    let total_key = total_key_of(entry, &source.kind)?;
    // Every good filed under the total is kept in step, not only those handed out.
    let filed = catalog.categories_of_total(total_key);
    let stock_categories = if filed.is_empty() { categories.clone() } else { filed };
    let mut source_stock = source.stocks.clone();
    normalise(&mut source_stock, &stock_categories, total_key);
    let initial = source_stock.clone();
    let available: i64 = categories.iter().map(|category| amount_of(&source_stock, category)).sum();

    let mut takers = Vec::new();
    for id in consumer_ids {
        let Some(consumer) = world.buildings.get(id) else { continue };
        if needs_road(catalog, consumer)? {
            continue;
        }
        let first = categories.first().copied().ok_or_else(|| error(format!("\"{}\" distributes no good", source.kind)))?;
        takers.push(Taker { id: id.to_owned(), cap: deficit(catalog, consumer, first)?, funds: households.funds_of(id)? });
    }
    let shares = fair_shares(&takers.iter().map(|taker| taker.cap).collect::<Vec<_>>(), available);

    // The price and the ages of each good, read once: the units of a stall go oldest first, and a stale one costs less.
    let mut pricing: BTreeMap<&str, (i64, crate::ages::Batches)> = BTreeMap::new();
    let mut handed_out: BTreeMap<&str, i64> = BTreeMap::new();
    let mut result = Distribution::default();
    let mut unmet = Vec::new();
    for (index, taker) in takers.iter().enumerate() {
        let mut units = shares[index];
        let mut funds = taker.funds;
        // From a good that changes each day, so that a house that takes a basket now and then does not always get the same one.
        let mut cursor = index + calendar.turn as usize;
        let mut misses = 0;
        let mut taken = 0;
        let mut blocked_by_money = false;
        while units > 0 && misses < categories.len() {
            let category = categories[cursor % categories.len()];
            cursor += 1;
            if amount_of(&source_stock, category) <= 0 {
                misses += 1;
                continue;
            }
            if !pricing.contains_key(category) {
                let base = sellers.selling_price(world, source_id, category)?;
                let ages = source.stock_ages.get(category).map_or(&[][..], Vec::as_slice);
                let ages = crate::ages::reconcile(ages, amount_of(&initial, category), calendar.turn as u32);
                pricing.insert(category, (base, ages));
            }
            let (base, ages) = &pricing[category];
            let nth = handed_out.get(category).copied().unwrap_or(0);
            let price =
                PriceBook::fresh_unit_price(catalog, *base, &source.kind, category, ages, nth, calendar.turn as u32, days_per_month)?;
            if price < 0 {
                return Err(error(format!("\"{category}\" has no price to be paid: got {price}")));
            }
            if funds < price {
                blocked_by_money = true;
                misses += 1;
                continue;
            }
            misses = 0;
            take(&mut source_stock, category, 1, &stock_categories, total_key);
            let consumer = world.buildings.get_mut(&taker.id).expect("a taker is in the world");
            add(&mut consumer.stocks, category, 1, &stock_categories, total_key);
            funds -= price;
            *handed_out.entry(category).or_default() += 1;
            result.transfers.push(Handed {
                consumer_id: taker.id.clone(),
                category: category.to_owned(),
                amount: 1,
                unit_price: Some(price),
            });
            units -= 1;
            taken += 1;
        }
        let missing = (taker.cap - taken).max(0);
        unmet.push(Unmet {
            consumer_id: taker.id.clone(),
            unpaid: if blocked_by_money { missing } else { 0 },
            shortage: if blocked_by_money { 0 } else { missing },
        });
    }
    record_shortfalls(world, &unmet, total_key, calendar);

    if result.transfers.is_empty() {
        result.reason = Some(if available <= 0 { "source_empty" } else { "nothing_distributed" });
        return Ok(result);
    }
    world.buildings.get_mut(source_id).expect("the source").stocks.extend(source_stock);
    Ok(result)
}

/// A service: no stock anywhere, each house reached is marked served for the period.
#[allow(clippy::too_many_arguments)]
fn serve(
    catalog: &PriceCatalog,
    world: &mut World,
    households: &impl Households,
    calendar: &Calendar,
    source_id: &str,
    source: &Building,
    entry: &Value,
    consumer_ids: &[&str],
) -> Result<Distribution, PriceError> {
    let Some(category) = goods(entry).first().copied() else {
        return Ok(Distribution::nothing("unknown_resource_category"));
    };
    let capacity = &entry["capacity"];
    let bounded = !capacity.is_null();
    let limit = if bounded {
        let per_worker = capacity["inhabitantsPerWorker"].as_i64();
        let per_worker = per_worker.ok_or_else(|| error(format!("\"{}\" declares no inhabitantsPerWorker", source.kind)))?;
        source.workers.unwrap_or(0) * per_worker
    } else {
        i64::MAX
    };

    let mut candidates: Vec<(&str, i64, &Value)> = Vec::new();
    let mut used = 0;
    for &id in consumer_ids {
        let Some(consumer) = world.buildings.get(id) else { continue };
        if needs_road(catalog, consumer)? {
            continue;
        }
        let Some(need) = consumer_role(catalog, &consumer.kind, Some(category), "flag")? else { continue };
        let lock = &need["periodLock"];
        if lock.is_null() {
            continue;
        }
        let key = period_key(&lock["unit"], calendar)?;
        let ran = match lock["field"].as_str() {
            Some(field) => consumer.locks.get(field),
            None => consumer.served_flags.get(category),
        };
        if ran == Some(&key) {
            // Already served by this building: it counts against its capacity.
            if consumer.served_by.get(category).is_some_and(|by| by == source_id) {
                used += consumer.inhabitants;
            }
            continue;
        }
        candidates.push((id, consumer.inhabitants, lock));
    }
    let ordered: Vec<String> = if bounded {
        let rule = capacity["serveFirst"].as_str().ok_or_else(|| error(format!("\"{}\" declares no serveFirst", source.kind)))?;
        households.order(rule, &candidates.iter().map(|(id, people, _)| (*id, *people)).collect::<Vec<_>>())?
    } else {
        candidates.iter().map(|(id, ..)| (*id).to_owned()).collect()
    };

    let mut result = Distribution::default();
    for id in &ordered {
        let (_, people, lock) = *candidates
            .iter()
            .find(|(candidate, ..)| candidate == id)
            .ok_or_else(|| error(format!("the service queue named house {id}, which was not asked")))?;
        if used + people > limit {
            continue;
        }
        let house = world.buildings.get_mut(id).expect("a candidate is in the world");
        if households.is_service_cut_off(id, category, calendar.year, calendar.month_index)? {
            let mut categories = match house.cut_off.take() {
                Some(kept) if kept.year == calendar.year && kept.month_index == calendar.month_index => kept.categories,
                _ => Vec::new(),
            };
            if !categories.iter().any(|kept| kept == category) {
                categories.push(category.to_owned());
            }
            house.cut_off = Some(CutOff { year: calendar.year, month_index: calendar.month_index, categories });
            continue;
        }
        let key = period_key(&lock["unit"], calendar)?;
        match lock["field"].as_str() {
            Some(field) => house.locks.insert(field.to_owned(), key),
            None => house.served_flags.insert(category.to_owned(), key),
        };
        house.cut_off = None;
        if bounded {
            house.served_by.insert(category.to_owned(), source_id.to_owned());
        }
        used += people;
        result.transfers.push(Handed { consumer_id: id.clone(), category: category.to_owned(), amount: 1, unit_price: None });
    }
    if result.transfers.is_empty() {
        result.reason = Some("nothing_distributed");
    }
    Ok(result)
}

/// A building uses up what its need asks for the period. Returns why it did not, when it did not.
pub fn consume(
    catalog: &PriceCatalog,
    world: &mut World,
    calendar: &Calendar,
    building_id: &str,
    category: Option<&str>,
) -> Result<Option<&'static str>, PriceError> {
    let Some(building) = world.buildings.get_mut(building_id) else {
        return Ok(Some("building_not_found"));
    };
    let need = consumer_role(catalog, &building.kind, category, "quantity")?;
    // The founders eat theirs a meal a day (`founders.rs`).
    if need.is_some_and(|need| need["mealByMeal"] == true) {
        return Ok(Some("eaten_meal_by_meal"));
    }
    let schedule = need.map_or(&Value::Null, |need| &need["schedule"]);
    if !matches(schedule, calendar)? {
        return Ok(Some("not_consumption_period"));
    }
    let need = need.expect("a schedule comes from an entry");
    let lock = &need["periodLock"];
    let (Some(field), Some(outcome_field)) = (lock["field"].as_str(), need["outcomeField"].as_str()) else {
        return Err(error(format!("a need of \"{}\" declares no lock field or no outcomeField", building.kind)));
    };
    let key = period_key(&lock["unit"], calendar)?;
    if building.locks.get(field) == Some(&key) {
        return Ok(Some("already_consumed_this_period"));
    }
    if building.inhabitants <= 0 {
        return Ok(Some("no_population"));
    }
    let categories = goods(need);
    let total_key = total_key_of(need, &building.kind)?;
    let demand = demand_of(building, need);

    let wanted = demand.max(0.0).floor() as i64;
    let mut remaining = wanted;
    let mut categories_taken = Vec::new();
    let mut taken_by_category = BTreeMap::new();
    normalise(&mut building.stocks, &categories, total_key);
    for good in categories {
        let taken = amount_of(&building.stocks, good).min(remaining);
        if taken > 0 {
            take(&mut building.stocks, good, taken, &goods(need), total_key);
            remaining -= taken;
            categories_taken.push(good.to_owned());
            taken_by_category.insert(good.to_owned(), taken);
        }
    }
    let taken = wanted - remaining;
    building.locks.insert(field.to_owned(), key);
    building.outcomes.insert(
        outcome_field.to_owned(),
        Outcome {
            month: calendar.month_number(),
            demand,
            taken,
            total_unfed: (demand - taken as f64).ceil().max(0.0) as i64,
            categories_taken,
            taken_by_category,
        },
    );
    Ok(None)
}
