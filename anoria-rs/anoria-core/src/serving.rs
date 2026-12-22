//! How a hub serves its clients (`HubServing.js` and its policies): lots told by where they came from, the priorities each producer
//! gives its clients, and what every client wanted, so one served early does not starve one that ranks above it.
//! The hub's stock is written by whoever moves it; this only says how much and from which lots.

use std::collections::{BTreeMap, BTreeSet};

use crate::price::{PriceCatalog, PriceError};
use crate::world::{Building, World, amount_of};

/// Units by lot key: `<producer id>`, or `<producer id>|<hub type>` once moved. The empty key belongs to nobody.
pub type Lots = BTreeMap<String, i64>;

/// What a client wanted of a good and got at its latest turn, and for how many turns in a row it has asked.
#[derive(Debug, Clone, PartialEq)]
pub struct Demand {
    pub turn: i64,
    pub wanted: i64,
    pub served: i64,
    pub streak: i64,
}

/// What the player saved on a producer for one good.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ClientSetting {
    pub order: Vec<String>,
    pub disabled: Vec<String>,
    pub clients_only: Option<bool>,
    pub only_client_type: Option<String>,
}

/// What the rest of the game tells about a hub's lots.
pub trait Market {
    /// What a unit of a lot costs at the hub; `None` when it cannot be told.
    fn lot_price(&self, world: &World, lot_key: &str, category: &str, turn: i64) -> Result<Option<f64>, PriceError>;
    /// The buyers of a good that are no building (trade cities).
    fn external_clients(&self, category: &str) -> Vec<String>;
}

const UNATTRIBUTED: &str = "";
const VIA: char = '|';

fn origin(key: &str) -> (&str, &str) {
    let mut parts = key.split(VIA);
    (parts.next().unwrap_or(""), parts.next().unwrap_or(""))
}

/// Make lots agree with the stock they break down: what they miss is nobody's, what they overshoot is trimmed, nobody's first.
fn reconcile(lots: Option<&Lots>, stock: i64) -> Lots {
    let stock = stock.max(0);
    let mut next: Lots = lots.into_iter().flatten().filter(|(_, amount)| **amount > 0).map(|(k, v)| (k.clone(), *v)).collect();
    let mut sum: i64 = next.values().sum();
    if sum < stock {
        *next.entry(UNATTRIBUTED.to_owned()).or_default() += stock - sum;
        return next;
    }
    // The unattributed key is the empty one: it already comes first in key order.
    let keys: Vec<String> = next.keys().cloned().collect();
    for key in keys {
        if sum <= stock {
            break;
        }
        let trim = next[&key].min(sum - stock);
        sum -= trim;
        if next[&key] == trim {
            next.remove(&key);
        } else if let Some(amount) = next.get_mut(&key) {
            *amount -= trim;
        }
    }
    next
}

pub(crate) fn take_from(lots: &mut Lots, takes: &[(String, i64)]) {
    for (key, amount) in takes {
        let left = (amount_of(lots, key) - amount).max(0);
        if left == 0 {
            lots.remove(key);
        } else {
            lots.insert(key.clone(), left);
        }
    }
}

/// A hub's lots of one good, in step with its stock.
pub fn lots_of(hub: &Building, category: &str) -> Lots {
    reconcile(hub.lots.get(category), amount_of(&hub.stocks, category))
}

/// The building types that draw a good from a hub: a distributor with a hub link for it, a producer whose recipe takes it from a hub.
fn client_types<'c>(catalog: &'c PriceCatalog, category: &str) -> Result<BTreeSet<&'c str>, PriceError> {
    let mut types = BTreeSet::new();
    for kind in catalog.building_types() {
        let buys = catalog.roles(kind)?.iter().any(|role| {
            if role["role"] == "distributor" && role["hubLink"]["sourceLinkField"].is_string() {
                return role["categories"].as_array().is_some_and(|list| list.iter().any(|good| good == category));
            }
            let recipe = role["cycle"].as_array().into_iter().flatten().flat_map(|step| step["inputs"].as_array()).flatten();
            role["role"] == "producer"
                && role["inputs"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .chain(recipe)
                    .any(|input| input["from"]["role"] == "hub" && input["category"] == category)
        });
        if buys {
            types.insert(kind);
        }
    }
    Ok(types)
}

