//! The construction companies (`BuildersYard`): the posts they open each day (`DepotStaffingPolicy.js`) and their staff, crew by crew, because its trades are not paid the same.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::price::{PriceCatalog, PriceError};
use crate::world::Building;

pub type Shares = BTreeMap<String, i64>;

/// The workers of one trade in a construction company, as the game keeps them (`employees.crews`).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Crew {
    /// The organisers' crew, or one of builders.
    pub organiser: bool,
    pub skill: String,
    pub posts: i64,
    pub sources: Shares,
    /// Those of them who are sick.
    pub absent: Shares,
}

impl Crew {
    pub fn hired(&self) -> i64 {
        self.sources.values().sum()
    }

    pub fn present(&self) -> i64 {
        self.hired() - self.absent.values().sum::<i64>()
    }

    pub fn role(&self) -> &'static str {
        if self.organiser { "organiser" } else { "builder" }
    }
}

/// What the row of a construction company keeps of its staff.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct DepotStaff {
    pub crews: Vec<Crew>,
    /// The builders' posts it keeps until the month is paid, by trade.
    pub floor: Shares,
    pub level: i64,
}

/// What a site that is not finished asks for.
#[derive(Debug, Clone, PartialEq)]
pub struct SiteDemand {
    pub skills: Vec<String>,
    pub max_builders: i64,
}

fn wrong(what: impl std::fmt::Display) -> PriceError {
    PriceError::new(format!("[depots] {what}"))
}

struct Level {
    level: i64,
    organiser_skill: String,
    builder_skills: Vec<String>,
}

/// The figures of `employment.siteCrews`.
pub struct CrewFacts {
    levels: Vec<Level>,
    max_builders: i64,
    organisers: i64,
    /// Those who stay when there is no site.
    keepers: i64,
    pub yard_goods: Shares,
    pub units_per_organiser: i64,
}

impl CrewFacts {
    /// `None` for a building that is no construction company.
    pub fn of(catalog: &PriceCatalog, kind: &str) -> Result<Option<Self>, PriceError> {
        let employment = &catalog.definition(kind)?["employment"];
        let facts = &employment["siteCrews"];
        if facts.is_null() {
            return Ok(None);
        }
        let whole = |value: &Value, what: &str| value.as_i64().ok_or_else(|| wrong(format!("\"{kind}\" gives no {what}")));
        let text = |value: &Value, what: &str| value.as_str().map(str::to_owned).ok_or_else(|| wrong(format!("\"{kind}\" gives no {what}")));
        let levels = facts["levels"].as_array().ok_or_else(|| wrong(format!("\"{kind}\" gives no levels")))?;
        let levels = levels
            .iter()
            .map(|level| {
                let trades = level["builderSkills"].as_array().ok_or_else(|| wrong(format!("\"{kind}\" gives no builderSkills")))?;
                Ok(Level {
                    level: whole(&level["level"], "level")?,
                    organiser_skill: text(&level["organiserSkill"], "organiserSkill")?,
                    builder_skills: trades.iter().map(|trade| text(trade, "trade")).collect::<Result<_, _>>()?,
                })
            })
            .collect::<Result<Vec<_>, PriceError>>()?;
        let goods = facts["yardGoods"].as_object().ok_or_else(|| wrong(format!("\"{kind}\" gives no yardGoods")))?;
        Ok(Some(Self {
            levels,
            max_builders: whole(&facts["maxBuildersPerSkill"], "maxBuildersPerSkill")?,
            organisers: whole(&employment["workerNeed"], "workerNeed")?,
            keepers: whole(&employment["permanentPosts"], "permanentPosts")?,
            yard_goods: goods.iter().map(|(good, units)| Ok((good.clone(), whole(units, good)?))).collect::<Result<_, PriceError>>()?,
            units_per_organiser: whole(&facts["unitsPerOrganiser"], "unitsPerOrganiser")?,
        }))
    }

    /// The trades it can hire, in the catalog's order.
    fn trades(&self) -> Vec<&str> {
        distinct(self.levels.iter().flat_map(|level| level.builder_skills.iter()).map(String::as_str))
    }

    /// The staff of a new one, or of one no road reaches, and its posts.
    pub fn nobody(&self) -> (DepotStaff, i64) {
        (DepotStaff { level: self.levels[0].level, ..DepotStaff::default() }, self.organisers)
    }
}

