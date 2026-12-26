//! The distribution of the workers (`DistributeCityWorkers.js`): the appointed posts first, then the others under the player's staffing
//! plan (`StaffingPlanPolicy.js`, `WorkerAllocationPolicy.js`), and then who works where (`WorkforceAssignmentPolicy.js`).

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use serde_json::Value;

use crate::depots::{Crew, CrewFacts, DepotStaff, SiteDemand, depot_plans, skills_asked_by};
use crate::links::road_met;
use crate::posts::posts_now;
use crate::people::{Citizen, Citizens, hireable, is_invalid, skill_level, would_work_as};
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

/// How the player sets what the people of a social category do of their free time (`FreeTimePolicy.js`): a rule of the same boxes, for no post and no wage.
#[derive(Debug, Clone, PartialEq)]
pub struct FreeRule {
    pub activity: String,
    pub group: String,
    pub rule: StaffingRule,
}

/// The free activities as the game sends them, in the catalog's order.
pub fn free_time_plan(value: &Value) -> Result<Vec<FreeRule>, String> {
    let rows = value.as_array().ok_or("the hamlet's choices give no free activities")?;
    let word = |row: &Value, name: &str| row[name].as_str().map(str::to_owned).ok_or_else(|| format!("a free activity gives no {name}"));
    staffing_plan(value)?.into_iter().zip(rows).map(|(rule, row)| Ok(FreeRule { activity: word(row, "activity")?, group: word(row, "group")?, rule })).collect()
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

/// A type hiring in its box: its open posts (their place among the crews, how many are left), one building after the other, and the houses that can fill them, by trade,
/// the lowest first.
struct Hiring {
    posts: VecDeque<(usize, i64)>,
    houses: BTreeMap<String, VecDeque<usize>>,
}

/// What hires in a box: a type of workplace, or a free activity (its place among them, the places left, who can do it), which takes one person of each house in turn.
enum Hires {
    Posts(Hiring),
    Free { at: usize, left: Option<i64>, houses: VecDeque<usize> },
}

/// The posts of one trade in one workplace. A construction company has several, the organisers' first; any other workplace has one.
struct Workplace {
    id: String,
    kind: String,
    need: i64,
    skill: Option<String>,
    level: i64,
    organiser: bool,
}

type Shares = BTreeMap<String, i64>;

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

/// An explorer on his journey is paid by the city: he holds no post, as the invalid.
fn is_away(house: &Building, citizen: &Citizen) -> bool {
    house.expedition.as_ref().is_some_and(|trip| trip.citizen_id == citizen.id)
}

/// Shares the workers out over the workplaces, under the player's staffing plan.
pub fn distribute_workers(
    catalog: &PriceCatalog,
    world: &mut World,
    citizens: &mut Citizens,
    plan: &[StaffingRule],
    free: &[FreeRule],
    sites: &[SiteDemand],
    month: &str,
    month_opens: bool,
) -> Result<Distribution, PriceError> {
    let sick_below = catalog.health_figure("HEALTH_SICK_BELOW")?;
    let invalid_after = catalog.health_figure("INVALIDITY_MONTHS")?;
    // Every house; a house no road reaches can only gather and build of its free time.
    let mut sources: Vec<(String, &Building)> = Vec::new();
    let mut connected = Vec::new();
    let mut market: Vec<Workplace> = Vec::new();
    let mut appointed: Vec<Workplace> = Vec::new();
    let mut reset = Vec::new();
    let mut depots: BTreeMap<&str, &Building> = BTreeMap::new();
    // The construction companies no road reaches: nobody is left there.
    let mut deserted = Vec::new();
    // The posts of the day are the row's.
    let mut opened = Vec::new();
    let inhabitants = world.buildings.values().map(|building| building.inhabitants).sum();
    for (id, building) in &world.buildings {
        let definition = catalog.definition(&building.kind)?;
        if catalog.category_of(&building.kind)?.is_some() {
            sources.push((id.clone(), building));
            connected.push(road_met(catalog, building)?);
            continue;
        }
        let need = building.worker_need.unwrap_or(0);
        if definition["isRoad"] == true || need <= 0 {
            continue;
        }
        reset.push(id.clone());
        let depot = CrewFacts::of(catalog, &building.kind)?;
        if !road_met(catalog, building)? {
            deserted.extend(depot.map(|facts| (id.clone(), facts.nobody())));
            continue;
        }
        let need = if depot.is_some() {
            depots.insert(id, building);
            need
        } else {
            let posts = posts_now(catalog, &building.kind, month, inhabitants)?;
            opened.push((id.clone(), posts));
            posts
        };
        let employment = &definition["employment"];
        let workplace = Workplace {
            id: id.clone(),
            kind: building.kind.clone(),
            need,
            skill: employment["requiredSkill"].as_str().map(str::to_owned),
            organiser: false,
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
            residents.iter().filter(|citizen| is_away(house, citizen) || is_invalid(category, citizen, invalid_after)).count() as i64
        });
        pool.push((hireable(catalog, category, house)? - invalid).max(0));
        appointable.push(house.inhabitants);
    }
    let available_workers = pool.iter().zip(&connected).filter(|(_, connected)| **connected).map(|(count, _)| count).sum();

    let qualifying = |skill: &str, level: i64| -> Result<Vec<usize>, PriceError> {
        let mut found = Vec::new();
        for (index, (_, house)) in sources.iter().enumerate() {
            if connected[index] && skill_level(catalog, house, skill)? >= level.max(1) && would_work_as(catalog, house, skill)? {
                found.push(index);
            }
        }
        Ok(found)
    };
    let held = |skill: &str| Ok(qualifying(skill, 1)?.into_iter().any(|index| sources[index].1.inhabitants > 0));
    let plans = depot_plans(catalog, &depots, sites, held, month_opens)?;
    let market: Vec<Workplace> = market
        .into_iter()
        .flat_map(|workplace| match plans.get(&workplace.id) {
            None => vec![workplace],
            Some(depot) => depot
                .posts
                .iter()
                .map(|post| Workplace {
                    id: workplace.id.clone(),
                    kind: workplace.kind.clone(),
                    need: post.need,
                    skill: Some(post.skill.clone()),
                    level: workplace.level,
                    organiser: post.organiser,
                })
                .collect(),
        })
        .collect();
    let mut workers: BTreeMap<String, i64> = BTreeMap::new();
    // By crew: its place in `market`.
    let mut drawn: Vec<Shares> = vec![Shares::new(); market.len()];
    let mut idling: Vec<Shares> = vec![Shares::new(); free.len()];
    let mut named: BTreeMap<String, Shares> = BTreeMap::new();

    for workplace in &appointed {
        let Some(skill) = &workplace.skill else { return Err(error(format!("the appointed post {} asks no skill", workplace.id))) };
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
    let mut open: Vec<i64> = Vec::new();
    for workplace in &market {
        let Some(limit) = left.get_mut(workplace.kind.as_str()) else {
            return Err(error(format!("{} ({}) has no rule in the staffing plan", workplace.id, workplace.kind)));
        };
        let posts = limit.map_or(workplace.need, |left| workplace.need.min(left));
        if let Some(left) = limit {
            *left -= posts;
        }
        open.push(posts);
    }

    // Box after box; in a box each type hires one worker in turn, from the lowest house that can fill the post: the residents of a higher
    // one stay free for the posts only they can fill.
    let boxes: BTreeSet<i64> = plan.iter().chain(free.iter().map(|free| &free.rule)).map(|rule| rule.priority).collect();
    for priority in boxes {
        let mut hiring = Vec::new();
        for rule in plan.iter().filter(|rule| rule.priority == priority) {
            let mut posts = VecDeque::new();
            let mut houses = BTreeMap::new();
            for (crew, workplace) in market.iter().enumerate().filter(|(_, workplace)| workplace.kind == rule.kind) {
                let Some(skill) = &workplace.skill else { return Err(error(format!("{} asks no skill", workplace.id))) };
                if !houses.contains_key(skill) {
                    let mut able = qualifying(skill, workplace.level)?;
                    able.sort_by_key(|&index| sources[index].1.level);
                    houses.insert(skill.clone(), VecDeque::from(able));
                }
                posts.push_back((crew, open[crew]));
            }
            hiring.push(Hires::Posts(Hiring { posts, houses }));
        }
        for (at, FreeRule { group, rule, activity }) in free.iter().enumerate().filter(|(_, free)| free.rule.priority == priority) {
            let mut able = Vec::new();
            // Those on a journey already count among the explorers the player asked for.
            let mut away = 0;
            for (index, (_, house)) in sources.iter().enumerate() {
                if catalog.definition(&house.kind)?["residentialGroup"] == group.as_str() {
                    // The rich neither gather nor build.
                    if !house.wealthy {
                        able.push(index);
                    }
                    away += i64::from(activity == "explore" && house.expedition.is_some());
                }
            }
            able.sort_by_key(|&index| sources[index].1.level);
            hiring.push(Hires::Free { at, left: rule.limit.map(|limit| (limit - away).max(0)), houses: able.into() });
        }
        while !hiring.is_empty() {
            hiring.retain_mut(|hires| {
                let kind = match hires {
                    Hires::Posts(kind) => kind,
                    Hires::Free { at, left, houses } => {
                        while houses.front().is_some_and(|&index| pool[index] <= 0) {
                            houses.pop_front();
                        }
                        if *left == Some(0) {
                            return false;
                        }
                        let Some(index) = houses.pop_front() else { return false };
                        houses.push_back(index);
                        *left = left.map(|left| left - 1);
                        pool[index] -= 1;
                        *idling[*at].entry(sources[index].0.clone()).or_default() += 1;
                        return true;
                    }
                };
                while let Some((crew, left)) = kind.posts.front_mut() {
                    let workplace = &market[*crew];
                    let houses = workplace.skill.as_ref().and_then(|skill| kind.houses.get_mut(skill)).expect("read with the posts");
                    while houses.front().is_some_and(|&index| pool[index] <= 0) {
                        houses.pop_front();
                    }
                    if let (true, Some(&index)) = (*left > 0, houses.front()) {
                        *left -= 1;
                        pool[index] -= 1;
                        *workers.entry(workplace.id.clone()).or_default() += 1;
                        *drawn[*crew].entry(sources[index].0.clone()).or_default() += 1;
                        return true;
                    }
                    // Filled, or nobody is left who has the trade.
                    kind.posts.pop_front();
                }
                false
            });
        }
    }

    // Whoever gathers or builds of his free time is out of work all the same.
    for doing in &idling {
        for (index, (id, _)) in sources.iter().enumerate() {
            pool[index] += doing.get(id).copied().unwrap_or(0);
        }
    }

    // The skills in the catalog's order, as the plan has the types.
    let mut skills: Vec<String> = Vec::new();
    for rule in plan {
        let asked = skills_asked_by(catalog, &rule.kind)?;
        if asked.is_empty() {
            return Err(error(format!("{} is in the staffing plan and asks no skill", rule.kind)));
        }
        for skill in asked {
            if !skills.contains(&skill) {
                skills.push(skill);
            }
        }
    }
    let mut labour_market = Vec::new();
    for skill in skills {
        let mut levels = Vec::new();
        for workplace in market.iter().filter(|workplace| workplace.skill.as_ref() == Some(&skill)) {
            if !levels.contains(&workplace.level) {
                levels.push(workplace.level);
            }
        }
        for level in levels {
            let at_level = || market.iter().enumerate().filter(|(_, crew)| crew.skill.as_ref() == Some(&skill) && crew.level == level).map(|(at, _)| at);
            let jobs: i64 = at_level().map(|crew| open[crew]).sum();
            // Every post of the skill is closed: there is no market to read.
            if jobs == 0 {
                continue;
            }
            let filled: i64 = at_level().map(|crew| drawn[crew].values().sum::<i64>()).sum();
            let idle = qualifying(&skill, level)?.iter().map(|&index| pool[index]).sum();
            labour_market.push(SkillMarket { skill: skill.clone(), level, jobs, filled, vacancies: jobs - filled, idle });
        }
    }

    // Who the workers are: in each house the fit first, then the sick, the healthiest first; the invalid hold no post.
    let mut absent: Vec<Shares> = vec![Shares::new(); market.len()];
    // The free activities each house does, the sick at home.
    let mut doing: BTreeMap<String, BTreeMap<String, i64>> = sources
        .iter()
        .map(|(id, _)| (id.clone(), free.iter().map(|free| (free.activity.clone(), 0)).collect()))
        .collect();
    for (free, by_house) in free.iter().zip(&idling) {
        for (house, count) in by_house {
            *doing.get_mut(house).expect("a house").get_mut(&free.activity).expect("an activity") += count;
        }
    }
    for (house_id, residents) in citizens.iter_mut() {
        let house = sources.iter().find(|(id, _)| id == house_id);
        let Some((_, house)) = house else {
            residents.iter_mut().for_each(|citizen| citizen.workplace_id = None);
            continue;
        };
        let category = catalog.category_of(&house.kind)?.expect("a house");
        let sick = |citizen: &Citizen| citizen.health < sick_below || citizen.mental_health < sick_below;
        let mut order: Vec<usize> =
            (0..residents.len()).filter(|&index| !is_away(house, &residents[index]) && !is_invalid(category, &residents[index], invalid_after)).collect();
        order.sort_by(|&a, &b| {
            let (first, second) = (&residents[a], &residents[b]);
            sick(first)
                .cmp(&sick(second))
                .then_with(|| second.health.min(second.mental_health).total_cmp(&first.health.min(first.mental_health)))
                .then(a.cmp(&b))
        });
        let shares: Vec<(usize, i64)> = drawn.iter().enumerate().filter_map(|(crew, from)| Some((crew, *from.get(house_id)?))).collect();
        let idle_shares: Vec<(usize, i64)> = idling.iter().enumerate().filter_map(|(at, from)| Some((at, *from.get(house_id)?))).collect();
        let wanted: i64 = shares.iter().chain(&idle_shares).map(|(_, count)| count).sum();
        if wanted > order.len() as i64 {
            return Err(error(format!("{wanted} residents are to be hired from {house_id}, which has only {} who can work", order.len())));
        }
        residents.iter_mut().for_each(|citizen| citizen.workplace_id = None);
        let mut next = order.into_iter();
        for (crew, count) in shares {
            for index in next.by_ref().take(count as usize) {
                if sick(&residents[index]) {
                    *absent[crew].entry(house_id.clone()).or_default() += 1;
                }
                residents[index].workplace_id = Some(market[crew].id.clone());
            }
        }
        for (at, count) in idle_shares {
            let away = next.by_ref().take(count as usize).filter(|&index| sick(&residents[index])).count() as i64;
            *doing.get_mut(house_id).expect("a house").get_mut(&free[at].activity).expect("an activity") -= away;
        }
    }

    let mut staffs: BTreeMap<String, DepotStaff> = BTreeMap::new();
    let mut hired: BTreeMap<String, (Shares, Shares)> = BTreeMap::new();
    for ((workplace, from), away) in market.iter().zip(drawn).zip(absent) {
        let (all, sick) = hired.entry(workplace.id.clone()).or_default();
        for (total, part) in [(all, &from), (sick, &away)] {
            for (house, count) in part {
                *total.entry(house.clone()).or_default() += count;
            }
        }
        if let Some(depot) = plans.get(&workplace.id) {
            let staff = staffs
                .entry(workplace.id.clone())
                .or_insert_with(|| DepotStaff { crews: Vec::new(), floor: depot.floor.clone(), level: depot.level });
            let skill = workplace.skill.clone().unwrap_or_default();
            staff.crews.push(Crew { organiser: workplace.organiser, skill, posts: workplace.need, sources: from, absent: away });
        }
    }
    for (id, (staff, posts)) in deserted {
        let building = world.buildings.get_mut(&id).expect("a workplace");
        (building.depot, building.worker_need) = (Some(staff), Some(posts));
    }
    for (id, activities) in doing {
        world.buildings.get_mut(&id).expect("a house").free_time = Some(activities);
    }
    for (id, posts) in opened {
        world.buildings.get_mut(&id).expect("a workplace").worker_need = Some(posts);
    }
    for id in reset {
        let building = world.buildings.get_mut(&id).expect("a workplace");
        let count = workers.get(&id).copied().unwrap_or(0);
        building.workers = Some(count);
        (building.worker_sources, building.absent_sources) = hired.remove(&id).unwrap_or_default();
        if let Some(staff) = staffs.remove(&id) {
            building.worker_need = Some(staff.crews.iter().map(|crew| crew.posts).sum());
            building.depot = Some(staff);
        }
        building.appointed_from = named.remove(&id).unwrap_or_default();
    }
    Ok(Distribution { available_workers, labour_market })
}
