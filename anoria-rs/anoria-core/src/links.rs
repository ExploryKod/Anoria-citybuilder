//! Which hubs a distributor draws on (`AssignDistributorToHub.js`, `DetachDistributorFromHub.js`, `RebalanceHubAllocations.js`,
//! `CascadeDestroyHubDistributors.js`), the order they are drawn in (`HubPriorityPolicy.js`) and who is in reach of whom.

use std::collections::BTreeSet;

use serde_json::Value;

use crate::price::{PriceCatalog, PriceError};
use crate::world::{Building, HubLink, Stock, World, amount_of, distance};

const DIRECTIONS: [&str; 8] = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

pub(crate) fn goods(entry: &Value) -> Vec<&str> {
    entry["categories"].as_array().into_iter().flatten().filter_map(Value::as_str).collect()
}

pub(crate) fn entries<'c>(catalog: &'c PriceCatalog, kind: &str, role: &str) ->Result<Vec<&'c Value>, PriceError> {
    Ok(catalog.roles(kind)?.iter().filter(|entry| entry["role"] == role).collect())
}

/// Every good of a role over the whole catalog.
pub(crate) fn all_goods<'c>(catalog: &'c PriceCatalog, role: &'static str) -> Result<BTreeSet<&'c str>, PriceError> {
    let mut all = BTreeSet::new();
    for kind in catalog.building_types() {
        for entry in entries(catalog, kind, role)? {
            all.extend(goods(entry));
        }
    }
    Ok(all)
}

/// Whether a building holds a role, for one of the goods when some are named.
pub(crate) fn holds(catalog: &PriceCatalog, building: &Building, role: &str,wanted: Option<&[&str]>) -> Result<bool, PriceError> {
    Ok(entries(catalog, &building.kind, role)?
        .iter()
        .any(|entry| wanted.is_none_or(|wanted| goods(entry).iter().any(|good| wanted.contains(good)))))
}

pub(crate) fn road_met(catalog: &PriceCatalog, building: &Building) -> Result<bool, PriceError> {
    Ok(catalog.definition(&building.kind)?["requiresRoad"] == false || building.road_count > 0)
}

/// A catalog range: "Infinity" for everywhere.
pub(crate) fn range_of(value: &Value) -> Result<i64, PriceError> {
    if value == "Infinity" {
        return Ok(i64::MAX);
    }
    value.as_i64().ok_or_else(|| error(format!("a range must be a whole number, got {value}")))
}

fn direction(from: &Building, to: &Building) -> Result<String, PriceError> {
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    if dx == 0 && dy == 0 {
        return Err(error(format!("a hub on the very tile of the distributor ({}, {}) has no orientation", from.x, from.y)));
    }
    let horizontal = if dx > 0 { "east" } else { "west" };
    let vertical = if dy > 0 { "south" } else { "north" };
    Ok(if dx.abs() >= 2 * dy.abs() {
        horizontal.to_owned()
    } else if dy.abs() >= 2 * dx.abs() {
        vertical.to_owned()
    } else {
        format!("{vertical}-{horizontal}")
    })
}

/// What a hub must be to serve a distributor.
pub(crate) struct Requirement<'e> {
    pub categories: Vec<&'e str>,
    pub range: Option<i64>,
    pub requires_capacity: bool,
    pub direction_order: &'e Value,
}