/// The order a producer serves its client instances in, and those it does not serve.
#[derive(Debug, Default)]
struct Priority {
    order: Vec<String>,
    disabled: BTreeSet<String>,
}

fn priority_of(
    catalog: &PriceCatalog,
    world: &World,
    market: &impl Market,
    producer_id: &str,
    producer: &Building,
    category: &str,
) -> Result<Priority, PriceError> {
    let saved = producer.client_priorities.get(category);
    let entry = catalog.roles(&producer.kind)?.iter().find(|role| {
        role["role"] == "producer" && role["categories"].as_array().is_some_and(|list| list.iter().any(|good| good == category))
    });
    let listed: Vec<&str> = entry
        .and_then(|entry| entry["clients"].as_array())
        .into_iter()
        .flatten()
        .filter_map(|client| client.as_str())
        .collect();

    let mut types = client_types(catalog, category)?;
    let clients_only = saved
        .and_then(|setting| setting.clients_only)
        .unwrap_or_else(|| entry.is_some_and(|entry| entry["clientsOnly"] == true));
    if clients_only {
        let only: Vec<&str> = match saved.and_then(|setting| setting.only_client_type.as_deref()) {
            Some(kind) => vec![kind],
            None => listed.clone(),
        };
        if only.is_empty() {
            return Err(PriceError::new(format!(
                "\"{}\" sells \"{category}\" to one client only, but none is chosen and the catalog lists none",
                producer.kind
            )));
        }
        let mut restricted = BTreeSet::new();
        for kind in only {
            let buyer = types.get(kind).ok_or_else(|| {
                PriceError::new(format!("\"{}\" sells \"{category}\" to \"{kind}\" only, but it does not buy it", producer.kind))
            })?;
            restricted.insert(*buyer);
        }
        types = restricted;
    }

    // The catalog's declared order of client types first (over every good the producer makes), then type, then id.
    let mut declared: BTreeMap<&str, usize> = BTreeMap::new();
    let mut declared_count = 0;
    let producer_entries = catalog.roles(&producer.kind)?.iter().filter(|role| role["role"] == "producer");
    for (index, kind) in producer_entries.flat_map(|role| role["clients"].as_array().into_iter().flatten()).enumerate() {
        if let Some(kind) = kind.as_str() {
            declared.insert(kind, index);
        }
        declared_count = declared.len();
    }
    let rank = |kind: &str| declared.get(kind).copied().unwrap_or(declared_count);

    let mut candidates: Vec<(usize, String, String)> = world
        .buildings
        .iter()
        .filter(|(id, building)| id.as_str() != producer_id && types.contains(building.kind.as_str()))
        .map(|(id, building)| (rank(&building.kind), building.kind.clone(), id.clone()))
        .collect();
    if !clients_only {
        let outside = market.external_clients(category);
        candidates.extend(outside.into_iter().map(|id| (rank("TradeCity"), "TradeCity".to_owned(), id)));
    }
    candidates.sort();
    let derived: Vec<String> = candidates.into_iter().map(|(_, _, id)| id).collect();
    let known: BTreeSet<&str> = derived.iter().map(String::as_str).collect();

    let mut order = Vec::new();
    let mut placed = BTreeSet::new();
    let chosen = saved.into_iter().flat_map(|setting| &setting.order).filter(|id| known.contains(id.as_str()));
    for id in chosen.chain(&derived) {
        if placed.insert(id.as_str()) {
            order.push(id.clone());
        }
    }
    let disabled =
        saved.into_iter().flat_map(|setting| &setting.disabled).filter(|id| known.contains(id.as_str())).cloned().collect();
    Ok(Priority { order, disabled })
}

