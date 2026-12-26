//! The month of the houses: the groups that move in (`WelcomeHouseGroups.js`), the ladder of tiers (`HouseLevelPolicy.js`,
//! `HouseTierRequirementPolicy.js`, `DescribeActivitySupplyAccess.js`) and the departures (`RunDepartures.js`).

use std::collections::BTreeMap;

use serde_json::Value;

use crate::harvest::is_operational;
use crate::links::{entries, range_of, with_role};
use crate::meals::longest_hunger;
use crate::people::{Citizen, Citizens, house_ids, seeking_work, set_population};
use crate::price::{PriceCatalog, PriceError};
use crate::world::{Ban, Building, Crisis, Move, World, distance};

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

fn whole(value: &Value, what: &str) -> Result<i64, PriceError> {
    value.as_i64().ok_or_else(|| error(format!("the catalog does not give {what}")))
}

/// The ceiling of a house at its level (its category's first tier for a level it does not declare).
fn max_population(category: &Value, level: i64) -> Result<i64, PriceError> {
    let tiers = &category["tiers"];
    let ceiling = tiers[level.to_string()]["maxPopulation"].as_i64().or_else(|| tiers["1"]["maxPopulation"].as_i64());
    ceiling.ok_or_else(|| error("a category declares no population ceiling".to_owned()))
}

/// A figure of `HouseMovesCatalog.js`.
fn moves(catalog: &PriceCatalog, name: &str) -> Result<i64, PriceError> {
    whole(catalog.figure("houseMoves", name)?, name)
}

