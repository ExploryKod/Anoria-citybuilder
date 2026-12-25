//! The month of the houses: growth and famine (`GrowHousePopulation.js`), the ladder of tiers (`HouseLevelPolicy.js`,
//! `HouseTierRequirementPolicy.js`, `DescribeActivitySupplyAccess.js`) and the departures (`RunMonthlyDepartures.js`).

use std::collections::BTreeMap;

use serde_json::Value;

use crate::harvest::is_operational;
use crate::links::{entries, range_of, with_role};
use crate::people::{Citizen, Citizens, house_ids, set_population};
use crate::price::{PriceCatalog, PriceError};
use crate::world::{Ban, Building, Crisis, World, distance};

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

fn whole(value: &Value, what: &str) -> Result<i64, PriceError> {
    value.as_i64().ok_or_else(|| error(format!("the catalog does not give {what}")))
}

fn went_hungry(house: &Building) -> bool {
    house.outcomes.get("lastConsumption").is_some_and(|outcome| outcome.total_unfed > 0)
}

/// The ceiling of a house at its level (its category's first tier for a level it does not declare).
fn max_population(category: &Value, level: i64) -> Result<i64, PriceError> {
    let tiers = &category["tiers"];
    let ceiling = tiers[level.to_string()]["maxPopulation"].as_i64().or_else(|| tiers["1"]["maxPopulation"].as_i64());
    ceiling.ok_or_else(|| error("a category declares no population ceiling".to_owned()))
}

pub struct Growth {
    pub month_index: i64,
    /// Whether hunger stops growth and kills.
    pub famine_limits: bool,
    /// The inhabitants every house is held at (cheat).
    pub held_at: Option<i64>,
}

/// One pass of population growth. Returns the deaths of hunger.
pub fn grow_population(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    growth: &Growth,
    arrival: &mut impl FnMut(&str) -> Result<Citizen, PriceError>,
) -> Result<i64, PriceError> {
    let mut deaths = 0;
    for id in house_ids(catalog, world)? {
        let house = world.buildings.get_mut(&id).expect("a house");
        let category = catalog.category_of(&house.kind)?.expect("a house");
        if let Some(held) = growth.held_at {
            if house.inhabitants != held {
                set_population(house, citizens, &id, held, arrival)?;
            }
            continue;
        }
        if !house.departures.is_empty() || !house.repopulation_bans.is_empty() {
            continue;
        }
        let pop = house.inhabitants;
        // Hunger kills the founders by the days each went without a meal (`founders.rs`), never by their house's record.
        if growth.famine_limits && category["outsideHealth"] != true && went_hungry(house) {
            if house.locks.get("lastFamineDeathMonth") != Some(&growth.month_index) {
                let dead = pop.min(1);
                deaths += dead;
                set_population(house, citizens, &id, pop - dead, arrival)?;
                house.locks.insert("lastFamineDeathMonth".to_owned(), growth.month_index);
            }
            continue;
        }
        let ceiling = max_population(category, house.level)?;
        if pop > ceiling {
            set_population(house, citizens, &id, ceiling, arrival)?;
        } else if pop < ceiling && house.locks.get("lastPopulationGrowthMonth") != Some(&growth.month_index) {
            set_population(house, citizens, &id, pop + 1, arrival)?;
            house.locks.insert("lastPopulationGrowthMonth".to_owned(), growth.month_index);
        }
    }
    Ok(deaths)
}