/// The hubs that fit, the nearest first, then by the catalog's order of orientations, then by `y`, `x` and id.
pub(crate) fn rank_hubs(
    catalog: &PriceCatalog,
    world: &World,
    at: &Building,
    hubs: &[String],
    requirement: &Requirement,
) -> Result<Vec<String>, PriceError> {
    let order: Option<Vec<&str>> = requirement.direction_order.as_array().map(|list| list.iter().filter_map(Value::as_str).collect());
    if let Some(order) = &order
        && (order.len() != DIRECTIONS.len() || !DIRECTIONS.iter().all(|way| order.contains(way)))
    {
        return Err(error(format!("a directionOrder lists each orientation exactly once, got {order:?}")));
    }
    let mut ranked = Vec::new();
    for id in hubs {
        let Some(hub) = world.buildings.get(id) else { continue };
        if !road_met(catalog, hub)? || !holds(catalog, hub, "hub", Some(&requirement.categories))? {
            continue;
        }
        if requirement.range.is_some_and(|range| distance(at, hub) > range) {
            continue;
        }
        if requirement.requires_capacity
            && let Some(capacity) = catalog.role_entry(&hub.kind, "hub", None, None)?.and_then(|entry| entry["linkCapacity"].as_u64())
            && hub.linked.len() as u64 >= capacity
        {
            continue;
        }
        let rank = match &order {
            Some(order) => {
                let way = direction(at, hub)?;
                order.iter().position(|kept| *kept == way).expect("every orientation is listed")
            }
            None => 0,
        };
        ranked.push((distance(at, hub), rank, hub.y, hub.x, id.clone()));
    }
    ranked.sort();
    Ok(ranked.into_iter().map(|(.., id)| id).collect())
}

/// The buildings that hold a role, by id.
pub(crate) fn with_role(
    catalog: &PriceCatalog,
    world: &World,
    role: &str,
    wanted: Option<&[&str]>,
) -> Result<Vec<String>, PriceError> {
    let mut found = Vec::new();
    for (id, building) in &world.buildings {
        if holds(catalog, building, role, wanted)? {
            found.push(id.clone());
        }
    }
    Ok(found)
}

fn building<'w>(world: &'w World, id: &str) -> Result<&'w Building, PriceError> {
    world.buildings.get(id).ok_or_else(|| error(format!("no building {id}")))
}

fn building_mut<'w>(world: &'w mut World, id: &str) -> Result<&'w mut Building, PriceError> {
    world.buildings.get_mut(id).ok_or_else(|| error(format!("no building {id}")))
}

/// The goods of a building's one 'hub' role.
pub(crate) fn hub_goods<'c>(catalog: &'c PriceCatalog, kind: &str) -> Result<Vec<&'c str>, PriceError> {
    Ok(catalog.role_entry(kind, "hub", None, None)?.map(goods).unwrap_or_default())
}

/// What is kept of an allocation when the links are written: every good a producer makes, at least none.
fn written(catalog: &PriceCatalog, mut links: Vec<HubLink>) -> Result<Vec<HubLink>, PriceError> {
    let made = all_goods(catalog, "producer")?;
    for link in &mut links {
        link.allocated = made.iter().map(|good| ((*good).to_owned(), amount_of(&link.allocated, good).max(0))).collect();
    }
    Ok(links)
}

/// Splits a hub's stock evenly across its linked distributors, the leftover units to the first.
pub fn rebalance(catalog: &PriceCatalog, world: &mut World, hub_id: &str) -> Result<(), PriceError> {
    let Some(hub) = world.buildings.get(hub_id) else { return Ok(()) };
    if hub.linked.is_empty() {
        return Ok(());
    }
    let categories = hub_goods(catalog, &hub.kind)?;
    let count = hub.linked.len() as i64;
    let links: Vec<HubLink> = hub
        .linked
        .iter()
        .enumerate()
        .map(|(index, link)| {
            let allocated: Stock = categories
                .iter()
                .map(|category| {
                    let total = amount_of(&hub.stocks, category).max(0);
                    ((*category).to_owned(), total / count + i64::from((index as i64) < total % count))
                })
                .collect();
            HubLink { allocated, ..link.clone() }
        })
        .collect();
    let links = written(catalog, links)?;
    building_mut(world, hub_id)?.linked = links;
    Ok(())
}

fn add_link(catalog: &PriceCatalog, world: &mut World, hub_id: &str, distributor_id: &str, x: i64, y: i64) -> Result<(), PriceError> {
    let hub = building(world, hub_id)?;
    let mut links: Vec<HubLink> = hub.linked.iter().filter(|link| link.distributor_id != distributor_id).cloned().collect();
    links.push(HubLink { distributor_id: distributor_id.to_owned(), x, y, allocated: Stock::new() });
    let links = written(catalog, links)?;
    building_mut(world, hub_id)?.linked = links;
    Ok(())
}

fn link_field(entry: &Value) -> Option<&str> {
    entry["hubLink"]["sourceLinkField"].as_str()
}