/// What every other client still wants of a good at this turn.
fn others_wanted(demand: Option<&BTreeMap<String, Demand>>, client: &str, turn: i64) -> BTreeMap<String, i64> {
    let mut wanted = BTreeMap::new();
    for (other, entry) in demand.into_iter().flatten().filter(|(other, _)| other.as_str() != client) {
        let left = (entry.wanted - entry.served).max(0);
        if entry.turn == turn {
            wanted.insert(other.clone(), left);
        } else if entry.turn == turn - 1 {
            // A client that asks every turn is expected again for all of it.
            wanted.insert(other.clone(), if entry.streak >= 2 { entry.wanted } else { left });
        }
    }
    wanted
}

/// What one client takes for `want` units, per lot: first what its rank entitles it to, then what nobody above it left.
/// The cheapest lot is served first.
fn allocate(
    catalog: &PriceCatalog,
    world: &World,
    market: &impl Market,
    hub_id: &str,
    category: &str,
    client: &str,
    want: Option<i64>,
    turn: i64,
) -> Result<(Lots, Vec<(String, i64)>), PriceError> {
    let hub = world.buildings.get(hub_id).ok_or_else(|| PriceError::new(format!("no building {hub_id}")))?;
    let lots = lots_of(hub, category);
    let want = want.unwrap_or_else(|| lots.values().sum()).max(0);

    let mut profiles: BTreeMap<&str, Priority> = BTreeMap::new();
    for key in lots.keys().filter(|key| !key.is_empty()) {
        let (producer_id, _) = origin(key);
        let profile = match world.buildings.get(producer_id) {
            Some(producer) if !producer_id.is_empty() => priority_of(catalog, world, market, producer_id, producer, category)?,
            _ => Priority::default(),
        };
        profiles.insert(key, profile);
    }

    let mut keys: Vec<(f64, &str)> = Vec::with_capacity(lots.len());
    for key in lots.keys() {
        let price = if key.is_empty() { None } else { market.lot_price(world, key, category, turn)? };
        keys.push((price.filter(|price| price.is_finite()).unwrap_or(f64::INFINITY), key));
    }
    keys.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.cmp(b.1)));

    let mut remaining = others_wanted(hub.client_demand.get(category), client, turn);
    remaining.insert(client.to_owned(), want);
    let mut free: BTreeMap<&str, i64> = lots.iter().map(|(key, amount)| (key.as_str(), *amount)).collect();
    let mut entitled: BTreeMap<&str, i64> = BTreeMap::new();
    let depth = profiles.values().map(|profile| profile.order.len()).max().unwrap_or(0);
    for rank in 0..depth {
        for (_, key) in &keys {
            let Some(profile) = profiles.get(key) else { continue };
            let Some(ranked) = profile.order.get(rank).filter(|ranked| !profile.disabled.contains(*ranked)) else { continue };
            let Some(wants) = remaining.get_mut(ranked) else { continue };
            let left = free.get_mut(key).expect("every key is a lot");
            let take = (*wants).min(*left);
            if take <= 0 {
                continue;
            }
            if ranked == client {
                *entitled.entry(key).or_default() += take;
            }
            *wants -= take;
            *left -= take;
        }
    }

    let mut takes = Vec::new();
    let mut left = want;
    for (_, key) in &keys {
        let amount = entitled.get(key).copied().unwrap_or(0).min(left);
        if amount > 0 {
            takes.push(((*key).to_owned(), amount));
            left -= amount;
        }
    }
    for (_, key) in &keys {
        if left <= 0 {
            break;
        }
        let closed = profiles.get(key).is_some_and(|profile| profile.disabled.contains(client));
        let amount = if closed { 0 } else { free[key].min(left) };
        if amount > 0 {
            takes.push(((*key).to_owned(), amount));
            left -= amount;
        }
    }
    Ok((lots, takes))
}

