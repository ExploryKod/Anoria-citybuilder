//! The month's land: the producers short of natural sources buy plots (`RunMonthlyLandPurchases.js`, `LandPurchasePolicy.js`), and what is
//! planted on the plots held grows tile by tile (`RunMonthlyForestGrowth.js`, `ForestGrowthPolicy.js`).

use std::collections::BTreeMap;

use serde_json::Value;

use crate::links::{entries, range_of, with_role};
use crate::price::{PriceCatalog, PriceError};
use crate::world::{Building, World, amount_of, distance};

const MONTHS_PER_YEAR: i64 = 12;

#[derive(Debug, Clone, PartialEq)]
pub struct Plot {
    pub x: i64,
    pub y: i64,
    pub use_id: String,
    /// The producer that bought it; `None` while it is for sale.
    pub owner: Option<String>,
    /// The stage of the tile and the month key it entered it.
    pub crop: Option<(String, i64)>,
    pub ground_y: f64,
}

/// What the rest of the game does for the land.
pub trait Landlord {
    /// Sells plots at the owner's price; `false` when the buyer cannot pay.
    fn sell(&mut self, buyer_id: &str, use_id: &str, tiles: usize) -> Result<bool, PriceError>;
    /// The building type a piece of the map is as a record.
    fn record_type(&self, prop: &str) -> Result<String, PriceError>;
    /// The id of a record about to be planted.
    fn new_record_id(&mut self, x: i64, y: i64) -> Result<String, PriceError>;
}

/// A piece the map has to draw: planted, or grown.
#[derive(Debug, Clone, PartialEq)]
pub struct Piece {
    pub record_id: String,
    pub prop: String,
    pub ground_y: f64,
}

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

/// Each producer short of sources buys the nearest plots for sale for its use. Returns the buyers that bought.
pub fn buy_land(
    catalog: &PriceCatalog,
    world: &World,
    landlord: &mut impl Landlord,
    plots: &mut [Plot],
) -> Result<Vec<String>, PriceError> {
    let mut bought = Vec::new();
    for id in with_role(catalog, world, "producer", None)? {
        let buyer = &world.buildings[&id];
        let purchase = &catalog.definition(&buyer.kind)?["landPurchase"];
        if purchase.is_null() {
            continue;
        }
        let text = |field: &str| purchase[field].as_str().ok_or_else(|| error(format!("the landPurchase of \"{}\" declares no {field}", buyer.kind)));
        let whole = |field: &str| purchase[field].as_u64().ok_or_else(|| error(format!("the landPurchase of \"{}\" declares no {field}", buyer.kind)));
        let (resource, use_id) = (text("resource")?, text("use")?);
        let source = entries(catalog, &buyer.kind, "producer")?.into_iter().find(|entry| entry["source"]["resource"] == resource);
        let source = source.ok_or_else(|| error(format!("\"{}\" buys land for \"{resource}\" but declares no source of it", buyer.kind)))?;
        let range = range_of(&source["source"]["range"])?;
        let mut sources = 0;
        for candidate in world.buildings.values() {
            if catalog.holds_deposit(&candidate.kind, resource)? && amount_of(&candidate.stocks, resource) > 0 && distance(buyer, candidate) <= range
            {
                sources += 1;
            }
        }
        if sources >= whole("buysBelowSources")? {
            continue;
        }
        let away = |plot: &Plot| (plot.x - buyer.x).abs() + (plot.y - buyer.y).abs();
        let mut wanted: Vec<(i64, i64, i64, usize)> = plots
            .iter()
            .enumerate()
            .filter(|(_, plot)| plot.owner.is_none() && plot.use_id == use_id && away(plot) <= range)
            .map(|(index, plot)| (away(plot), plot.y, plot.x, index))
            .collect();
        wanted.sort();
        wanted.truncate(whole("tilesPerPurchase")? as usize);
        if wanted.is_empty() || !landlord.sell(&id, use_id, wanted.len())? {
            continue;
        }
        for (.., index) in wanted {
            plots[index].owner = Some(id.clone());
        }
        bought.push(id);
    }
    Ok(bought)
}

