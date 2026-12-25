//! The founders of the hamlet: who does what among them, derived from how many they are and from the player's plan (`FounderPostPolicy.js`), and their day: what they
//! gather, the meal they eat and what hunger leaves of their work (`FounderHungerPolicy.js`, `FeedFounders.js`).

use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::employment::StaffingRule;
use crate::links::{entries, goods};
use crate::people::Citizens;
use crate::price::{PriceCatalog, PriceError};
use crate::world::{FoundersTable, Outcome, World, amount_of, distance, take};

/// The founders' social category.
const FOUNDERS_GROUP: &str = "administrators";

/// Box after box (1 first); in a box each post takes one founder in turn, up to its open posts.
pub fn founders_by_post(founders: i64, plan: &[StaffingRule]) -> BTreeMap<&str, i64> {
    let mut at: BTreeMap<&str, i64> = plan.iter().map(|rule| (rule.kind.as_str(), 0)).collect();
    let mut left = founders;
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

/// The founders at the post the catalog names: the residents of the founders' house are shared out, less those named to the central bank.
fn founders_at(catalog: &PriceCatalog, world: &World, plan: &[StaffingRule], name: &str) -> Result<i64, PriceError> {
    let post = catalog.figure("founderPosts", name)?;
    let post = post.as_str().ok_or_else(|| PriceError::new(format!("{name} is no name of a post")))?;
    let mut founders = 0;
    for building in world.buildings.values() {
        if catalog.definition(&building.kind)?["residentialGroup"] == FOUNDERS_GROUP {
            founders += building.inhabitants;
        }
        founders -= building.appointed_from.values().sum::<i64>();
    }
    let at = founders_by_post(founders.max(0), plan);
    at.get(post).copied().ok_or_else(|| PriceError::new(format!("the founders' plan has no rule for \"{post}\"")))
}

/// The share of the taxes the founders levy, in percent: nothing without a collector, less when they are hungry.
pub fn taxes_levied(catalog: &PriceCatalog, world: &World, plan: &[StaffingRule]) -> Result<i64, PriceError> {
    if founders_at(catalog, world, plan, "TAX_COLLECTOR_POST")? < 1 {
        return Ok(0);
    }
    let table = world.buildings.values().find_map(|building| building.founders_table.as_ref());
    HungerFigures::of(catalog)?.work_percent(table)
}

/// The figures of `FounderHungerCatalog.js`.
struct HungerFigures<'a> {
    portions_per_meal: i64,
    forager_daily: i64,
    range: i64,
    reserve_months: i64,
    starvation_days: i64,
    days_a_meal_erases: i64,
    stages: &'a [Value],
}

impl<'a> HungerFigures<'a> {
    fn of(catalog: &'a PriceCatalog) -> Result<Self, PriceError> {
        let whole = |name: &str| {
            catalog.figure("founderHunger", name)?.as_i64().ok_or_else(|| PriceError::new(format!("founderHunger.{name} is no whole number")))
        };
        Ok(Self {
            portions_per_meal: whole("PORTIONS_PER_MEAL")?,
            forager_daily: whole("FORAGER_DAILY_PORTIONS")?,
            range: whole("FORAGING_RANGE")?,
            reserve_months: whole("RESERVE_MONTHS")?,
            starvation_days: whole("STARVATION_DAYS")?,
            days_a_meal_erases: whole("DAYS_A_MEAL_ERASES")?,
            stages: catalog
                .figure("founderHunger", "HUNGER_STAGES")?
                .as_array()
                .ok_or_else(|| PriceError::new("the stages of hunger are no list".to_owned()))?,
        })
    }

    /// Where these days without a meal stand among the stages, and what is left of the work there.
    fn stage(&self, days: i64) -> Result<(usize, i64), PriceError> {
        let at = self.stages.iter().rposition(|stage| stage["fromDays"].as_i64().is_some_and(|from| days >= from));
        let at = at.ok_or_else(|| PriceError::new(format!("no stage of hunger for {days} days")))?;
        let work = self.stages[at]["workPercent"].as_i64().ok_or_else(|| PriceError::new("a stage of hunger has no workPercent".to_owned()))?;
        Ok((at, work))
    }

    /// What hunger leaves of the founders' work, on average.
    fn work_percent(&self, table: Option<&FoundersTable>) -> Result<i64, PriceError> {
        let Some(table) = table.filter(|table| !table.hunger.is_empty()) else { return Ok(100) };
        let mut sum = 0;
        for days in table.hunger.values() {
            sum += self.stage(*days)?.1;
        }
        Ok(sum / table.hunger.len() as i64)
    }
}

