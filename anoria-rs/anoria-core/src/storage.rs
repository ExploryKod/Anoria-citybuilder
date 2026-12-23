//! How a hub's room is shared out under the player's storage orders (`HubStorageOrdersPolicy.js`): the lines he ranked have their place kept,
//! in their order; the others share the rest, whoever comes first.

use std::collections::BTreeMap;

use crate::links::hub_goods;
use crate::price::{PriceCatalog, PriceError};
use crate::serving;
use crate::world::{Building, Stock, World, amount_of, take};

/// The share of a hub a good may fill when the player gave no order, in percent.
const DEFAULT_PERCENT: i64 = 30;

/// A good, or an imported good with the deals that wait for it.
pub(crate) struct Line<'c> {
    id: &'c str,
    deal: Option<&'c str>,
    pub(crate) goods: Vec<&'c str>,
    pub(crate) mode: String,
    ranked: bool,
    /// The units it may hold: its kept share when ranked, its ceiling otherwise.
    share: i64,
    held: i64,
    room: i64,
}

fn takes_in(mode: &str) -> bool {
    mode == "accept" || mode == "fetch"
}

fn lines_of<'c>(catalog: &'c PriceCatalog, hub: &Building) -> Result<Vec<Line<'c>>, PriceError> {
    let stored = hub_goods(catalog, &hub.kind)?;
    let mut lines: Vec<Line<'c>> = Vec::new();
    for &good in &stored {
        let imported = catalog.import_good_of(good);
        let id = imported.filter(|one| stored.contains(one)).unwrap_or(good);
        let deal = imported.map(|_| good);
        match lines.iter_mut().find(|line| line.id == id) {
            Some(line) => {
                line.goods.push(good);
                line.deal = deal.or(line.deal);
            }
            None => lines.push(Line { id, deal, goods: vec![good], mode: String::new(), ranked: false, share: 0, held: 0, room: 0 }),
        }
    }
    Ok(lines)
}

/// The lines, the ranked ones first in their order, and the places the ranked ones wait for that others still take.
pub(crate) fn plan<'c>(catalog: &'c PriceCatalog, hub: &Building, stocks: &Stock) -> Result<(Vec<Line<'c>>, i64), PriceError> {
    let capacity = hub.max_stock.ok_or_else(|| PriceError::new(format!("a {} declares no maxStock", hub.kind)))?.max(0);
    let mut rest = lines_of(catalog, hub)?;
    let mut lines = Vec::new();
    for id in &hub.storage_priority {
        let at = rest
            .iter()
            .position(|line| line.id == id)
            .ok_or_else(|| PriceError::new(format!("the priority of a {} names \"{id}\", which is none of its lines", hub.kind)))?;
        lines.push(Line { ranked: true, ..rest.remove(at) });
    }
    lines.extend(rest);

    let mut unshared = capacity;
    let mut free = capacity;
    for line in &mut lines {
        let order = hub.storage_orders.get(line.id);
        line.mode = order.map_or("accept", |order| &order.mode).to_owned();
        let ceiling = capacity * order.map_or(DEFAULT_PERCENT, |order| order.max_percent) / 100;
        line.share = if takes_in(&line.mode) { ceiling } else { 0 };
        if line.ranked {
            line.share = line.share.min(unshared);
            unshared -= line.share;
        }
        line.held = line.goods.iter().map(|good| amount_of(stocks, good).max(0)).sum();
        free -= line.held;
    }

    let mut awaited = 0;
    for line in &mut lines {
        line.room = if takes_in(&line.mode) { (line.share - line.held).min(free - awaited).max(0) } else { 0 };
        if line.ranked {
            awaited += (line.share - line.held).max(0);
        }
    }
    Ok((lines, (awaited - free).max(0)))
}

/// How many units of a good a hub can take in now.
pub(crate) fn room_for(catalog: &PriceCatalog, hub: &Building, category: &str, stocks: &Stock) -> Result<i64, PriceError> {
    let (lines, _) = plan(catalog, hub, stocks)?;
    let line = lines.iter().find(|line| line.goods.contains(&category));
    Ok(line.ok_or_else(|| PriceError::new(format!("a {} does not store \"{category}\"", hub.kind)))?.room)
}

/// The mode the player gave the line of a good.
pub(crate) fn mode_of(catalog: &PriceCatalog, hub: &Building, category: &str) -> Result<String, PriceError> {
    let line = lines_of(catalog, hub)?.into_iter().find(|line| line.goods.contains(&category));
    let line = line.ok_or_else(|| PriceError::new(format!("a {} does not store \"{category}\"", hub.kind)))?;
    Ok(hub.storage_orders.get(line.id).map_or("accept", |order| &order.mode).to_owned())
}

/// The import deals whose place the player's orders give to something else: those over their line's share, then, while a ranked line still
/// waits for room, those of the lines that are not ranked, the last first.
fn deals_to_give_up<'c>(catalog: &'c PriceCatalog, hub: &Building) -> Result<Vec<(&'c str, i64)>, PriceError> {
    let (lines, mut left) = plan(catalog, hub, &hub.stocks)?;
    let mut given = Vec::new();
    for line in lines.iter().rev() {
        let Some(deal) = line.deal else { continue };
        let deals = amount_of(&hub.stocks, deal).max(0);
        let over = deals.min((line.held - line.share).max(0));
        given.push((deal, over, if line.ranked { 0 } else { deals - over }));
        left -= over;
    }
    let mut dropped = Vec::new();
    for (deal, over, more) in given {
        let extra = more.min(left.max(0));
        left -= extra;
        if over + extra > 0 {
            dropped.push((deal, over + extra));
        }
    }
    Ok(dropped)
}

/// Each hub drops the import deals that stand in the place of what the player asked for (`GiveUpDeals.js`): nothing is lost, a deal is no good.
pub(crate) fn give_up_deals(catalog: &PriceCatalog, world: &mut World, hubs: &[String]) -> Result<(), PriceError> {
    for id in hubs {
        let hub = &world.buildings[id];
        let mut changed: BTreeMap<&str, (serving::Lots, i64)> = BTreeMap::new();
        for (deal, amount) in deals_to_give_up(catalog, hub)? {
            let mut lots = serving::lots_of(hub, deal);
            let mut left = amount;
            let mut takes = Vec::new();
            for (key, held) in &lots {
                let taken = left.min(*held);
                left -= taken;
                takes.push((key.clone(), taken));
            }
            serving::take_from(&mut lots, &takes);
            changed.insert(deal, (lots, amount));
        }
        let kind = hub.kind.clone();
        let hub = world.buildings.get_mut(id).expect("a hub just read");
        for (deal, (lots, amount)) in changed {
            let (categories, total_key) = catalog.role_shape(&kind, "hub", deal)?;
            take(&mut hub.stocks, deal, amount, &categories, total_key);
            hub.lots.insert(deal.to_owned(), lots);
        }
    }
    Ok(())
}