/// The stage a tile moves to this month, if any.
fn next_stage(crop_rule: &Value, crop: Option<&(String, i64)>, has_record: bool, now: i64) -> Result<Option<&'static str>, PriceError> {
    let Some((stage, since)) = crop else { return Ok(Some("plant")) };
    let age = now - since;
    let months = |value: &Value| value.as_i64().ok_or_else(|| error(format!("a crop declares no months at \"{stage}\"")));
    Ok(match stage.as_str() {
        "plant" if !has_record => Some("plant"),
        "plant" => (age >= months(&crop_rule["stages"]["plant"]["months"])?).then_some("tree"),
        "tree" if !has_record => Some("fallow"),
        "tree" => (age >= months(&crop_rule["stages"]["tree"]["months"])?).then_some("treeHigh"),
        "treeHigh" => (!has_record).then_some("fallow"),
        "fallow" => (age >= months(&crop_rule["fallowMonths"])?).then_some("plant"),
        other => return Err(error(format!("a tile is at the unknown stage \"{other}\""))),
    })
}

/// One month of growth of every tile held by a producer that still stands. Returns the pieces the map has to draw again.
pub fn grow_forests(
    catalog: &PriceCatalog,
    world: &mut World,
    landlord: &mut impl Landlord,
    plots: &mut [Plot],
    year: i64,
    month_index: i64,
) -> Result<Vec<Piece>, PriceError> {
    let now = year * MONTHS_PER_YEAR + month_index;
    let mut pieces = Vec::new();
    for plot in plots {
        let Some(owner) = plot.owner.as_ref().and_then(|owner| world.buildings.get(owner)) else { continue };
        let Some(resource) = catalog.definition(&owner.kind)?["landPurchase"]["resource"].as_str() else { continue };
        let record = world
            .buildings
            .iter()
            .find(|(_, building)| building.planted && building.x == plot.x && building.y == plot.y)
            .map(|(id, _)| id.clone());
        let crop_rule = &catalog.land_use(&plot.use_id)?["crop"];
        let Some(stage) = next_stage(crop_rule, plot.crop.as_ref(), record.is_some(), now)? else { continue };
        plot.crop = Some((stage.to_owned(), now));
        // A fallow tile holds nothing, and a plant that already has its record is simply set again.
        if stage == "fallow" || (stage == "plant" && record.is_some()) {
            continue;
        }
        let rule = &crop_rule["stages"][stage];
        let prop = rule["prop"].as_str().ok_or_else(|| error(format!("the stage \"{stage}\" names no piece")))?;
        let yields = rule["yields"].as_i64();
        let record_id = match record {
            None => {
                let id = landlord.new_record_id(plot.x, plot.y)?;
                if world.buildings.contains_key(&id) || world.buildings.values().any(|other| other.x == plot.x && other.y == plot.y) {
                    return Err(error(format!("the tree planted at ({}, {}) could not be given its record", plot.x, plot.y)));
                }
                let planted = Building {
                    kind: landlord.record_type(prop)?,
                    x: plot.x,
                    y: plot.y,
                    stocks: yields.map(|units| (resource.to_owned(), units)).into_iter().collect::<BTreeMap<_, _>>(),
                    planted: true,
                    ..Building::default()
                };
                world.buildings.insert(id.clone(), planted);
                id
            }
            Some(id) => {
                let yields = yields.ok_or_else(|| error(format!("the stage \"{stage}\" gives no yield")))?;
                let full = crop_rule["stages"]["tree"]["yields"].as_i64().ok_or_else(|| error("a tree gives no yield".to_owned()))?;
                let kind = landlord.record_type(prop)?;
                let tree = world.buildings.get_mut(&id).expect("the record just found");
                // A tree that was gathered from keeps what it lost.
                let taken = if stage == "treeHigh" { (full - amount_of(&tree.stocks, resource)).max(0) } else { 0 };
                tree.kind = kind;
                tree.stocks = BTreeMap::from([(resource.to_owned(), (yields - taken).max(0))]);
                id
            }
        };
        pieces.push(Piece { record_id, prop: prop.to_owned(), ground_y: plot.ground_y });
    }
    Ok(pieces)
}