/// What a day of the founders is given.
pub struct Meals<'a> {
    /// In reach and in season, in the city.
    pub wild_baskets: i64,
    pub market_baskets: i64,
    pub foragers: i64,
    /// A basket feeds one person for a month: the days of a month.
    pub meals_per_basket: i64,
    pub can_die: bool,
    /// In their house's order.
    pub founders: &'a [String],
}

/// The foragers bring food back, then each founder eats a meal, the hungriest first. Returns their table, the baskets taken from nature and those from the market's.
fn founders_day(figures: &HungerFigures, table: Option<&FoundersTable>, day: &Meals) -> Result<(FoundersTable, i64, i64), PriceError> {
    let before = table.cloned().unwrap_or_default();
    let meal = figures.portions_per_meal;
    let basket = day.meals_per_basket * meal;
    let able = figures.forager_daily * day.foragers * figures.work_percent(table)? / 100;
    let room = (figures.reserve_months * basket * day.founders.len() as i64 - before.reserve).max(0);
    let wanted = able.min(room);
    let missing = (wanted - before.on_the_way).max(0);
    let gathered = day.wild_baskets.min((missing + basket - 1) / basket);
    let brought = wanted.min(before.on_the_way + gathered * basket);

    let mut reserve = before.reserve + brought;
    let (mut market_meals, mut opened) = (before.market_meals, 0);
    // A founder who has just arrived has missed no meal.
    let days: Vec<i64> = day.founders.iter().map(|id| before.hunger.get(id).copied().unwrap_or(0)).collect();
    let mut order: Vec<usize> = (0..days.len()).collect();
    order.sort_by_key(|&at| (Reverse(days[at]), at));
    let mut hunger = BTreeMap::new();
    for at in order {
        let dead = day.can_die && days[at] >= figures.starvation_days;
        if !dead && reserve < meal && market_meals == 0 && opened < day.market_baskets {
            opened += 1;
            market_meals = day.meals_per_basket;
        }
        let next = if dead {
            days[at]
        } else if reserve >= meal {
            reserve -= meal;
            (days[at] - figures.days_a_meal_erases).max(0)
        } else if market_meals > 0 {
            market_meals -= 1;
            (days[at] - figures.days_a_meal_erases).max(0)
        } else {
            (days[at] + 1).min(figures.starvation_days)
        };
        hunger.insert(day.founders[at].clone(), next);
    }
    let on_the_way = before.on_the_way + gathered * basket - brought;
    Ok((FoundersTable { reserve, on_the_way, market_meals, brought, hunger }, gathered, opened))
}

/// What a day is fed under.
pub struct FoundersDay<'a> {
    pub plan: &'a [StaffingRule],
    /// The calendar's id of the season (`WildFoodCatalog.js` names it so).
    pub season: &'a str,
    pub month_index: i64,
    pub days_per_month: i64,
    pub can_die: bool,
}

