//! What surrounds a hub's collection (`RunHubSurplusCycle.js`, `ProcessHubCollection.js`, `EmptyHubGoods.js`, `MarkFailedSales.js`, the
//! flags) and the deals a demolished merchant house takes with it (`DiscardMerchantDeals.js`).

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::ages;
use crate::book::PriceBook;
use crate::collect::{Collection, Transfer, collect, collects_now};
use crate::harvest::is_operational;
use crate::links::{all_goods, entries, goods, hub_goods, range_of, rebalance, with_role};
use crate::price::{PriceCatalog, PriceError};
use crate::serving;
use crate::storage::{give_up_deals, mode_of, plan, room_for};
use crate::transfer::{move_ages, share_by_expenditure};
use crate::turn::{Economy, Event, Turn, record};
use crate::world::{
    Building, Calendar, CarryOver, CollectionRefusals, FailedSale, HubTransfer, SaleToHub, Stock, World, add, amount_of, distance, matches, take,
};

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

fn collector_role<'c>(catalog: &'c PriceCatalog, kind: &str) -> Result<Option<&'c Value>, PriceError> {
    catalog.role_entry(kind, "collector", None, None)
}

/// The goods a collector takes and the aggregate it files them under.
fn collector_shape<'c>(catalog: &'c PriceCatalog, kind: &str) -> Result<(Vec<&'c str>, &'c str), PriceError> {
    let role = collector_role(catalog, kind)?.ok_or_else(|| error(format!("\"{kind}\" has no collector role")))?;
    let categories = goods(role);
    let total_key = role["totalKey"]
        .as_str()
        .or((categories.len() == 1).then(|| categories[0]))
        .ok_or_else(|| error(format!("the collector of \"{kind}\" declares no totalKey")))?;
    Ok((categories, total_key))
}

fn collects(catalog: &PriceCatalog, hub: &Building, calendar: &Calendar) -> Result<bool, PriceError> {
    match collector_role(catalog, &hub.kind)? {
        Some(role) => collects_now(catalog, role, calendar),
        None => Ok(false),
    }
}

fn collector_range(catalog: &PriceCatalog, kind: &str) -> Result<i64, PriceError> {
    match collector_role(catalog, kind)? {
        Some(role) if !role["range"].is_null() => range_of(&role["range"]),
        _ => Ok(i64::MAX),
    }
}

/// The hubs that can take a good, best first, with the room each has: those ordered to fetch it, then the nearest, then the roomiest.
fn destinations(
    catalog: &PriceCatalog,
    world: &World,
    hubs: &[String],
    category: &str,
    from: &Building,
    in_reach: impl Fn(&Building) -> Result<bool, PriceError>,
) -> Result<Vec<(String, i64)>, PriceError> {
    let mut found = Vec::new();
    for id in hubs {
        let Some(hub) = world.buildings.get(id) else { continue };
        if !in_reach(hub)? {
            continue;
        }
        let stored = hub_goods(catalog, &hub.kind)?;
        if !stored.contains(&category) || !is_operational(catalog, hub)? {
            continue;
        }
        let room = room_for(catalog, hub, category, &hub.stocks)?;
        if room <= 0 {
            continue;
        }
        let fetch = mode_of(catalog, hub, category)? == "fetch";
        found.push((!fetch, distance(from, hub), -room, id.clone()));
    }
    found.sort();
    Ok(found.into_iter().map(|(.., room, id)| (id, -room)).collect())
}

/// What a hub sold to another hub: two companies, so a sale and a purchase.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HubSale {
    pub seller_id: String,
    pub buyer_id: String,
    pub category: String,
    pub quantity: i64,
    /// What a unit was paid on average, in centimes.
    pub unit_price: i64,
}