/// What a client can take of a good from a hub at most, right now.
pub fn available_to(
    catalog: &PriceCatalog,
    world: &World,
    market: &impl Market,
    hub_id: &str,
    category: &str,
    client: &str,
    turn: i64,
) -> Result<i64, PriceError> {
    let (_, takes) = allocate(catalog, world, market, hub_id, category, client, None, turn)?;
    Ok(takes.iter().map(|(_, amount)| amount).sum())
}

fn hub_mut<'w>(world: &'w mut World, hub_id: &str) -> Result<&'w mut Building, PriceError> {
    world.buildings.get_mut(hub_id).ok_or_else(|| PriceError::new(format!("no building {hub_id}")))
}

/// Takes `amount` of a good from a hub's lots for a client. Returns what was taken, per lot.
pub fn take(
    catalog: &PriceCatalog,
    world: &mut World,
    market: &impl Market,
    hub_id: &str,
    category: &str,
    client: &str,
    amount: i64,
    turn: i64,
) -> Result<Vec<(String, i64)>, PriceError> {
    if amount <= 0 {
        return Ok(Vec::new());
    }
    let (mut lots, takes) = allocate(catalog, world, market, hub_id, category, client, Some(amount), turn)?;
    take_from(&mut lots, &takes);
    hub_mut(world, hub_id)?.lots.insert(category.to_owned(), lots);
    Ok(takes)
}

/// A hub took goods in: the lot of the producer that delivered grows. `stock_after` is its stock once they are in.
pub fn deposit(
    world: &mut World,
    hub_id: &str,
    category: &str,
    producer_id: &str,
    amount: i64,
    stock_after: i64,
) -> Result<(), PriceError> {
    let hub = hub_mut(world, hub_id)?;
    let mut lots = reconcile(hub.lots.get(category), stock_after - amount);
    *lots.entry(producer_id.to_owned()).or_default() += amount.max(0);
    hub.lots.insert(category.to_owned(), lots);
    Ok(())
}

/// The lots of goods going from one hub to another, so where they came from is not lost. Call it before the stocks are written.
pub fn move_lots(
    world: &mut World,
    from_id: &str,
    to_id: &str,
    category: &str,
    amount: i64,
) -> Result<Vec<(String, i64)>, PriceError> {
    let (from, to) = (hub_mut(world, from_id)?.clone(), hub_mut(world, to_id)?.clone());
    if amount <= 0 {
        return Ok(Vec::new());
    }
    let mut from_lots = lots_of(&from, category);
    let mut moved = Vec::new();
    let mut left = amount;
    for (key, held) in &from_lots {
        let take = (*held).min(left);
        if take <= 0 {
            continue;
        }
        moved.push((key.clone(), take));
        left -= take;
        if left <= 0 {
            break;
        }
    }
    let mut to_lots = lots_of(&to, category);
    for (key, units) in &moved {
        // They arrive told to come through the hub they left, or the first one they went through.
        let (producer_id, via) = origin(key);
        let through = if via.is_empty() { from.kind.as_str() } else { via };
        *to_lots.entry(format!("{producer_id}{VIA}{through}")).or_default() += units;
    }
    take_from(&mut from_lots, &moved);
    hub_mut(world, from_id)?.lots.insert(category.to_owned(), from_lots);
    hub_mut(world, to_id)?.lots.insert(category.to_owned(), to_lots);
    Ok(moved)
}

/// Remembers what a client wanted of a good and how much it got, for the clients served after it.
pub fn record_demand(
    world: &mut World,
    hub_id: &str,
    category: &str,
    client: &str,
    turn: i64,
    wanted: i64,
    served: i64,
) -> Result<(), PriceError> {
    let demand = hub_mut(world, hub_id)?.client_demand.entry(category.to_owned()).or_default();
    let next = match demand.get(client) {
        Some(previous) if previous.turn == turn => {
            Demand { wanted: previous.wanted + wanted, served: previous.served + served, ..previous.clone() }
        }
        previous => {
            let streak = previous.filter(|previous| previous.turn == turn - 1).map_or(1, |previous| previous.streak + 1);
            Demand { turn, wanted, served, streak }
        }
    };
    demand.insert(client.to_owned(), next);
    Ok(())
}
