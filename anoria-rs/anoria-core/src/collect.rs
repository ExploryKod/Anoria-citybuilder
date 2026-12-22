//! A hub buys from its producers what its room, its storage orders and its money let it take (`CollectResourceToHub.js`).

use std::collections::BTreeMap;

use serde_json::Value;

use crate::ages;
use crate::harvest::is_operational;
use crate::price::{PriceCatalog, PriceError};
use crate::serving;
use crate::world::{Building, Calendar, StorageOrder, World, add, amount_of, distance, matches, take};

/// The share of a hub a good may fill when the player gave no order, in percent.
const DEFAULT_PERCENT: i64 = 30;

/// What a producer asks for a unit, in centimes.
pub trait Sellers {
    fn selling_price(&self, world: &World, source_id: &str, category: &str) -> Result<i64, PriceError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Transfer {
    pub source_id: String,
    pub category: String,
    pub amount: i64,
}

/// Why units waiting at producers were not bought.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Refusal {
    pub waiting: i64,
    pub limits: BTreeMap<String, i64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Collection {
    /// Why nothing was collected.
    pub reason: Option<&'static str>,
    pub transfers: Vec<Transfer>,
    pub refusals: BTreeMap<String, Refusal>,
}

impl Collection {
    fn nothing(reason: &'static str) -> Self {
        Self { reason: Some(reason), ..Self::default() }
    }

    fn waiting(&mut self, category: &str, units: i64) {
        self.refusals.entry(category.to_owned()).or_default().waiting += units;
    }

    fn refuse(&mut self, category: &str, reason: &str, units: i64) {
        if units > 0 {
            *self.refusals.entry(category.to_owned()).or_default().limits.entry(reason.to_owned()).or_default() += units;
        }
    }
}

fn goods(role: &Value) -> Vec<&str> {
    role["categories"].as_array().into_iter().flatten().filter_map(Value::as_str).collect()
}

fn first_role<'c>(catalog: &'c PriceCatalog, kind: &str, role: &str) -> Result<Option<&'c Value>, PriceError> {
    Ok(catalog.roles(kind)?.iter().find(|entry| entry["role"] == role))
}

/// The months a hub collects in: what its role says, else whenever one of its producers may sell.
pub(crate) fn collects_now(catalog: &PriceCatalog, collector: &Value, calendar: &Calendar) -> Result<bool, PriceError> {
    if !collector["schedule"].is_null() {
        return matches(&collector["schedule"], calendar);
    }
    let collected = goods(collector);
    let mut producers = 0;
    let mut open = false;
    for kind in catalog.building_types() {
        for entry in catalog.roles(kind)? {
            if entry["role"] != "producer" || !goods(entry).iter().any(|good| collected.contains(good)) {
                continue;
            }
            producers += 1;
            if entry["sale"].is_null() {
                open = true;
                continue;
            }
            let window = &entry["sale"]["schedule"];
            let by_month = window["unit"] == "month" && window["values"].is_array();
            if !by_month && window["unit"] != "monthIndex" {
                return Err(PriceError::new(format!("the collection months cannot be derived from the sale window of {kind}")));
            }
            open |= matches(window, calendar)?;
        }
    }
    if producers == 0 {
        return Err(PriceError::new(format!("no producer makes what is collected ({})", collected.join("/"))));
    }
    Ok(open)
}

/// How many units of a good the hub's storage orders and free space still let in (`HubStorageOrdersPolicy.js`).
pub(crate) fn room_for(
    category: &str,
    hub_goods: &[&str],
    orders: &BTreeMap<String, StorageOrder>,
    stocks: &BTreeMap<String, i64>,
    capacity: i64,
) -> i64 {
    let order = orders.get(category);
    if order.is_some_and(|order| order.mode == "refuse" || order.mode == "empty") {
        return 0;
    }
    let percent = order.map_or(DEFAULT_PERCENT, |order| (((order.max_percent + 5).div_euclid(10)) * 10).clamp(10, 100));
    let capacity = capacity.max(0);
    let ceiling = if hub_goods.contains(&category) { capacity * percent / 100 } else { capacity * DEFAULT_PERCENT / 100 };
    let held: i64 = hub_goods.iter().map(|good| amount_of(stocks, good).max(0)).sum();
    (ceiling - amount_of(stocks, category).max(0)).max(0).min((capacity - held).max(0))
}