/// A hub ordered to empty a good sells some of it to the other hubs, a little each turn, as far as they can pay.
fn empty_goods(
    catalog: &PriceCatalog,
    world: &mut World,
    economy: &impl Economy,
    turn: &Turn,
    events: &mut Vec<Event>,
) -> Result<(), PriceError> {
    let hubs = with_role(catalog, world, "hub", None)?;
    let before: Vec<Building> = hubs.iter().map(|id| world.buildings[id].clone()).collect();
    for (id, hub) in hubs.iter().zip(&before) {
        let rate = catalog.role_entry(&hub.kind, "hub", None, None)?.and_then(|role| role["emptyRate"].as_i64());
        let rate = rate.filter(|rate| *rate > 0).ok_or_else(|| error(format!("\"{}\" declares no emptyRate", hub.kind)))?;
        let sent = run_transfers(catalog, world, economy, id, hub, rate, turn, events)?;

        let mut emptying = BTreeMap::new();
        let (lines, _) = plan(catalog, hub, &hub.stocks)?;
        for good in lines.iter().filter(|line| line.mode == "empty").flat_map(|line| line.goods.iter().copied()) {
            let gone = amount_of(&sent, good);
            let stock = amount_of(&hub.stocks, good) - gone;
            if stock <= 0 {
                continue;
            }
            let mut left = stock.min(rate - gone);
            let mut moved = 0;
            let mut unpaid = false;
            let others: Vec<String> = hubs.iter().filter(|other| *other != id).cloned().collect();
            for (destination, room) in destinations(catalog, world, &others, good, hub, |_| Ok(true))? {
                let amount = left.min(room);
                if amount <= 0 {
                    continue;
                }
                let bought = sell(catalog, world, economy, id, &destination, good, amount, turn, events)?;
                unpaid |= bought < amount;
                left -= bought;
                moved += bought;
                if left <= 0 {
                    break;
                }
            }
            let state = if moved > 0 || gone > 0 {
                "moving"
            } else if unpaid {
                "unpaid"
            } else {
                "blocked"
            };
            emptying.insert(good.to_owned(), state.to_owned());
        }
        world.buildings.get_mut(id).expect("a hub").marks.hub_emptying = emptying;
    }
    Ok(())
}

/// The day's part of what the player sent to other hubs; the units that left, by good.
#[allow(clippy::too_many_arguments)]
fn run_transfers(
    catalog: &PriceCatalog,
    world: &mut World,
    economy: &impl Economy,
    id: &str,
    hub: &Building,
    rate: i64,
    turn: &Turn,
    events: &mut Vec<Event>,
) -> Result<Stock, PriceError> {
    let mut sent = Stock::new();
    let mut left = Vec::new();
    for transfer in &hub.hub_transfers {
        let gone = amount_of(&sent, &transfer.good);
        let stock = amount_of(&hub.stocks, &transfer.good) - gone;
        let Some(destination) = world.buildings.get(&transfer.to_id) else { continue };
        if stock <= 0 {
            continue;
        }
        let today = transfer.units.min(stock).min(rate - gone);
        if today <= 0 {
            left.push(HubTransfer { state: "moving".to_owned(), ..transfer.clone() });
            continue;
        }
        let works = is_operational(catalog, destination)?;
        let fits = if works { today.min(room_for(catalog, destination, &transfer.good, &destination.stocks)?) } else { 0 };
        let amount = if fits > 0 { sell(catalog, world, economy, id, &transfer.to_id, &transfer.good, fits, turn, events)? } else { 0 };
        if amount > 0 {
            sent.insert(transfer.good.clone(), gone + amount);
        }
        if transfer.units > amount {
            let state = if amount > 0 {
                "moving"
            } else if fits > 0 {
                "unpaid"
            } else {
                "blocked"
            };
            left.push(HubTransfer { units: transfer.units - amount, state: state.to_owned(), ..transfer.clone() });
        }
    }
    world.buildings.get_mut(id).expect("a hub").hub_transfers = left;
    Ok(sent)
}

/// One hub sells a good to another at its price by the freshness of the units, as far as the buyer can pay; the units that went. A deal is no good: it has no
/// price and changes hub for nothing.
#[allow(clippy::too_many_arguments)]
fn sell(
    catalog: &PriceCatalog,
    world: &mut World,
    economy: &impl Economy,
    seller_id: &str,
    buyer_id: &str,
    good: &str,
    amount: i64,
    turn: &Turn,
    events: &mut Vec<Event>,
) -> Result<i64, PriceError> {
    let now = turn.calendar.turn;
    if !catalog.is_good(good) {
        move_goods(catalog, world, seller_id, buyer_id, good, amount, now)?;
        return Ok(amount);
    }
    let base = economy.selling_price(world, seller_id, good)?;
    let seller = &world.buildings[seller_id];
    let book = seller.stock_ages.get(good).map_or(&[][..], Vec::as_slice);
    let ages = ages::reconcile(book, amount_of(&seller.stocks, good), now as u32);
    let price_of = |_: usize, nth: i64| PriceBook::fresh_unit_price(catalog, base, &seller.kind, good, &ages, nth, now as u32, turn.days_per_month);
    let (amounts, spent) = share_by_expenditure(&[amount], amount, price_of, economy.purchasing_power(buyer_id)?)?;
    let quantity = amounts[0];
    if quantity == 0 {
        return Ok(0);
    }
    move_goods(catalog, world, seller_id, buyer_id, good, quantity, now)?;
    let sale = HubSale {
        seller_id: seller_id.to_owned(),
        buyer_id: buyer_id.to_owned(),
        category: good.to_owned(),
        quantity,
        unit_price: (2 * spent[0] + quantity) / (2 * quantity),
    };
    record(world, economy, events, Event::HubSale(sale))?;
    Ok(quantity)
}