/// The groups that move in (`WelcomeHouseGroups.js`): a house with room for one calls it, and the whole group arrives some days later. `held_at`: the inhabitants every house is
/// held at (cheat).
pub fn welcome_groups(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    turn: i64,
    held_at: Option<i64>,
    arrival: &mut impl FnMut(&str) -> Result<Citizen, PriceError>,
) -> Result<(), PriceError> {
    let (group, delay, min_room) = (moves(catalog, "HOUSE_GROUP")?, moves(catalog, "ARRIVAL_DELAY_DAYS")?, moves(catalog, "ARRIVAL_MIN_ROOM")?);
    for id in house_ids(catalog, world)? {
        let house = world.buildings.get_mut(&id).expect("a house");
        let category = catalog.category_of(&house.kind)?.expect("a house");
        let ceiling = max_population(category, house.level)?;
        let cut = if held_at.is_some() { held_at } else { Some(ceiling).filter(|ceiling| house.inhabitants > *ceiling) };
        if let Some(target) = cut {
            if house.inhabitants != target {
                set_population(house, citizens, &id, target, arrival)?;
                house.arrival_due = None;
            }
            continue;
        }
        if category["outsideHealth"] == true {
            continue;
        }
        let room = ceiling - house.inhabitants;
        let calls = room >= min_room && house.departures.is_empty() && house.repopulation_bans.is_empty();
        match house.arrival_due {
            _ if !calls => house.arrival_due = None,
            None => house.arrival_due = Some(turn + delay),
            Some(due) if turn >= due => {
                let count = group.min(room);
                set_population(house, citizens, &id, house.inhabitants + count, arrival)?;
                house.arrival_due = None;
                house.moved_in = Some(Move { turn, count, cause: None });
            }
            Some(_) => {}
        }
    }
    Ok(())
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
    /// Since the game began (`Calendar::month_number`).
    pub month_number: i64,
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
                    next_met &= requirement(rule, house, access, evolution.month_number)?.0;
                }
            }
            if next_met {
                target_level = level + 1;
            } else if level > 1 {
                for rule in requirements(level).flatten().into_iter().flatten() {
                    let (met, current, target) = requirement(rule, house, access, evolution.month_number)?;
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

type Signals = BTreeMap<String, BTreeMap<String, i64>>;

/// The day or month being judged, as the causes of its unit count it.
struct Judgement<'a> {
    unit: &'a str,
    now: i64,
    turn: i64,
}

/// The causes counted in days, read on how the day before ended: nobody of the house has a paid job, somebody has gone without a meal.
pub fn run_daily_departures(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    turn: i64,
    arrival: &mut impl FnMut(&str) -> Result<Citizen, PriceError>,
) -> Result<(i64, i64), PriceError> {
    let mut signals = Signals::from([("jobless".to_owned(), BTreeMap::new()), ("hungry".to_owned(), BTreeMap::new())]);
    let mut houses = Vec::new();
    for id in house_ids(catalog, world)? {
        let house = world.buildings.get_mut(&id).expect("a house");
        let category = catalog.category_of(&house.kind)?.expect("a house");
        if category["outsideHealth"] == true {
            continue;
        }
        let works = citizens.get(&id).is_some_and(|residents| residents.iter().any(|citizen| citizen.workplace_id.is_some()));
        let jobless = seeking_work(category, house.inhabitants) > 0 && !works;
        house.jobless_since = jobless.then(|| house.jobless_since.unwrap_or(turn));
        let hungry = if house.inhabitants > 0 { longest_hunger(house.meal_table.as_ref()) } else { 0 };
        signals.get_mut("jobless").expect("given").insert(id.clone(), house.jobless_since.map_or(0, |since| turn - since));
        signals.get_mut("hungry").expect("given").insert(id.clone(), hungry);
        houses.push(id);
    }
    judge(catalog, world, citizens, &houses, &Judgement { unit: "day", now: turn, turn }, &signals, arrival)
}

/// The causes counted in months, once the month's accounts are closed. `signals` gives each signal's months of distress by house.
pub fn run_monthly_departures(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    month_key: i64,
    turn: i64,
    signals: &Signals,
    arrival: &mut impl FnMut(&str) -> Result<Citizen, PriceError>,
) -> Result<(i64, i64), PriceError> {
    let houses = house_ids(catalog, world)?;
    judge(catalog, world, citizens, &houses, &Judgement { unit: "month", now: month_key, turn }, signals, arrival)
}

/// Judges the houses against each cause of the unit, in the order of their ids. Returns how many left, and from how many houses.
fn judge(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    houses: &[String],
    judgement: &Judgement,
    signals: &Signals,
    arrival: &mut impl FnMut(&str) -> Result<Citizen, PriceError>,
) -> Result<(i64, i64), PriceError> {
    let now = judgement.now;
    let group = moves(catalog, "HOUSE_GROUP")?;
    let (mut departed, mut emptied) = (0, 0);
    for id in houses {
        let house = world.buildings.get_mut(id).expect("a house");
        let mut pop = house.inhabitants;
        let (mut left, mut why) = (0, None);
        for (cause_id, cause) in catalog.departure_causes()? {
            if cause["unit"] != judgement.unit {
                continue;
            }
            match house.repopulation_bans.get_mut(cause_id) {
                Some(ban) if now < ban.until => ban.remaining = ban.until - now,
                Some(_) => {
                    house.repopulation_bans.remove(cause_id);
                }
                None => {}
            }
            let signal = cause["signal"].as_str().ok_or_else(|| error(format!("the cause \"{cause_id}\" reads no signal")))?;
            let readings =
                signals.get(signal).ok_or_else(|| error(format!("the signal \"{signal}\" of \"{cause_id}\" was not provided")))?;
            let count = readings.get(id).copied().unwrap_or(0);
            let crisis = house.departures.get(cause_id).cloned();
            if count < whole(&cause["warnFrom"], "a warning delay")? {
                // Over: a house that lost people to it is not repopulated at once; a mere warning leaves nothing.
                if crisis.is_some_and(|crisis| crisis.left > 0) {
                    let delay = whole(&cause["repopulationDelay"], "a repopulation delay")?;
                    let until = house.repopulation_bans.get(cause_id).map_or(0, |ban| ban.until).max(now + delay);
                    house.repopulation_bans.insert(cause_id.clone(), Ban { until, remaining: until - now });
                }
                house.departures.remove(cause_id);
                continue;
            }
            if crisis.as_ref().is_some_and(|crisis| crisis.settled_at == now) {
                continue;
            }
            let leaves = if count >= whole(&cause["threshold"], "a threshold")? { group.min(pop) } else { 0 };
            let left_before = crisis.as_ref().map_or(0, |crisis| crisis.left);
            let of = match &crisis {
                Some(crisis) if left_before > 0 => crisis.of,
                _ => crisis.as_ref().map_or(0, |crisis| crisis.of).max(pop),
            };
            house.departures.insert(cause_id.clone(), Crisis { of, left: left_before + leaves, count, settled_at: now });
            pop -= leaves;
            left += leaves;
            if leaves > 0 {
                why = Some(cause_id.clone());
            }
        }
        if left > 0 {
            set_population(house, citizens, id, pop, arrival)?;
            house.moved_out = Some(Move { turn: judgement.turn, count: left, cause: why });
            // Those who stay have their own time to find a job.
            if judgement.unit == "day" && house.jobless_since.is_some() {
                house.jobless_since = (pop > 0).then_some(judgement.turn);
            }
            departed += left;
            emptied += 1;
        }
    }
    Ok((departed, emptied))
}