/// Links one distributor entry to the best of the hubs given. Returns the hub.
fn link_entry(
    catalog: &PriceCatalog,
    world: &mut World,
    distributor_id: &str,
    entry: &Value,
    hubs: &[String],
) -> Result<Option<String>, PriceError> {
    let link = &entry["hubLink"];
    let field = link_field(entry).ok_or_else(|| error("a hubLink names no field".to_owned()))?;
    if link["range"].is_null() {
        return Err(error(format!("the hubLink of \"{}\" declares no range", goods(entry).join(", "))));
    }
    // A link that selects the nearest hub has no capacity: the field only keeps the first of them.
    let capacity_free = link["selection"] == "nearest";
    let mut allowed = Vec::new();
    for id in hubs {
        let kind = &building(world, id)?.kind;
        if link["hubTypes"].as_array().is_none_or(|kinds| kinds.iter().any(|allowed| allowed == kind.as_str())) {
            allowed.push(id.clone());
        }
    }
    let requirement = Requirement {
        categories: goods(entry),
        range: Some(range_of(&link["range"])?),
        requires_capacity: !capacity_free,
        direction_order: &link["directionOrder"],
    };
    let distributor = building(world, distributor_id)?.clone();
    let Some(owner) = rank_hubs(catalog, world, &distributor, &allowed, &requirement)?.into_iter().next() else {
        return Ok(None);
    };
    let hub = building(world, &owner)?;
    let already = hub.linked.iter().any(|link| link.distributor_id == distributor_id);
    let capacity = catalog.role_entry(&hub.kind, "hub", None, None)?.and_then(|entry| entry["linkCapacity"].as_u64());
    if !capacity_free && !already && capacity.is_some_and(|capacity| hub.linked.len() as u64 >= capacity) {
        return Ok(None);
    }
    add_link(catalog, world, &owner, distributor_id, distributor.x, distributor.y)?;
    building_mut(world, distributor_id)?.links.insert(field.to_owned(), owner.clone());
    rebalance(catalog, world, &owner)?;
    Ok(Some(owner))
}

/// Links one entry that has no hub yet to any hub that may serve it.
pub fn link_entry_to_any_hub(
    catalog: &PriceCatalog,
    world: &mut World,
    distributor_id: &str,
    entry: &Value,
) -> Result<Option<String>, PriceError> {
    let hubs = with_role(catalog, world, "hub", None)?;
    link_entry(catalog, world, distributor_id, entry, &hubs)
}

/// A distributor just placed: one link per entry that declares one. Returns the hubs taken.
pub fn assign(catalog: &PriceCatalog, world: &mut World, distributor_id: &str) -> Result<Vec<String>, PriceError> {
    let kind = building(world, distributor_id)?.kind.clone();
    let hubs = with_role(catalog, world, "hub", None)?;
    let mut taken = Vec::new();
    for entry in entries(catalog, &kind, "distributor")?.into_iter().filter(|entry| link_field(entry).is_some()) {
        taken.extend(link_entry(catalog, world, distributor_id, entry, &hubs)?);
    }
    Ok(taken)
}

/// A hub just placed: the distributors still lacking a hub it may serve are linked to it. Returns how many links were made.
pub fn link_waiting(catalog: &PriceCatalog, world: &mut World, hub_id: &str) -> Result<usize, PriceError> {
    if !world.buildings.contains_key(hub_id) {
        return Ok(0);
    }
    let hubs = [hub_id.to_owned()];
    let mut linked = 0;
    for distributor_id in with_role(catalog, world, "distributor", None)? {
        let distributor = building(world, &distributor_id)?.clone();
        for entry in entries(catalog, &distributor.kind, "distributor")? {
            let Some(field) = link_field(entry) else { continue };
            if !distributor.links.contains_key(field) && link_entry(catalog, world, &distributor_id, entry, &hubs)?.is_some() {
                linked += 1;
            }
        }
    }
    Ok(linked)
}