fn move_goods(
    catalog: &PriceCatalog,
    world: &mut World,
    from_id: &str,
    to_id: &str,
    good: &str,
    amount: i64,
    turn: i64,
) -> Result<(), PriceError> {
    serving::move_lots(world, from_id, to_id, good, amount)?;
    let (from_kind, to_kind) = (world.buildings[from_id].kind.clone(), world.buildings[to_id].kind.clone());
    let (from_stock, to_stock) = (amount_of(&world.buildings[from_id].stocks, good), amount_of(&world.buildings[to_id].stocks, good));
    let (categories, total_key) = catalog.role_shape(&from_kind, "hub", good)?;
    take(&mut world.buildings.get_mut(from_id).expect("the giving hub").stocks, good, amount, &categories, total_key);
    let (categories, total_key) = catalog.role_shape(&to_kind, "hub", good)?;
    add(&mut world.buildings.get_mut(to_id).expect("the taking hub").stocks, good, amount, &categories, total_key);
    move_ages(catalog, world, from_id, to_id, good, amount, from_stock, to_stock, turn as u32)
}

/// The producers of goods some hub collects.
fn sources(catalog: &PriceCatalog, world: &World) -> Result<Vec<String>, PriceError> {
    let collected: Vec<&str> = all_goods(catalog, "collector")?.into_iter().collect();
    with_role(catalog, world, "producer", Some(&collected))
}

/// A producer whose sale window has just closed with goods unsold says why.
fn mark_failed_sales(catalog: &PriceCatalog, world: &mut World, calendar: &Calendar) -> Result<(), PriceError> {
    let collected = all_goods(catalog, "collector")?;
    for id in sources(catalog, world)? {
        let producer = world.buildings[&id].clone();
        let windows: Vec<&Value> = entries(catalog, &producer.kind, "producer")?
            .into_iter()
            .filter(|entry| !entry["sale"].is_null() && goods(entry).iter().any(|good| collected.contains(good)))
            .collect();
        let Some(first) = windows.first() else { continue };
        if matches(&first["sale"]["schedule"], calendar)? {
            world.buildings.get_mut(&id).expect("a producer").marks.sale_window_open = true;
            continue;
        }
        if !producer.marks.sale_window_open {
            continue;
        }
        let mut unsold: Vec<&str> = Vec::new();
        for good in windows.iter().flat_map(|entry| goods(entry)) {
            if collected.contains(good) && !unsold.contains(&good) && amount_of(&producer.stocks, good) > 0 {
                unsold.push(good);
            }
        }
        let failed = match unsold.first() {
            Some(category) => Some(FailedSale {
                year: calendar.year,
                month_index: calendar.month_index,
                units: unsold.iter().map(|good| amount_of(&producer.stocks, good)).sum(),
                cause: cause(catalog, world, &producer, category)?.to_owned(),
            }),
            None => None,
        };
        let producer = world.buildings.get_mut(&id).expect("a producer");
        producer.marks.sale_window_open = false;
        producer.unpaid_by_hub = false;
        if failed.is_some() {
            producer.marks.failed_sale = failed;
        }
    }
    Ok(())
}

fn cause(catalog: &PriceCatalog, world: &World, producer: &Building, category: &str) -> Result<&'static str, PriceError> {
    let mut in_reach = Vec::new();
    for id in with_role(catalog, world, "collector", Some(&[category]))? {
        let hub = &world.buildings[&id];
        if distance(hub, producer) <= collector_range(catalog, &hub.kind)? {
            in_reach.push(hub);
        }
    }
    if in_reach.is_empty() {
        return Ok("no_hub");
    }
    let mut working = Vec::new();
    for hub in in_reach {
        if is_operational(catalog, hub)? {
            working.push(hub);
        }
    }
    if working.is_empty() {
        return Ok("hub_idle");
    }
    let mut with_room = Vec::new();
    for hub in working {
        let (_, total_key) = collector_shape(catalog, &hub.kind)?;
        if hub.max_stock.is_some_and(|max| amount_of(&hub.stocks, total_key) < max) {
            with_room.push(hub);
        }
    }
    if with_room.is_empty() {
        return Ok("hub_full");
    }
    let mut good_has_room = false;
    for hub in with_room {
        good_has_room |= room_for(catalog, hub, category, &hub.stocks)? > 0;
    }
    Ok(if !good_has_room {
        "good_ceiling"
    } else if producer.unpaid_by_hub {
        "hub_no_money"
    } else {
        "unknown"
    })
}

