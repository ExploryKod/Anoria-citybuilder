//! The month's health (`EvolveHealthOfHouses.js`): each citizen's body and mind move towards what the house's surroundings give
//! (`HealthEnvironmentPolicy.js`), a long grave illness makes invalid, and where the game has defeat the sick die. The scores are
//! the JS's floating point, computed in the same order of operations.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::housing::requirement;
use crate::people::{Citizen, Citizens, house_ids, is_invalid, seeking_work};
use crate::price::{PriceCatalog, PriceError};
use crate::world::{Building, Deaths, World, distance};

const HEALTH_MAX: f64 = 100.0;

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Judged {
    pub judged: i64,
    pub deaths: i64,
    pub suicides: i64,
}

/// What surrounds one citizen.
struct Around {
    exposure: f64,
    sick_share: f64,
    unemployed: f64,
}

/// The base of an environment and the points of each factor.
struct Environment {
    base: f64,
    parts: Vec<f64>,
}

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

fn number(value: &Value, what: &str) -> Result<f64, PriceError> {
    value.as_f64().ok_or_else(|| error(format!("a health factor gives no {what}")))
}

fn environment(
    catalog: &PriceCatalog,
    base: &str,
    factors: &str,
    house: &Building,
    period: i64,
    around: &Around,
) -> Result<Environment, PriceError> {
    let met = |rule: &Value| -> Result<(bool, i64, i64), PriceError> { requirement(rule, house, false, period) };
    let mut parts = Vec::new();
    for factor in catalog.health_factors(factors)? {
        let measure = factor["measure"].as_str().ok_or_else(|| error("a health factor has no measure".to_owned()))?;
        parts.push(match measure {
            "exposure" => {
                let levels = around.exposure.min(number(&factor["maxUnits"], "ceiling")?);
                if levels == 0.0 { 0.0 } else { number(&factor["pointsPerUnit"], "points")? * levels }
            }
            "proximity" => {
                let protection = &factor["protection"];
                let mut covered = false;
                for rule in protection["requirements"].as_array().into_iter().flatten() {
                    covered |= met(rule)?.0;
                }
                let kept = if covered { 1.0 - number(&protection["reducesBy"], "protection")? } else { 1.0 };
                let taken = number(&factor["pointsAtFull"], "points")? * around.sick_share * kept;
                if taken == 0.0 { 0.0 } else { taken }
            }
            "unemployment" => {
                if around.unemployed == 0.0 { 0.0 } else { number(&factor["pointsAtFull"], "points")? * around.unemployed }
            }
            "hunger" => {
                let hungry = house.outcomes.get("lastConsumption").is_some_and(|outcome| outcome.total_unfed > 0);
                if hungry { number(&factor["points"], "points")? } else { 0.0 }
            }
            "unmet" => {
                if met(&factor["requirement"])?.0 { 0.0 } else { number(&factor["points"], "points")? }
            }
            "met" => {
                if met(&factor["requirement"])?.0 { number(&factor["points"], "points")? } else { 0.0 }
            }
            "current" => {
                let current = met(&factor["requirement"])?.1 as f64;
                number(&factor["pointsPerUnit"], "points")? * current.min(number(&factor["maxUnits"], "ceiling")?)
            }
            other => return Err(error(format!("unknown health measure \"{other}\""))),
        });
    }
    Ok(Environment { base: catalog.health_figure(base)?, parts })
}

/// A score after a month: towards the level the citizen lives, by the share its constitution sets.
fn next_score(score: f64, citizen: &Citizen, environment: &Environment) -> f64 {
    let weighed: Vec<f64> = environment.parts.iter().map(|points| citizen.sensitivity * points).collect();
    let room = HEALTH_MAX - environment.base;
    let total = weighed.iter().fold(0.0, |sum, points| sum + points);
    let share = if total > room { room / total } else { 1.0 };
    let level = environment.base + weighed.iter().fold(0.0, |sum, points| sum + points * share);
    score + citizen.convergence * (level - score)
}

pub struct Month {
    /// The day it is played, what the deaths are dated with.
    pub turn: i64,
    /// The month counted from the first: a house is judged once.
    pub month_key: i64,
    /// The month's index in its year, what the records of a need are dated with.
    pub period: i64,
    pub deaths_enabled: bool,
}