/// Whether a requirement of a tier holds, with the count it reads and the count it asks.
pub(crate) fn requirement(
    rule: &Value,
    house: &Building,
    activity_access: bool,
    period: i64,
) -> Result<(bool, i64, i64), PriceError> {
    let kind = rule["kind"].as_str().ok_or_else(|| error("a requirement has no kind".to_owned()))?;
    let flag = |met: bool| (met, i64::from(met), 1);
    let outcome = |field: &str| house.outcomes.get(field).filter(|outcome| outcome.month == period);
    let field = || rule["outcomeField"].as_str().ok_or_else(|| error(format!("the requirement \"{kind}\" names no outcomeField")));
    Ok(match kind {
        "roadAccess" => (house.road_count > 0, house.road_count, 1),
        "population" => {
            let min = whole(&rule["min"], "a population's minimum")?;
            (house.inhabitants >= min, house.inhabitants, min)
        }
        "serviceCoverage" => {
            let category = rule["category"].as_str().ok_or_else(|| error("a coverage names no service".to_owned()))?;
            let lasts = whole(&rule["coveragePeriods"], "how long a coverage lasts")?;
            flag(house.served_flags.get(category).is_some_and(|served| period - served < lasts))
        }
        "serviceDemandMet" => flag(outcome(field()?).is_some_and(|outcome| outcome.total_unfed == 0)),
        "activityAccess" => flag(activity_access),
        "demandMet" => flag(outcome("lastConsumption").is_some_and(|outcome| outcome.total_unfed == 0)),
        "goodsVariety" => {
            let taken = outcome(field()?).map_or(0, |outcome| outcome.categories_taken.len() as i64);
            let min = whole(&rule["min"], "a variety's minimum")?;
            (taken >= min, taken, min)
        }
        other => return Err(error(format!("unknown requirement \"{other}\""))),
    })
}

/// Whether every input a house's business draws from a hub has one in reach: a structural gap, whatever the stocks.
fn activity_access(catalog: &PriceCatalog, world: &World, id: &str) -> Result<bool, PriceError> {
    let house = &world.buildings[id];
    for entry in entries(catalog, &house.kind, "producer")? {
        let Some(cycle) = entry["cycle"].as_array() else { continue };
        for input in cycle.iter().filter_map(|step| step["inputs"].as_array()).flatten() {
            let from = &input["from"];
            if from.is_null() {
                continue;
            }
            let role = from["role"].as_str().ok_or_else(|| error("an input names no source role".to_owned()))?;
            let category = input["category"].as_str().ok_or_else(|| error("an input names no good".to_owned()))?;
            let range = if from["range"].is_null() { i64::MAX } else { range_of(&from["range"])? };
            let mut reached = false;
            for holder_id in with_role(catalog, world, role, Some(&[category]))? {
                let holder = &world.buildings[&holder_id];
                if holder_id != id && distance(house, holder) <= range && is_operational(catalog, holder)? {
                    reached = true;
                    break;
                }
            }
            if !reached {
                return Ok(false);
            }
        }
    }
    Ok(true)
}