/// Clears producers' "collected" flags: a producer with a sale window keeps its own while the window is open.
fn reset_collected(
    catalog: &PriceCatalog,
    world: &mut World,
    calendar: &Calendar,
    only_if_set: bool,
    only_sale_windows: bool,
) -> Result<(), PriceError> {
    for id in sources(catalog, world)? {
        let source = world.buildings.get_mut(&id).expect("a source");
        let sale = entries(catalog, &source.kind, "producer")?.into_iter().find(|entry| !entry["sale"].is_null());
        if (only_sale_windows && sale.is_none()) || (only_if_set && !source.marks.collected_by_hub) {
            continue;
        }
        if let Some(entry) = sale
            && matches(&entry["sale"]["schedule"], calendar)?
        {
            continue;
        }
        source.marks.collected_by_hub = false;
    }
    Ok(())
}

fn mark_collecting_schedule(catalog: &PriceCatalog, world: &mut World, calendar: &Calendar) -> Result<(), PriceError> {
    for id in with_role(catalog, world, "hub", None)? {
        let collecting = collects(catalog, &world.buildings[&id], calendar)?;
        world.buildings.get_mut(&id).expect("a hub").marks.is_collecting = collecting;
    }
    Ok(())
}

/// What a hub keeps of why it did not buy what waited.
fn record_refusals(world: &mut World, hub_id: &str, outcome: &Collection, turn: i64) {
    if matches!(outcome.reason, Some("not_collection_period" | "hub_not_found")) {
        return;
    }
    let hub = world.buildings.get_mut(hub_id).expect("the collecting hub");
    let mut goods = hub.marks.collection_refusals.take().map(|kept| kept.goods).unwrap_or_default();
    for (category, refusal) in &outcome.refusals {
        if refusal.waiting > 0 {
            goods.insert(category.clone(), (refusal.waiting, refusal.limits.clone(), turn));
        }
    }
    let hub_reason = outcome.reason.filter(|reason| matches!(*reason, "hub_full" | "hub_not_operational")).map(str::to_owned);
    hub.marks.collection_refusals = Some(CollectionRefusals { hub_reason, goods });
}