/// The age of what the hub took goes with it: the oldest units of each source go first.
fn carry_ages(
    catalog: &PriceCatalog,
    world: &mut World,
    hub_id: &str,
    hub_before: &Building,
    moves: &[(Transfer, i64)],
    turn: u32,
) -> Result<(), PriceError> {
    let mut hub_stock = hub_before.stocks.clone();
    for (transfer, source_stock) in moves {
        let source = world.buildings.get_mut(&transfer.source_id).expect("a source collected from");
        if catalog.shelf_life_months_at(&source.kind, &transfer.category)?.is_infinite() {
            continue;
        }
        let from = ages::reconcile(source.stock_ages.get(&transfer.category).map_or(&[], Vec::as_slice), *source_stock, turn);
        let (taken, rest) = ages::take_oldest(&from, transfer.amount);
        source.stock_ages.insert(transfer.category.clone(), rest);

        let held = hub_stock.entry(transfer.category.clone()).or_default();
        let hub = world.buildings.get_mut(hub_id).expect("the collecting hub");
        let to = ages::reconcile(hub.stock_ages.get(&transfer.category).map_or(&[], Vec::as_slice), *held, turn);
        hub.stock_ages.insert(transfer.category.clone(), ages::add(&to, &taken));
        *held += transfer.amount;
    }
    Ok(())
}