#[derive(Debug, Clone, PartialEq)]
pub struct Unmet {
    pub kind: String,
    pub category: Option<String>,
    pub current: i64,
    pub target: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct LevelChange {
    pub house_id: String,
    pub previous_level: i64,
    pub target_level: i64,
    pub previous_pop: i64,
    pub target_pop: i64,
    /// Why a house went down.
    pub unmet: Vec<Unmet>,
}

pub struct Evolution {
    pub month_index: i64,
    /// Every house at its category's highest tier (cheat).
    pub levels_unlocked: bool,
    pub held_at: Option<i64>,
}

/// One tier up or down for every house, as its requirements say.
pub fn evolve_houses(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    evolution: &Evolution,
    arrival: &mut impl FnMut(&str) -> Result<Citizen, PriceError>,
) -> Result<Vec<LevelChange>, PriceError> {
    let mut changes = Vec::new();
    for id in house_ids(catalog, world)? {
        let access = activity_access(catalog, world, &id)?;
        let house = &world.buildings[&id];
        let category = catalog.category_of(&house.kind)?.expect("a house");
        let tiers = category["tiers"].as_object().ok_or_else(|| error("a category has no tiers".to_owned()))?;
        let (level, pop) = (house.level, house.inhabitants);
        let (mut target_level, mut target_pop, mut unmet) = (level, pop, Vec::new());
        if evolution.levels_unlocked {
            let highest = tiers.keys().filter_map(|tier| tier.parse::<i64>().ok()).max().unwrap_or(level);
            target_level = level.max(highest);
        } else {
            let requirements = |tier: i64| tiers.get(&tier.to_string()).map(|facts| facts["requirements"].as_array());
            let mut next_met = false;
            if let Some(rules) = requirements(level + 1) {
                next_met = true;
                for rule in rules.into_iter().flatten() {
                    next_met &= requirement(rule, house, access, evolution.month_index)?.0;
                }
            }
            if next_met {
                target_level = level + 1;
            } else if level > 1 {
                for rule in requirements(level).flatten().into_iter().flatten() {
                    let (met, current, target) = requirement(rule, house, access, evolution.month_index)?;
                    if !met {
                        unmet.push(Unmet {
                            kind: rule["kind"].as_str().unwrap_or_default().to_owned(),
                            category: rule["category"].as_str().map(str::to_owned),
                            current,
                            target,
                        });
                    }
                }
                if !unmet.is_empty() {
                    target_level = level - 1;
                    let ceiling = match evolution.held_at {
                        Some(held) => held,
                        None => max_population(category, target_level)?,
                    };
                    target_pop = pop.min(ceiling);
                }
            }
        }
        if target_level == level && target_pop == pop {
            continue;
        }
        let house = world.buildings.get_mut(&id).expect("a house");
        house.level = target_level;
        set_population(house, citizens, &id, target_pop, arrival)?;
        changes.push(LevelChange {
            house_id: id,
            previous_level: level,
            target_level,
            previous_pop: pop,
            target_pop,
            unmet,
        });
    }
    Ok(changes)
}

/// Judges every house against each cause of departure, in the catalog's order. `signals` gives each signal's months of distress by
/// house. Returns how many left, and from how many houses.
pub fn run_departures(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    month_key: i64,
    causes: &[String],
    signals: &BTreeMap<String, BTreeMap<String, i64>>,
    arrival: &mut impl FnMut(&str) -> Result<Citizen, PriceError>,
) -> Result<(i64, i64), PriceError> {
    let (mut departed, mut houses) = (0, 0);
    for id in house_ids(catalog, world)? {
        let house = world.buildings.get_mut(&id).expect("a house");
        house.repopulation_bans.retain(|_, ban| month_key < ban.until);
        for ban in house.repopulation_bans.values_mut() {
            ban.remaining = ban.until - month_key;
        }
        let mut pop = house.inhabitants;
        let mut left = 0;
        for cause_id in causes {
            let cause = catalog.departure_cause(cause_id)?;
            let signal = cause["signal"].as_str().ok_or_else(|| error(format!("the cause \"{cause_id}\" reads no signal")))?;
            let readings =
                signals.get(signal).ok_or_else(|| error(format!("the signal \"{signal}\" of \"{cause_id}\" was not provided")))?;
            let months = readings.get(&id).copied().unwrap_or(0);
            let crisis = house.departures.get(cause_id).cloned();
            if months < whole(&cause["warnFromMonths"], "a warning delay")? {
                // Over: a house that lost inhabitants to it is not repopulated at once; a mere warning leaves nothing.
                if crisis.is_some_and(|crisis| crisis.left > 0) {
                    let delay = whole(&cause["repopulationDelayMonths"], "a repopulation delay")?;
                    let until = house.repopulation_bans.get(cause_id).map_or(0, |ban| ban.until).max(month_key + delay);
                    house.repopulation_bans.insert(cause_id.clone(), Ban { until, remaining: until - month_key });
                }
                house.departures.remove(cause_id);
                continue;
            }
            if crisis.as_ref().is_some_and(|crisis| crisis.settled_month == month_key) {
                continue;
            }
            let leaves = if months >= whole(&cause["thresholdMonths"], "a threshold")? {
                whole(&cause["leavePerMonth"], "how many leave")?.min(pop)
            } else {
                0
            };
            let left_before = crisis.as_ref().map_or(0, |crisis| crisis.left);
            let of = match &crisis {
                Some(crisis) if left_before > 0 => crisis.of,
                _ => crisis.as_ref().map_or(0, |crisis| crisis.of).max(pop),
            };
            house.departures.insert(cause_id.clone(), Crisis { of, left: left_before + leaves, months, settled_month: month_key });
            pop -= leaves;
            left += leaves;
        }
        if left > 0 {
            set_population(house, citizens, &id, pop, arrival)?;
            departed += left;
            houses += 1;
        }
    }
    Ok((departed, houses))
}
