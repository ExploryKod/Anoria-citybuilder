//! The distribution of the workers (`DistributeCityWorkers.js`): the appointed posts first, then the others under the player's staffing
//! plan (`StaffingPlanPolicy.js`, `WorkerAllocationPolicy.js`), and then who works where (`WorkforceAssignmentPolicy.js`).

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use serde_json::Value;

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

/// How the player staffs one type of workplace: its priority box (1 is served first) and how many posts of the whole type are open (none
/// given: all of them).
#[derive(Debug, Clone, PartialEq)]
pub struct StaffingRule {
    pub kind: String,
    pub priority: i64,
    pub limit: Option<i64>,
}

/// The staffing plan as the game sends it, in the catalog's order.
pub fn staffing_plan(value: &Value) -> Result<Vec<StaffingRule>, String> {
    let rules = value.as_array().ok_or("the month's conditions give no staffing")?;
    rules
        .iter()
        .map(|rule| {
            let kind = rule["type"].as_str().ok_or("a staffing rule names no type")?.to_owned();
            let priority = rule["priority"].as_i64().ok_or_else(|| format!("the staffing rule of {kind} gives no priority"))?;
            let limit = match &rule["limit"] {
                Value::Null if rule.get("limit").is_some() => None,
                given => Some(given.as_i64().ok_or_else(|| format!("the staffing rule of {kind} gives no limit"))?),
            };
            Ok(StaffingRule { kind, priority, limit })
        })
        .collect()
}

/// A type hiring in its box: its open posts, one building after the other, and the houses that can fill them, the lowest first.
struct Hiring {
    posts: VecDeque<(String, i64)>,
    houses: VecDeque<usize>,
}

struct Workplace<'c> {
    id: String,
    kind: String,
    need: i64,
    skill: Option<&'c str>,
    level: i64,
}

type Shares = BTreeMap<String, i64>;

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

/// Shares the workers out over the workplaces, under the player's staffing plan.
pub fn distribute_workers(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    plan: &[StaffingRule],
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
            kind: building.kind.clone(),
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

    // The open posts: a type's limit fills its buildings one after the other. The others are closed by the player, no vacancies.
    let mut left: BTreeMap<&str, Option<i64>> = plan.iter().map(|rule| (rule.kind.as_str(), rule.limit)).collect();
    let mut open: BTreeMap<String, i64> = BTreeMap::new();
    for workplace in &market {
        let Some(limit) = left.get_mut(workplace.kind.as_str()) else {
            return Err(error(format!("{} ({}) has no rule in the staffing plan", workplace.id, workplace.kind)));
        };
        let posts = limit.map_or(workplace.need, |left| workplace.need.min(left));
        if let Some(left) = limit {
            *left -= posts;
        }
        open.insert(workplace.id.clone(), posts);
    }

    // Box after box; in a box each type hires one worker in turn, from the lowest house that can fill the post: the residents of a higher
    // one stay free for the posts only they can fill.
    let boxes: BTreeSet<i64> = plan.iter().map(|rule| rule.priority).collect();
    for priority in boxes {
        let mut hiring = Vec::new();
        for rule in plan.iter().filter(|rule| rule.priority == priority) {
            let mut posts = VecDeque::new();
            let mut houses = Vec::new();
            for workplace in market.iter().filter(|workplace| workplace.kind == rule.kind) {
                let Some(skill) = workplace.skill else { return Err(error(format!("{} asks no skill", workplace.id))) };
                if posts.is_empty() {
                    houses = qualifying(skill, workplace.level)?;
                    houses.sort_by_key(|&index| sources[index].1.level);
                }
                posts.push_back((workplace.id.clone(), open[&workplace.id]));
            }
            hiring.push(Hiring { posts, houses: houses.into() });
        }
        while !hiring.is_empty() {
            hiring.retain_mut(|kind| {
                while kind.posts.front().is_some_and(|(_, left)| *left == 0) {
                    kind.posts.pop_front();
                }
                while kind.houses.front().is_some_and(|&index| pool[index] <= 0) {
                    kind.houses.pop_front();
                }
                let (Some((id, left)), Some(&index)) = (kind.posts.front_mut(), kind.houses.front()) else { return false };
                *left -= 1;
                pool[index] -= 1;
                *workers.entry(id.clone()).or_default() += 1;
                *drawn.entry(id.clone()).or_default().entry(sources[index].0.clone()).or_default() += 1;
                true
            });
        }
    }

    // The skills in the catalog's order, as the plan has the types.
    let mut skills: Vec<&str> = Vec::new();
    for rule in plan {
        let skill = catalog.definition(&rule.kind)?["employment"]["requiredSkill"].as_str();
        let Some(skill) = skill else { return Err(error(format!("{} is in the staffing plan and asks no skill", rule.kind))) };
        if !skills.contains(&skill) {
            skills.push(skill);
        }
    }
    let mut labour_market = Vec::new();
    for skill in skills {
        let mut levels = Vec::new();
        for workplace in market.iter().filter(|workplace| workplace.skill == Some(skill)) {
            if !levels.contains(&workplace.level) {
                levels.push(workplace.level);
            }
        }
        for level in levels {
            let at_level = || market.iter().filter(|workplace| workplace.skill == Some(skill) && workplace.level == level);
            let jobs: i64 = at_level().map(|workplace| open[&workplace.id]).sum();
            // Every post of the skill is closed: there is no market to read.
            if jobs == 0 {
                continue;
            }
            let filled: i64 = at_level().map(|workplace| workers.get(&workplace.id).copied().unwrap_or(0)).sum();
            let idle = qualifying(skill, level)?.iter().map(|&index| pool[index]).sum();
            labour_market.push(SkillMarket { skill: skill.to_owned(), level, jobs, filled, vacancies: jobs - filled, idle });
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