/// Unlinks a demolished distributor from every hub it is linked to.
pub fn detach(catalog: &PriceCatalog, world: &mut World, distributor_id: &str) -> Result<(), PriceError> {
    let Some(distributor) = world.buildings.get(distributor_id).cloned() else { return Ok(()) };
    for entry in entries(catalog, &distributor.kind, "distributor")? {
        let Some(hub_id) = link_field(entry).and_then(|field| distributor.links.get(field)) else { continue };
        let Some(hub) = world.buildings.get_mut(hub_id) else { continue };
        hub.linked.retain(|link| link.distributor_id != distributor_id);
        let links = written(catalog, hub.linked.clone())?;
        hub.linked = links;
        rebalance(catalog, world, hub_id)?;
    }
    Ok(())
}

/// The distributors linked to a hub that could not have been placed without it.
pub fn dependents(catalog: &PriceCatalog, world: &World, hub_id: &str) -> Result<Vec<String>, PriceError> {
    let Some(hub) = world.buildings.get(hub_id) else { return Ok(Vec::new()) };
    let hub_categories = hub_goods(catalog, &hub.kind)?;
    let mut found = Vec::new();
    for link in &hub.linked {
        let Some(distributor) = world.buildings.get(&link.distributor_id) else { continue };
        let requirement = catalog.definition(&distributor.kind)?["placementRequires"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|needed| needed["role"] == "hub" && goods(needed).iter().any(|good| hub_categories.contains(good)));
        let Some(needed) = requirement else { continue };
        // Only a requirement with no capacity of its own can be served by another hub.
        let served = if needed["maxPerHub"].is_null() {
            false
        } else {
            let others: Vec<String> = with_role(catalog, world, "hub", None)?.into_iter().filter(|id| id != hub_id).collect();
            let requirement = Requirement {
                categories: goods(needed),
                range: if needed["range"].is_null() { None } else { Some(range_of(&needed["range"])?) },
                requires_capacity: needed["requiresCapacity"] == true,
                direction_order: &needed["directionOrder"],
            };
            !rank_hubs(catalog, world, distributor, &others, &requirement)?.is_empty()
        };
        if !served {
            found.push(link.distributor_id.clone());
        }
    }
    Ok(found)
}

/// Before a hub is removed. Returns the distributors to demolish with it; the others forget it.
pub fn cascade(catalog: &PriceCatalog, world: &mut World, hub_id: &str) -> Result<Vec<String>, PriceError> {
    let doomed = dependents(catalog, world, hub_id)?;
    let links = world.buildings.get(hub_id).map(|hub| hub.linked.clone()).unwrap_or_default();
    for link in links {
        if doomed.contains(&link.distributor_id) {
            continue;
        }
        let Some(distributor) = world.buildings.get(&link.distributor_id).cloned() else { continue };
        for entry in entries(catalog, &distributor.kind, "distributor")? {
            let Some(field) = link_field(entry).filter(|field| distributor.links.get(*field).is_some_and(|kept| kept == hub_id)) else {
                continue;
            };
            let mut next = None;
            if entry["hubLink"]["selection"] == "nearest" {
                let mut others = Vec::new();
                for id in with_role(catalog, world, "hub", None)? {
                    let kind = &building(world, &id)?.kind;
                    let allowed = entry["hubLink"]["hubTypes"].as_array();
                    if id != hub_id && allowed.is_none_or(|kinds| kinds.iter().any(|allowed| allowed == kind.as_str())) {
                        others.push(id);
                    }
                }
                let requirement = Requirement {
                    categories: goods(entry),
                    range: Some(range_of(&entry["hubLink"]["range"])?),
                    requires_capacity: false,
                    direction_order: &entry["hubLink"]["directionOrder"],
                };
                next = rank_hubs(catalog, world, &distributor, &others, &requirement)?.into_iter().next();
            }
            let kept = building_mut(world, &link.distributor_id)?;
            match &next {
                Some(next) => kept.links.insert(field.to_owned(), next.clone()),
                None => kept.links.remove(field),
            };
            if let Some(next) = next {
                add_link(catalog, world, &next, &link.distributor_id, distributor.x, distributor.y)?;
            }
        }
    }
    if let Some(hub) = world.buildings.get_mut(hub_id) {
        hub.linked.clear();
    }
    Ok(doomed)
}
