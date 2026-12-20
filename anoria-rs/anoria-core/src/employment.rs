//! The distribution of the workers (`DistributeCityWorkers.js`): the appointed posts first, then skill by skill in the player's order,
//! the higher levels before the lower, and then who works where (`WorkforceAssignmentPolicy.js`).

use std::collections::BTreeMap;

use crate::links::road_met;
use crate::people::{Citizen, Citizens, is_invalid, seeking_work, skill_level};
use crate::price::{PriceCatalog, PriceError};
use crate::world::{Building, World};

/// The labour market a pass leaves for one skill at one level.
#[derive(Debug, Clone, PartialEq)]
pub struct SkillMarket {
    pub skill: String,
    pub level: i64,
    pub jobs: i64,
    pub filled: i64,
    pub vacancies: i64,
    /// The qualified residents still without a job.
    pub idle: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Distribution {
    pub available_workers: i64,
    pub labour_market: Vec<SkillMarket>,
}

struct Workplace<'c> {
    id: String,
    need: i64,
    skill: Option<&'c str>,
    level: i64,
}

type Shares = BTreeMap<String, i64>;

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

/// `skill_order` is the skills the workplaces ask, the player's first ones first.
pub fn distribute_workers(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    skill_order: &[String],
) -> Result<Distribution, PriceError> {
    let sick_below = catalog.health_figure("HEALTH_SICK_BELOW")?;
    let invalid_after = catalog.health_figure("INVALIDITY_MONTHS")?;
    let mut sources: Vec<(String, &Building)> = Vec::new();
    let mut market: Vec<Workplace> = Vec::new();
    let mut appointed: Vec<Workplace> = Vec::new();
    let mut reset = Vec::new();
    for (id, building) in &world.buildings {
        let definition = catalog.definition(&building.kind)?;
        if catalog.category_of(&building.kind)?.is_some() {
            if road_met(catalog, building)? {
                sources.push((id.clone(), building));
            }
            continue;
        }
        let need = building.worker_need.unwrap_or(0);
        if definition["isRoad"] == true || need <= 0 {
            continue;
        }
        reset.push(id.clone());
        if !road_met(catalog, building)? {
            continue;
        }
        let employment = &definition["employment"];
        let workplace = Workplace {
            id: id.clone(),
            need,
            skill: employment["requiredSkill"].as_str(),
            level: employment["requiredSkillLevel"].as_i64().unwrap_or(1),
        };
        if employment["appointed"] == true { appointed.push(workplace) } else { market.push(workplace) }
    }

    // What each house can still give: everyone who looks for a job, but the invalid.
    let mut pool = Vec::new();
    let mut appointable = Vec::new();
    for (id, house) in &sources {
        let category = catalog.category_of(&house.kind)?.expect("a house");
        let invalid = citizens.get(id).map_or(0, |residents| {
            residents.iter().filter(|citizen| is_invalid(category, citizen, invalid_after)).count() as i64
        });
        pool.push((seeking_work(category, house.inhabitants) - invalid).max(0));
        appointable.push(house.inhabitants);
    }
    let available_workers = pool.iter().sum();

    let qualifying = |skill: &str, level: i64| -> Result<Vec<usize>, PriceError> {
        let mut found = Vec::new();
        for (index, (_, house)) in sources.iter().enumerate() {
            if skill_level(catalog, house, skill)? >= level.max(1) {
                found.push(index);
            }
        }
        Ok(found)
    };
    let mut workers: BTreeMap<String, i64> = BTreeMap::new();
    let mut drawn: BTreeMap<String, Shares> = BTreeMap::new();
    let mut named: BTreeMap<String, Shares> = BTreeMap::new();

    for workplace in &appointed {
        let Some(skill) = workplace.skill else { return Err(error(format!("the appointed post {} asks no skill", workplace.id))) };
        let mut missing = workplace.need;
        let mut from = Shares::new();
        for index in qualifying(skill, workplace.level)? {
            if missing <= 0 {
                break;
            }
            let take = appointable[index].min(missing);
            if take <= 0 {
                continue;
            }
            appointable[index] -= take;
            from.insert(sources[index].0.clone(), take);
            missing -= take;
        }
        workers.insert(workplace.id.clone(), from.values().sum());
        named.insert(workplace.id.clone(), from);
    }

    for skill in skill_order {
        let mut levels: Vec<i64> =
            market.iter().filter(|workplace| workplace.skill == Some(skill)).map(|workplace| workplace.level).collect();
        levels.sort_unstable_by(|a, b| b.cmp(a));
        levels.dedup();
        for level in levels {
            let qualified = qualifying(skill, level)?;
            let mut available: i64 = qualified.iter().map(|&index| pool[index]).sum();
            for workplace in market.iter().filter(|workplace| workplace.skill == Some(skill) && workplace.level == level) {
                if available <= 0 {
                    break;
                }
                let mut hired = (workplace.need - workers.get(&workplace.id).copied().unwrap_or(0)).min(available);
                if hired <= 0 {
                    continue;
                }
                available -= hired;
                *workers.entry(workplace.id.clone()).or_default() += hired;
                // Each workplace draws its own workers from the houses in the order the pool is spent.
                let from = drawn.entry(workplace.id.clone()).or_default();
                for &index in &qualified {
                    if hired <= 0 {
                        break;
                    }
                    let take = pool[index].min(hired);
                    if take <= 0 {
                        continue;
                    }
                    pool[index] -= take;
                    hired -= take;
                    *from.entry(sources[index].0.clone()).or_default() += take;
                }
            }
        }
    }

    let mut labour_market = Vec::new();
    for skill in skill_order {
        let mut levels = Vec::new();
        for workplace in market.iter().filter(|workplace| workplace.skill == Some(skill)) {
            if !levels.contains(&workplace.level) {
                levels.push(workplace.level);
            }
        }
        for level in levels {
            let at_level = || market.iter().filter(|workplace| workplace.skill == Some(skill) && workplace.level == level);
            let jobs: i64 = at_level().map(|workplace| workplace.need).sum();
            let filled: i64 = at_level().map(|workplace| workers.get(&workplace.id).copied().unwrap_or(0)).sum();
            let idle = qualifying(skill, level)?.iter().map(|&index| pool[index]).sum();
            labour_market.push(SkillMarket { skill: skill.clone(), level, jobs, filled, vacancies: (jobs - filled).max(0), idle });
        }
    }

    // Who the workers are: in each house the fit first, then the sick, the healthiest first; the invalid hold no post.
    let mut absent: BTreeMap<String, Shares> = BTreeMap::new();
    for (house_id, residents) in citizens.iter_mut() {
        let house = sources.iter().find(|(id, _)| id == house_id);
        let Some((_, house)) = house else {
            residents.iter_mut().for_each(|citizen| citizen.workplace_id = None);
            continue;
        };
        let category = catalog.category_of(&house.kind)?.expect("a house");
        let sick = |citizen: &Citizen| citizen.health < sick_below || citizen.mental_health < sick_below;
        let mut order: Vec<usize> =
            (0..residents.len()).filter(|&index| !is_invalid(category, &residents[index], invalid_after)).collect();
        order.sort_by(|&a, &b| {
            let (first, second) = (&residents[a], &residents[b]);
            sick(first)
                .cmp(&sick(second))
                .then_with(|| second.health.min(second.mental_health).total_cmp(&first.health.min(first.mental_health)))
                .then(a.cmp(&b))
        });
        let shares: Vec<(&str, i64)> = market
            .iter()
            .filter_map(|workplace| Some((workplace.id.as_str(), *drawn.get(&workplace.id)?.get(house_id)?)))
            .collect();
        let wanted: i64 = shares.iter().map(|(_, count)| count).sum();
        if wanted > order.len() as i64 {
            return Err(error(format!("{wanted} residents are to be hired from {house_id}, which has only {} who can work", order.len())));
        }
        residents.iter_mut().for_each(|citizen| citizen.workplace_id = None);
        let mut next = order.into_iter();
        for (workplace_id, count) in shares {
            for index in next.by_ref().take(count as usize) {
                if sick(&residents[index]) {
                    *absent.entry(workplace_id.to_owned()).or_default().entry(house_id.clone()).or_default() += 1;
                }
                residents[index].workplace_id = Some(workplace_id.to_owned());
            }
        }
    }

    for id in reset {
        let building = world.buildings.get_mut(&id).expect("a workplace");
        let count = workers.get(&id).copied().unwrap_or(0);
        building.workers = Some(count);
        building.worker_sources = drawn.remove(&id).unwrap_or_default();
        building.absent_sources = absent.remove(&id).unwrap_or_default();
        building.appointed_from = named.remove(&id).unwrap_or_default();
    }
    Ok(Distribution { available_workers, labour_market })
}