fn distinct<'a>(names: impl Iterator<Item = &'a str>) -> Vec<&'a str> {
    let mut seen = BTreeSet::new();
    names.filter(|name| seen.insert(*name)).collect()
}

/// Every skill a workplace asks for: one, or the trades of a construction company.
pub fn skills_asked_by(catalog: &PriceCatalog, kind: &str) -> Result<Vec<String>, PriceError> {
    let Some(skill) = catalog.definition(kind)?["employment"]["requiredSkill"].as_str() else { return Ok(Vec::new()) };
    let facts = CrewFacts::of(catalog, kind)?;
    let levels = facts.iter().flat_map(|facts| &facts.levels);
    let trades = levels.flat_map(|level| std::iter::once(&level.organiser_skill).chain(&level.builder_skills)).map(String::as_str);
    Ok(distinct(std::iter::once(skill).chain(trades)).into_iter().map(str::to_owned).collect())
}

pub struct DepotPlan {
    pub level: i64,
    pub posts: Vec<DepotPost>,
    pub floor: Shares,
}

pub struct DepotPost {
    pub organiser: bool,
    pub skill: String,
    pub need: i64,
}

/// The posts of the construction companies a road reaches, given by id: the organisers' (fewer when there is no site), the builders' as many as the sites can take, shared equally between the
/// companies that have an organiser. The builders' posts come down only once the month is paid.
pub fn depot_plans(
    catalog: &PriceCatalog,
    depots: &BTreeMap<&str, &Building>,
    sites: &[SiteDemand],
    is_held: impl Fn(&str) -> Result<bool, PriceError>,
    month_opens: bool,
) -> Result<BTreeMap<String, DepotPlan>, PriceError> {
    struct Known {
        id: String,
        facts: CrewFacts,
        level: usize,
        organised: bool,
        floor: Shares,
    }
    let mut known = Vec::new();
    for (id, building) in depots {
        let facts = CrewFacts::of(catalog, &building.kind)?.ok_or_else(|| wrong(format!("{id} is no construction company")))?;
        let staff = building.depot.as_ref().ok_or_else(|| wrong(format!("{id} is a construction company without crews")))?;
        let mut level = 0;
        for (index, candidate) in facts.levels.iter().enumerate().skip(1) {
            if is_held(&candidate.organiser_skill)? {
                level = index;
            }
        }
        let organised = staff.crews.iter().any(|crew| crew.organiser && crew.hired() > 0);
        known.push(Known { id: (*id).to_owned(), facts, level, organised, floor: staff.floor.clone() });
    }
    let sharing = |skill: &str| -> Vec<&str> {
        let builds = |depot: &&Known| depot.organised && depot.facts.levels[depot.level].builder_skills.iter().any(|trade| trade == skill);
        known.iter().filter(builds).map(|depot| depot.id.as_str()).collect()
    };
    let mut wanted: BTreeMap<&str, i64> = BTreeMap::new();
    for site in sites {
        if let Some(skill) = site.skills.iter().find(|skill| !sharing(skill).is_empty()) {
            *wanted.entry(skill).or_default() += site.max_builders;
        }
    }

    let mut plans = BTreeMap::new();
    for depot in &known {
        let level = &depot.facts.levels[depot.level];
        let mut posts = vec![DepotPost { organiser: true, skill: level.organiser_skill.clone(), need: if sites.is_empty() { depot.facts.keepers } else { depot.facts.organisers } }];
        let mut floor = Shares::new();
        for skill in depot.facts.trades() {
            let companies = sharing(skill);
            let all = wanted.get(skill).copied().unwrap_or(0);
            let share = companies.iter().position(|id| *id == depot.id).map_or(0, |rank| {
                let count = companies.len() as i64;
                (all / count + i64::from((rank as i64) < all % count)).min(depot.facts.max_builders)
            });
            let need = share.max(depot.floor.get(skill).copied().unwrap_or(0));
            if need > 0 {
                posts.push(DepotPost { organiser: false, skill: skill.to_owned(), need });
            }
            let kept = if month_opens { share } else { need };
            if kept > 0 {
                floor.insert(skill.to_owned(), kept);
            }
        }
        plans.insert(depot.id.clone(), DepotPlan { level: level.level, posts, floor });
    }
    Ok(plans)
}