/// One hub collects from the producers assigned to it. Returns what it bought.
fn process_collection(
    catalog: &PriceCatalog,
    world: &mut World,
    economy: &impl Economy,
    calendar: &Calendar,
    hub_id: &str,
    source_ids: &[&str],
) -> Result<Vec<Transfer>, PriceError> {
    let Some(hub) = world.buildings.get(hub_id).cloned() else { return Ok(Vec::new()) };
    let (categories, total_key) = collector_shape(catalog, &hub.kind)?;
    let empty = || -> Stock { categories.iter().copied().chain([total_key]).map(|key| (key.to_owned(), 0)).collect() };
    if !is_operational(catalog, &hub)? {
        world.buildings.get_mut(hub_id).expect("the hub").marks.is_collecting = false;
        let refused = Collection { reason: Some("hub_not_operational"), ..Collection::default() };
        record_refusals(world, hub_id, &refused, calendar.turn);
        return Ok(Vec::new());
    }
    world.buildings.get_mut(hub_id).expect("the hub").marks.is_collecting = true;
    let budget = economy.purchasing_power(hub_id)?;
    let outcome = collect(catalog, world, economy, calendar, hub_id, source_ids, budget)?;
    record_refusals(world, hub_id, &outcome, calendar.turn);
    if outcome.reason.is_some() {
        world.buildings.get_mut(hub_id).expect("the hub").marks.last_collection = Some(empty());
        return Ok(Vec::new());
    }

    let mut last = empty();
    last.insert(total_key.to_owned(), outcome.transfers.iter().map(|transfer| transfer.amount).sum());
    world.buildings.get_mut(hub_id).expect("the hub").marks.last_transaction = Some((calendar.year, calendar.month_index));
    for transfer in &outcome.transfers {
        if let Some(amount) = last.get_mut(&transfer.category) {
            *amount += transfer.amount;
        }
        let Some(source) = world.buildings.get_mut(&transfer.source_id) else { continue };
        source.marks.collected_by_hub = true;
        source.marks.activity_collected.insert(transfer.category.clone(), (transfer.amount, calendar.turn));
        let sales = &mut source.marks.sales_to_hub;
        match sales.iter_mut().find(|sale| sale.year == calendar.year && sale.category == transfer.category) {
            Some(sale) => {
                sale.quantity += transfer.amount;
                sale.count += 1;
            }
            None => sales.push(SaleToHub {
                year: calendar.year,
                category: transfer.category.clone(),
                quantity: transfer.amount,
                count: 1,
                hub_id: hub_id.to_owned(),
            }),
        }
        sales.retain(|sale| sale.year == calendar.year);
    }

    // The hub's old goods are told from this year's harvest: what it held is kept once a year, what comes in is added up.
    let previous = hub.marks.carry_over.as_ref().filter(|kept| kept.year == calendar.year);
    let stocks = previous.map_or_else(
        || categories.iter().map(|good| ((*good).to_owned(), amount_of(&hub.stocks, good).max(0))).collect(),
        |kept| kept.stocks.clone(),
    );
    let harvested = categories
        .iter()
        .map(|good| {
            let before = previous.map_or(0, |kept| amount_of(&kept.harvested, good));
            ((*good).to_owned(), before + amount_of(&last, good))
        })
        .collect();
    let marks = &mut world.buildings.get_mut(hub_id).expect("the hub").marks;
    marks.last_collection = Some(last);
    marks.carry_over = Some(CarryOver { year: calendar.year, stocks, harvested });
    Ok(outcome.transfers)
}

/// The first good a producer has in stock that one of these hubs collects.
fn collected_category<'c>(
    catalog: &'c PriceCatalog,
    world: &World,
    source: &Building,
    hubs: &[String],
) -> Result<Option<&'c str>, PriceError> {
    for good in entries(catalog, &source.kind, "producer")?.into_iter().flat_map(goods) {
        if amount_of(&source.stocks, good) <= 0 {
            continue;
        }
        for hub in hubs {
            if let Some(role) = collector_role(catalog, &world.buildings[hub].kind)?
                && goods(role).contains(&good)
            {
                return Ok(Some(good));
            }
        }
    }
    Ok(None)
}

fn best_hub(
    catalog: &PriceCatalog,
    world: &World,
    calendar: &Calendar,
    source_id: &str,
    hubs: &[String],
    tried: Option<&BTreeSet<String>>,
) -> Result<Option<String>, PriceError> {
    let Some(source) = world.buildings.get(source_id) else { return Ok(None) };
    let Some(category) = collected_category(catalog, world, source, hubs)? else { return Ok(None) };
    let window = entries(catalog, &source.kind, "producer")?
        .into_iter()
        .find(|entry| !entry["sale"].is_null() && goods(entry).contains(&category));
    if let Some(entry) = window
        && !matches(&entry["sale"]["schedule"], calendar)?
    {
        return Ok(None);
    }
    let untried: Vec<String> = hubs.iter().filter(|hub| tried.is_none_or(|tried| !tried.contains(*hub))).cloned().collect();
    let in_reach = |hub: &Building| Ok(distance(hub, source) <= collector_range(catalog, &hub.kind)?);
    Ok(destinations(catalog, world, &untried, category, source, in_reach)?.into_iter().next().map(|(hub, _)| hub))
}

