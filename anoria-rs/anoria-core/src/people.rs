//! The inhabitants (`Citizen.js`) and what their house makes of them: skills, invalidity, sickness. The rest of the game keeps their
//! identity (name, constitution draws) and gives the newcomers.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::price::{PriceCatalog, PriceError};
use crate::world::{Building, World};

#[derive(Debug, Clone, PartialEq)]
pub struct Citizen {
    pub id: String,
    pub arrival_turn: i64,
    /// The share of the gap to the environment's level a month closes, and how strongly its factors weigh.
    pub convergence: f64,
    pub sensitivity: f64,
    pub workplace_id: Option<String>,
    pub health: f64,
    pub mental_health: f64,
    pub severe_months: i64,
    pub invalid: bool,
}

/// The residents of each house, in the house's stable order (arrival, then id).
pub type Citizens = BTreeMap<String, Vec<Citizen>>;

/// Brings a house to a population: the latest arrivals leave first, newcomers are the rest of the game's to give.
pub fn set_population(
    building: &mut Building,
    citizens: &mut Citizens,
    house_id: &str,
    pop: i64,
    arrival: &mut impl FnMut(&str) -> Result<Citizen, PriceError>,
) -> Result<(), PriceError> {
    let residents = citizens.entry(house_id.to_owned()).or_default();
    let target = usize::try_from(pop).map_err(|_| PriceError::new(format!("a house's population must be a count, got {pop}")))?;
    residents.truncate(target);
    if residents.len() < target {
        while residents.len() < target {
            residents.push(arrival(house_id)?);
        }
        residents.sort_by(|a, b| a.arrival_turn.cmp(&b.arrival_turn).then_with(|| a.id.cmp(&b.id)));
    }
    building.inhabitants = pop;
    Ok(())
}

/// The houses of the world, in the order of their ids.
pub(crate) fn house_ids(catalog: &PriceCatalog, world: &World) -> Result<Vec<String>, PriceError> {
    let mut ids = Vec::new();
    for (id, building) in &world.buildings {
        if catalog.category_of(&building.kind)?.is_some() {
            ids.push(id.clone());
        }
    }
    Ok(ids)
}

/// The level at which the residents of a house hold a skill: the highest its category grants at any tier up to the house's own.
pub fn skill_level(catalog: &PriceCatalog, building: &Building, skill: &str) -> Result<i64, PriceError> {
    let Some(category) = catalog.category_of(&building.kind)? else { return Ok(0) };
    let tiers = category["tiers"].as_object().ok_or_else(|| PriceError::new(format!("the category of \"{}\" has no tiers", building.kind)))?;
    let mut best = 0;
    for (tier, facts) in tiers {
        let tier: i64 = tier.parse().map_err(|_| PriceError::new(format!("a tier named \"{tier}\" is no number")))?;
        if tier <= building.level {
            best = best.max(facts["skills"][skill].as_i64().unwrap_or(0));
        }
    }
    Ok(best)
}

/// A house's rental value, whole euros a year (`rentalValue.js`): what shares the rents and what the housing tax is levied on.
pub fn rental_value(catalog: &PriceCatalog, kind: &str, level: i64) -> Result<i64, PriceError> {
    let value = catalog.category_of(kind)?.and_then(|category| category["tiers"][level.to_string()]["rentalValue"].as_i64());
    value.filter(|value| *value > 0).ok_or_else(|| PriceError::new(format!("the catalog gives no rental value to a \"{kind}\" of level {level}")))
}

/// The residents of a house that look for a job.
pub(crate) fn seeking_work(category: &Value, pop: i64) -> i64 {
    if category["seeksWork"] == false { 0 } else { pop }
}

/// Whether a citizen of a category is invalid now; a category without an invalidity rule never is.
pub(crate) fn is_invalid(category: &Value, citizen: &Citizen, months: f64) -> bool {
    !category["invalidity"].is_null() && (citizen.invalid || citizen.severe_months as f64 >= months)
}