/// One collection pass of a hub over its sources, with `budget` centimes to spend.
pub fn collect(
    catalog: &PriceCatalog,
    world: &mut World,
    sellers: &impl Sellers,
    calendar: &Calendar,
    hub_id: &str,
    source_ids: &[&str],
    mut budget: i64,
) -> Result<Collection, PriceError> {
    let Some(hub) = world.buildings.get(hub_id).cloned() else {
        return Ok(Collection::nothing("hub_not_found"));
    };
    let no_role = |role: &str| PriceError::new(format!("\"{}\" has no {role} role", hub.kind));
    let Some(collector) = first_role(catalog, &hub.kind, "collector")? else {
        return Ok(Collection::nothing("not_collection_period"));
    };
    if !collects_now(catalog, collector, calendar)? {
        return Ok(Collection::nothing("not_collection_period"));
    }
    if !is_operational(catalog, &hub)? {
        return Ok(Collection::nothing("hub_not_operational"));
    }
    let categories = goods(collector);
    let total_key = match (collector["totalKey"].as_str(), categories.as_slice()) {
        (Some(key), _) => key,
        (None, [only]) => only,
        _ => return Err(PriceError::new(format!("the collector of \"{}\" declares no totalKey", hub.kind))),
    };
    let range = match &collector["range"] {
        Value::Null => i64::MAX,
        value if value == "Infinity" => i64::MAX,
        value => value.as_i64().ok_or_else(|| PriceError::new(format!("a range must be a whole number, got {value}")))?,
    };

    let max_stock = hub.max_stock.ok_or_else(|| PriceError::new(format!("{hub_id} declares no maxStock")))?;
    let held = amount_of(&hub.stocks, total_key).max(0);
    let mut capacity = if max_stock > 0 { (max_stock - held).max(0) } else { i64::MAX };
    if capacity <= 0 {
        return Ok(Collection::nothing("hub_full"));
    }
    let hub_goods = goods(first_role(catalog, &hub.kind, "hub")?.ok_or_else(|| no_role("hub"))?);

    let mut running = hub.stocks.clone();
    let mut result = Collection::default();
    let mut short_of_money = false;
    let mut unpaid: Vec<String> = Vec::new();
    let mut moves: Vec<(Transfer, i64)> = Vec::new();

    for &source_id in source_ids {
        let Some(source) = world.buildings.get(source_id) else { continue };
        let entries: Vec<&Value> = catalog.roles(&source.kind)?.iter().filter(|entry| entry["role"] == "producer").collect();
        // Only goods this hub collects, each of them: a producer of several sells every one the hub takes.
        let mut sold: Vec<&str> = Vec::new();
        for good in entries.iter().flat_map(|entry| goods(entry)).filter(|good| categories.contains(good)) {
            if !sold.contains(&good) {
                sold.push(good);
            }
        }
        if sold.is_empty() {
            continue;
        }
        let sale = entries.iter().find(|entry| !entry["sale"].is_null() && goods(entry).iter().any(|good| categories.contains(good)));
        let refused = if catalog.definition(&source.kind)?["requiresRoad"] != false && source.road_count <= 0 {
            Some("source_no_road")
        } else if range != i64::MAX && distance(&hub, source) > range {
            Some("source_out_of_range")
        } else if let Some(entry) = sale
            && !matches(&entry["sale"]["schedule"], calendar)?
        {
            Some("source_sale_window")
        } else {
            None
        };
        if let Some(reason) = refused {
            for good in sold {
                let held = amount_of(&source.stocks, good);
                result.waiting(good, held);
                result.refuse(good, reason, held);
            }
            continue;
        }

        for category in sold {
            let available = amount_of(&world.buildings[source_id].stocks, category);
            result.waiting(category, available);
            let room = room_for(category, &hub_goods, &hub.storage_orders, &running, max_stock);
            // The hub pays for what it takes: it takes only what its money and its suppliers' credit cover.
            let price = sellers.selling_price(world, source_id, category)?;
            if price < 0 {
                return Err(PriceError::new(format!("{source_id} sells {category} at {price}: the hub cannot buy it")));
            }
            let wanted = available.min(capacity.max(0)).min(room);
            if wanted < available {
                let reason = if capacity <= 0 || capacity <= room { "hub_full" } else { "storage_order" };
                result.refuse(category, reason, available - wanted);
            }
            // An agreement costs nothing: it is always affordable.
            let amount = if price == 0 { wanted } else { wanted.min(budget.div_euclid(price)) };
            if amount < wanted {
                short_of_money = true;
                if !unpaid.iter().any(|id| id == source_id) {
                    unpaid.push(source_id.to_owned());
                }
                result.refuse(category, "no_budget", wanted - amount);
            }
            if amount <= 0 {
                continue;
            }
            budget -= amount * price;
            *running.entry(category.to_owned()).or_default() += amount;
            let source = world.buildings.get_mut(source_id).expect("the source just read");
            take(&mut source.stocks, category, amount, &categories, total_key);
            capacity -= amount;
            let transfer = Transfer { source_id: source_id.to_owned(), category: category.to_owned(), amount };
            moves.push((transfer.clone(), available));
            result.transfers.push(transfer);
        }
    }

    for source_id in unpaid {
        world.buildings.get_mut(&source_id).expect("a source read above").unpaid_by_hub = true;
    }
    if result.transfers.is_empty() {
        result.reason = Some(if short_of_money { "no_budget" } else { "nothing_to_collect" });
        return Ok(result);
    }

    let stocks = &mut world.buildings.get_mut(hub_id).expect("the collecting hub").stocks;
    for transfer in &result.transfers {
        add(stocks, &transfer.category, transfer.amount, &categories, total_key);
    }
    let total = amount_of(stocks, total_key).min(max_stock).max(0);
    stocks.insert(total_key.to_owned(), total);
    carry_ages(catalog, world, hub_id, &hub, &moves, calendar.turn as u32)?;

    // Filed under the producer that delivered, so the hub serves its clients as that producer asks.
    let mut stock_after: BTreeMap<&str, i64> = BTreeMap::new();
    for transfer in &result.transfers {
        let after = stock_after.entry(&transfer.category).or_insert_with(|| amount_of(&hub.stocks, &transfer.category));
        *after += transfer.amount;
        serving::deposit(world, hub_id, &transfer.category, &transfer.source_id, transfer.amount, *after)?;
    }
    Ok(result)
}
