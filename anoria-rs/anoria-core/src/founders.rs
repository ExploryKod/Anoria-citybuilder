//! The founders of the hamlet: who does what among them, derived from how many they are and from the player's plan (`FounderPostPolicy.js`), and what hunger (`meals.rs`)
//! leaves of their work.

use std::collections::{BTreeMap, BTreeSet};

use crate::employment::StaffingRule;
use crate::meals::work_percent;
use crate::price::{PriceCatalog, PriceError};
use crate::world::World;

/// The founders' social category.
const FOUNDERS_GROUP: &str = "administrators";

/// Box after box (1 first); in a box each post takes one founder in turn, up to its open posts. `away`: those on a journey, who hold the `explorer` post until they are back.
pub fn founders_by_post<'a>(founders: i64, plan: &'a [StaffingRule], explorer: &str, away: i64) -> BTreeMap<&'a str, i64> {
    let mut at: BTreeMap<&str, i64> = plan.iter().map(|rule| (rule.kind.as_str(), if rule.kind == explorer { away } else { 0 })).collect();
    let mut left = (founders - away).max(0);
    let boxes: BTreeSet<i64> = plan.iter().map(|rule| rule.priority).collect();
    for priority in boxes {
        let mut open: Vec<&StaffingRule> = plan.iter().filter(|rule| rule.priority == priority).collect();
        while left > 0 && !open.is_empty() {
            open.retain(|rule| rule.limit.is_none_or(|limit| at[rule.kind.as_str()] < limit));
            for rule in &open {
                if left == 0 {
                    break;
                }
                *at.entry(rule.kind.as_str()).or_default() += 1;
                left -= 1;
            }
        }
    }
    at
}

/// The name the catalog gives a post.
fn post_of<'c>(catalog: &'c PriceCatalog, name: &str) -> Result<&'c str, PriceError> {
    catalog.figure("founderPosts", name)?.as_str().ok_or_else(|| PriceError::new(format!("{name} is no name of a post")))
}

/// How many founders are on an explorer's journey.
fn founders_away(catalog: &PriceCatalog, world: &World) -> Result<i64, PriceError> {
    let mut away = 0;
    for building in world.buildings.values().filter(|building| building.expedition.is_some()) {
        away += i64::from(catalog.definition(&building.kind)?["residentialGroup"] == FOUNDERS_GROUP);
    }
    Ok(away)
}

/// The founders at the post the catalog names: the residents of the founders' house are shared out, less those named to the central bank.
fn founders_at(catalog: &PriceCatalog, world: &World, plan: &[StaffingRule], name: &str) -> Result<i64, PriceError> {
    let post = post_of(catalog, name)?;
    let mut founders = 0;
    for building in world.buildings.values() {
        if catalog.definition(&building.kind)?["residentialGroup"] == FOUNDERS_GROUP {
            founders += building.inhabitants;
        }
        founders -= building.appointed_from.values().sum::<i64>();
    }
    let at = founders_by_post(founders.max(0), plan, post_of(catalog, "EXPLORER_POST")?, founders_away(catalog, world)?);
    at.get(post).copied().ok_or_else(|| PriceError::new(format!("the founders' plan has no rule for \"{post}\"")))
}

/// The founders who hold a public office, whom the hamlet pays: the tax collectors and those named to the central bank.
pub fn founders_in_office(catalog: &PriceCatalog, world: &World, plan: &[StaffingRule]) -> Result<i64, PriceError> {
    let named: i64 = world.buildings.values().flat_map(|building| building.appointed_from.values()).sum();
    Ok(named + founders_at(catalog, world, plan, "TAX_COLLECTOR_POST")?)
}

/// The founders at the foragers' post.
pub fn foragers_among_founders(catalog: &PriceCatalog, world: &World, plan: &[StaffingRule]) -> Result<i64, PriceError> {
    founders_at(catalog, world, plan, "FORAGER_POST")
}

/// The founders ready to leave for an explorer's journey, those already away left out.
pub fn explorers_among_founders(catalog: &PriceCatalog, world: &World, plan: &[StaffingRule]) -> Result<i64, PriceError> {
    Ok(founders_at(catalog, world, plan, "EXPLORER_POST")? - founders_away(catalog, world)?)
}

/// What hunger leaves of the founders' work, on average and in percent.
pub fn founders_work_percent(catalog: &PriceCatalog, world: &World) -> Result<i64, PriceError> {
    for building in world.buildings.values() {
        if catalog.definition(&building.kind)?["residentialGroup"] == FOUNDERS_GROUP {
            return work_percent(catalog, building.meal_table.as_ref());
        }
    }
    work_percent(catalog, None)
}

/// The people who build without being paid (`FreeTimePolicy.js`): the founders at that post and the citizens who do it of their free time, with what hunger leaves of their strength.
pub fn amateur_builders(catalog: &PriceCatalog, world: &World, plan: &[StaffingRule]) -> Result<(i64, i64), PriceError> {
    let mut builders = founders_at(catalog, world, plan, "BUILDER_POST")?;
    let mut strength = builders * founders_work_percent(catalog, world)?;
    for house in world.buildings.values() {
        let count = house.free_time.as_ref().and_then(|doing| doing.get("build")).copied().unwrap_or(0);
        if count > 0 {
            builders += count;
            strength += count * work_percent(catalog, house.meal_table.as_ref())?;
        }
    }
    Ok((builders, if builders == 0 { 100 } else { strength / builders }))
}

/// The share of the taxes the founders levy, in percent: nothing without a collector, less when they are hungry.
pub fn taxes_levied(catalog: &PriceCatalog, world: &World, plan: &[StaffingRule]) -> Result<i64, PriceError> {
    if founders_at(catalog, world, plan, "TAX_COLLECTOR_POST")? < 1 {
        return Ok(0);
    }
    founders_work_percent(catalog, world)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_founders_fill_the_boxes_in_order_and_in_turn() {
        let rule = |kind: &str, priority, limit| StaffingRule { kind: kind.to_owned(), priority, limit };
        let with_away = |plan: &[StaffingRule], away| founders_by_post(6, plan, "c", away).into_values().collect::<Vec<_>>();
        let shared = |plan: &[StaffingRule]| with_away(plan, 0);
        // The one on a journey holds the explorers' only post: nobody else is asked to leave.
        assert_eq!(with_away(&[rule("a", 1, None), rule("b", 3, None), rule("c", 1, Some(1))], 1), [5, 0, 1]);
        assert_eq!(shared(&[rule("a", 1, None), rule("b", 3, None), rule("c", 3, None)]), [6, 0, 0]);
        assert_eq!(shared(&[rule("a", 2, None), rule("b", 3, None), rule("c", 1, Some(1))]), [5, 0, 1]);
        assert_eq!(shared(&[rule("a", 1, None), rule("b", 1, None), rule("c", 1, Some(1))]), [3, 2, 1]);
        assert_eq!(shared(&[rule("a", 1, Some(1)), rule("b", 1, Some(0)), rule("c", 2, Some(1))]), [1, 0, 1]);
    }
}