/// One turn of the hubs: failed sales, emptying, flags, and in a collection period each producer sells to the best hub, what it could not
/// take going on to the next. Tells the sales between hubs as they are made, and returns what each hub that collected bought.
pub fn run_surplus(
    catalog: &PriceCatalog,
    world: &mut World,
    economy: &impl Economy,
    turn: &Turn,
    events: &mut Vec<Event>,
) -> Result<Vec<(String, Vec<Transfer>)>, PriceError> {
    let calendar = turn.calendar;
    mark_failed_sales(catalog, world, calendar)?;
    let hubs = with_role(catalog, world, "hub", None)?;
    give_up_deals(catalog, world, &hubs)?;
    empty_goods(catalog, world, economy, turn, events)?;
    let mut collecting = Vec::new();
    for id in with_role(catalog, world, "hub", None)? {
        if collects(catalog, &world.buildings[&id], calendar)? {
            collecting.push(id);
        }
    }
    if collecting.is_empty() {
        mark_collecting_schedule(catalog, world, calendar)?;
        reset_collected(catalog, world, calendar, true, false)?;
        return Ok(Vec::new());
    }
    reset_collected(catalog, world, calendar, true, true)?;
    if turn.day_in_month == 1 {
        for id in with_role(catalog, world, "producer", None)? {
            let marks = &mut world.buildings.get_mut(&id).expect("a producer").marks;
            marks.sales_to_hub.retain(|sale| sale.year == calendar.year);
        }
        reset_collected(catalog, world, calendar, false, false)?;
    }
    mark_collecting_schedule(catalog, world, calendar)?;

    let mut pending = sources(catalog, world)?;
    let mut tried: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    let mut bought = Vec::new();
    for round in 0..collecting.len() {
        let mut assigned: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
        let mut taken: Vec<(String, String)> = Vec::new();
        for source in &pending {
            if let Some(hub) = best_hub(catalog, world, calendar, source, &collecting, tried.get(source))? {
                taken.push((source.clone(), hub));
            }
        }
        for (source, hub) in &taken {
            let hub_id = collecting.iter().find(|id| *id == hub).expect("a collecting hub");
            assigned.entry(hub_id).or_default().push(source);
            tried.entry(source.clone()).or_default().insert(hub.clone());
        }
        for hub in &collecting {
            let group = assigned.get(hub.as_str()).map_or(&[][..], Vec::as_slice);
            if round > 0 && group.is_empty() {
                continue;
            }
            let transfers = process_collection(catalog, world, economy, calendar, hub, group)?;
            if !transfers.is_empty() {
                rebalance(catalog, world, hub)?;
                bought.push((hub.clone(), transfers));
            }
        }
        // Those that still hold goods to place after this round try the next hub.
        let mut next = Vec::new();
        for source_id in pending.iter().filter(|source| tried.contains_key(*source)) {
            let Some(source) = world.buildings.get(source_id) else { continue };
            if collected_category(catalog, world, source, &collecting)?.is_some() {
                next.push(source_id.clone());
            }
        }
        pending = next;
        if pending.is_empty() {
            break;
        }
    }
    Ok(bought)
}

/// The units of deals a merchant house has waiting in the warehouses, hub by hub and good by good.
fn deals_of(
    catalog: &PriceCatalog,
    world: &World,
    house_id: &str,
    deal_goods: &BTreeSet<String>,
) -> Result<Vec<(String, String, Vec<(String, i64)>)>, PriceError> {
    if house_id.is_empty() {
        return Err(error("the deals of a merchant house need its id".to_owned()));
    }
    let mut found = Vec::new();
    for hub_id in with_role(catalog, world, "hub", None)? {
        let hub = &world.buildings[&hub_id];
        for category in hub_goods(catalog, &hub.kind)? {
            if !deal_goods.contains(category) {
                continue;
            }
            let mine: Vec<(String, i64)> = serving::lots_of(hub, category)
                .into_iter()
                .filter(|(key, _)| key.split('|').next() == Some(house_id))
                .collect();
            if !mine.is_empty() {
                found.push((hub_id.clone(), category.to_owned(), mine));
            }
        }
    }
    Ok(found)
}

pub fn count_deals(catalog: &PriceCatalog, world: &World, house_id: &str, deal_goods: &BTreeSet<String>) -> Result<i64, PriceError> {
    Ok(deals_of(catalog, world, house_id, deal_goods)?.iter().flat_map(|(.., mine)| mine).map(|(_, amount)| amount).sum())
}

/// The deals of a demolished merchant house leave the warehouses with it.
pub fn discard_deals(catalog: &PriceCatalog, world: &mut World, house_id: &str, deal_goods: &BTreeSet<String>) -> Result<(), PriceError> {
    for (hub_id, category, mine) in deals_of(catalog, world, house_id, deal_goods)? {
        let hub = world.buildings.get_mut(&hub_id).expect("a hub just read");
        let mut lots = serving::lots_of(hub, &category);
        serving::take_from(&mut lots, &mine);
        let (categories, total_key) = catalog.role_shape(&hub.kind, "hub", &category)?;
        take(&mut hub.stocks, &category, mine.iter().map(|(_, amount)| amount).sum(), &categories, total_key);
        hub.lots.insert(category, lots);
    }
    Ok(())
}