/// The founders gather around their camp and eat a meal. A hamlet without their house has nothing to do.
pub fn feed_founders(catalog: &PriceCatalog, world: &mut World, citizens: &Citizens, day: &FoundersDay) -> Result<(), PriceError> {
    let mut house = None;
    for (id, building) in &world.buildings {
        if let Some(need) = entries(catalog, &building.kind, "consumer")?.into_iter().find(|need| need["mealByMeal"] == true) {
            house = Some((id.clone(), need));
            break;
        }
    }
    let Some((house_id, need)) = house else { return Ok(()) };
    let figures = HungerFigures::of(catalog)?;
    let camp = &world.buildings[&house_id];

    let mut in_season = Vec::new();
    let foods = catalog.figure("wildFoods", "WILD_FOODS")?;
    for (kind, food) in foods.as_object().ok_or_else(|| PriceError::new("the wild foods are no table".to_owned()))? {
        let seasons = food["gatheredIn"].as_array().ok_or_else(|| PriceError::new(format!("\"{kind}\" says no season to gather it in")))?;
        if seasons.iter().any(|season| season == day.season) {
            in_season.push(kind.as_str());
        }
    }
    let mut sources = Vec::new();
    for (id, piece) in &world.buildings {
        let away = distance(camp, piece);
        if away > figures.range {
            continue;
        }
        for kind in &in_season {
            let held = amount_of(&piece.stocks, kind);
            if held > 0 && catalog.holds_deposit(&piece.kind, kind)? {
                sources.push((away, piece.y, piece.x, id.clone(), *kind, held));
            }
        }
    }
    sources.sort();

    let categories = goods(need);
    let founders: Vec<String> = citizens.get(&house_id).into_iter().flatten().map(|citizen| citizen.id.clone()).collect();
    let meals = Meals {
        wild_baskets: sources.iter().map(|source| source.5).sum(),
        market_baskets: categories.iter().map(|good| amount_of(&camp.stocks, good)).sum(),
        foragers: founders_at(catalog, world, day.plan, "FORAGER_POST")?,
        meals_per_basket: day.days_per_month,
        can_die: day.can_die,
        founders: &founders,
    };
    let (table, mut gathered, opened) = founders_day(&figures, camp.founders_table.as_ref(), &meals)?;

    for (.., id, kind, held) in sources {
        let taken = gathered.min(held);
        if taken == 0 {
            break;
        }
        *world.buildings.get_mut(&id).expect("a piece in reach").stocks.entry(kind.to_owned()).or_default() -= taken;
        gathered -= taken;
    }

    let total_key = need["totalKey"].as_str().ok_or_else(|| PriceError::new("the founders' diet names no totalKey".to_owned()))?;
    let field = need["outcomeField"].as_str().ok_or_else(|| PriceError::new("the founders' diet names no outcomeField".to_owned()))?;
    let camp = world.buildings.get_mut(&house_id).expect("the founders' house");
    let mut left = opened;
    let mut taken_by_category = BTreeMap::new();
    let mut categories_taken = Vec::new();
    for good in &categories {
        let taken = amount_of(&camp.stocks, good).min(left);
        if taken > 0 {
            take(&mut camp.stocks, good, taken, &categories, total_key);
            left -= taken;
            categories_taken.push((*good).to_owned());
            taken_by_category.insert((*good).to_owned(), taken);
        }
    }
    let mut total_unfed = 0;
    for days in table.hunger.values() {
        total_unfed += i64::from(figures.stage(*days)?.0 > 0);
    }
    let count = table.hunger.len() as i64;
    let outcome = Outcome { month: day.month_index, demand: count as f64, taken: count - total_unfed, total_unfed, categories_taken, taken_by_category };
    camp.outcomes.insert(field.to_owned(), outcome);
    camp.founders_table = Some(table);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hungry_founders_gather_less_and_the_hungriest_eats_first() {
        let stages = serde_json::json!([{ "fromDays": 0, "workPercent": 100 }, { "fromDays": 3, "workPercent": 50 }, { "fromDays": 15, "workPercent": 25 }]);
        let figures = HungerFigures {
            portions_per_meal: 100,
            forager_daily: 440,
            range: 12,
            reserve_months: 4,
            starvation_days: 30,
            days_a_meal_erases: 3,
            stages: stages.as_array().expect("stages"),
        };
        let founders = ["a", "b", "c"].map(str::to_owned);
        let day = |foragers, wild_baskets, market_baskets| Meals { wild_baskets, market_baskets, foragers, meals_per_basket: 5, can_die: true, founders: &founders };
        let table = |hunger: [i64; 3]| FoundersTable { hunger: founders.iter().cloned().zip(hunger).collect(), ..FoundersTable::default() };
        let hunger = |table: &FoundersTable| table.hunger.values().copied().collect::<Vec<_>>();

        // The same cases as tests/shared/population/founderHunger.test.js.
        let (fed, gathered, _) = founders_day(&figures, None, &day(1, 9, 0)).expect("a day");
        assert_eq!((fed.brought, fed.reserve, fed.on_the_way, gathered), (440, 140, 60, 1));
        let (starving, ..) = founders_day(&figures, Some(&table([15, 16, 20])), &day(1, 9, 0)).expect("a day");
        assert_eq!((starving.brought, hunger(&starving)), (110, vec![16, 17, 17]));
        let (at_market, _, opened) = founders_day(&figures, Some(&table([3, 0, 0])), &day(0, 9, 1)).expect("a day");
        assert_eq!((opened, at_market.market_meals, hunger(&at_market)), (1, 2, vec![0, 0, 0]));
        let (dying, ..) = founders_day(&figures, Some(&table([29, 30, 4])), &day(0, 0, 0)).expect("a day");
        assert_eq!(hunger(&dying), [30, 30, 5]);
    }

    #[test]
    fn the_founders_fill_the_boxes_in_order_and_in_turn() {
        let rule = |kind: &str, priority, limit| StaffingRule { kind: kind.to_owned(), priority, limit };
        let shared = |plan: &[StaffingRule]| founders_by_post(6, plan).into_values().collect::<Vec<_>>();
        assert_eq!(shared(&[rule("a", 1, None), rule("b", 3, None), rule("c", 3, None)]), [6, 0, 0]);
        assert_eq!(shared(&[rule("a", 2, None), rule("b", 3, None), rule("c", 1, Some(1))]), [5, 0, 1]);
        assert_eq!(shared(&[rule("a", 1, None), rule("b", 1, None), rule("c", 1, Some(1))]), [3, 2, 1]);
        assert_eq!(shared(&[rule("a", 1, Some(1)), rule("b", 1, Some(0)), rule("c", 2, Some(1))]), [1, 0, 1]);
    }
}