/// `random` gives a number in [0, 1) for each citizen at risk.
pub fn evolve_health(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    month: &Month,
    random: &mut impl FnMut() -> Result<f64, PriceError>,
) -> Result<Judged, PriceError> {
    let sick_below = catalog.health_figure("HEALTH_SICK_BELOW")?;
    let severe_below = catalog.health_figure("HEALTH_SEVERE_BELOW")?;
    let invalid_after = catalog.health_figure("INVALIDITY_MONTHS")?;
    let death_risk = catalog.health_figure("HEALTH_DEATH_RISK_AT_ZERO")?;
    let suicide_risk = catalog.health_figure("SUICIDE_RISK_AT_ZERO")?;
    let radius = catalog.health_figure("CONTAGION_RADIUS")?;
    let houses = house_ids(catalog, world)?;

    let mut pollution = BTreeMap::new();
    for (id, building) in &world.buildings {
        if building.worker_need.unwrap_or(0) > 0 {
            let level = catalog.definition(&building.kind)?["employment"]["pollution"].as_f64().unwrap_or(0.0);
            pollution.insert(id.clone(), level);
        }
    }
    // The sick of the houses around, as last month left them; the houses outside health neither spread nor count.
    let mut exposed = Vec::new();
    for id in &houses {
        let house = &world.buildings[id];
        if catalog.category_of(&house.kind)?.expect("a house")["outsideHealth"] != true {
            exposed.push((id, house));
        }
    }
    let shares: BTreeMap<String, f64> = exposed
        .iter()
        .map(|(id, house)| {
            let (mut sick, mut residents) = (0, 0);
            for (other_id, other) in &exposed {
                if other_id != id && distance(house, other) as f64 <= radius {
                    sick += other.sick_count;
                    residents += other.inhabitants;
                }
            }
            let share = if residents > 0 { (sick as f64 / residents as f64).min(1.0) } else { 0.0 };
            ((*id).clone(), share)
        })
        .collect();

    let mut judged = Judged::default();
    for id in &houses {
        let house = &world.buildings[id];
        let category = catalog.category_of(&house.kind)?.expect("a house");
        if house.locks.get("lastHealthMonth") == Some(&month.month_key) || category["outsideHealth"] == true {
            continue;
        }
        let seeking = seeking_work(category, house);
        let rule = &category["invalidity"];
        let residents = citizens.entry(id.clone()).or_default();
        for citizen in residents.iter_mut() {
            let (exposure, unemployed) = match &citizen.workplace_id {
                None => (0.0, if seeking > 0 { 1.0 } else { 0.0 }),
                Some(workplace) => {
                    let level = pollution
                        .get(workplace)
                        .ok_or_else(|| error(format!("citizen {} works at {workplace}, which is no workplace", citizen.id)))?;
                    (*level, 0.0)
                }
            };
            let around = Around { exposure, sick_share: shares[id], unemployed };
            let body = environment(catalog, "HEALTH_BASE_LEVEL", "HEALTH_FACTORS", house, month.period, &around)?;
            let mind = environment(catalog, "MENTAL_BASE_LEVEL", "MENTAL_HEALTH_FACTORS", house, month.period, &around)?;
            citizen.health = next_score(citizen.health, citizen, &body);
            citizen.mental_health = next_score(citizen.mental_health, citizen, &mind);
            if rule.is_null() {
                citizen.severe_months = 0;
                citizen.invalid = false;
            } else {
                let grave = citizen.health.min(citizen.mental_health) < severe_below;
                citizen.severe_months = if grave { citizen.severe_months + 1 } else { 0 };
                citizen.invalid |= rule["permanent"] == true && citizen.severe_months as f64 >= invalid_after;
            }
        }

        let mut toll: BTreeMap<String, i64> = BTreeMap::new();
        if month.deaths_enabled {
            // The body first, then the mind of those it spared, each citizen at risk drawing once in the house's order.
            let mut gone = Vec::new();
            for (threshold, at_zero, mind) in [(sick_below, death_risk, false), (severe_below, suicide_risk, true)] {
                for citizen in residents.iter() {
                    let score = if mind { citizen.mental_health } else { citizen.health };
                    if gone.contains(&citizen.id) || score >= threshold {
                        continue;
                    }
                    let risk = at_zero * ((threshold - score.max(0.0)) / threshold);
                    if risk > 0.0 && random()? < risk {
                        gone.push(citizen.id.clone());
                        if mind { judged.suicides += 1 } else { judged.deaths += 1 }
                        *toll.entry(if mind { "suicide" } else { "health" }.to_owned()).or_default() += 1;
                    }
                }
            }
            residents.retain(|citizen| !gone.contains(&citizen.id));
        }

        let invalid = residents.iter().filter(|citizen| is_invalid(category, citizen, invalid_after)).count() as i64;
        let sick = residents
            .iter()
            .filter(|citizen| citizen.health < sick_below || citizen.mental_health < sick_below)
            .filter(|citizen| !is_invalid(category, citizen, invalid_after))
            .count() as i64;
        let pop = residents.len() as i64;
        let house = world.buildings.get_mut(id).expect("a house");
        house.inhabitants = pop;
        if !toll.is_empty() {
            // Those of the same day are counted together.
            let mut causes = house.last_deaths.take().filter(|last| last.turn == month.turn).map_or_else(BTreeMap::new, |last| last.causes);
            for (cause, count) in toll {
                *causes.entry(cause).or_default() += count;
            }
            house.last_deaths = Some(Deaths { turn: month.turn, causes });
        }
        house.sick_count = sick;
        house.invalid_count = invalid;
        house.locks.insert("lastHealthMonth".to_owned(), month.month_key);
        judged.judged += 1;
    }
    Ok(judged)
}
