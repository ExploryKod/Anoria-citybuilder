//! A building produces into its own stock (`ProduceResource.js`): what, how much and when are all facts of its catalog entries.
//! A recipe drawing on a hub is served as any client of it (`serving.rs`).

use std::collections::BTreeMap;

use serde_json::Value;

use crate::housing::TENT_LEVEL;
use crate::money::{round_half_up, round_quotient};
use crate::posts::harvest_entry;
use crate::price::{PriceCatalog, PriceError};
use crate::serving::{self, Market};
use crate::world::{Building, Calendar, CycleState, InputsTaken, World, add, amount_of, distance, matches, take};

/// What moves a yield or gates an entry, given by the rest of the game.
#[derive(Debug, Default)]
pub struct Conditions {
    /// Multiplier of a yield, by the factor's name and the good.
    pub yield_factors: BTreeMap<(String, String), f64>,
    /// What one order takes of each deal's good: the deal is open while less than that waits in the city.
    pub deal_volumes: BTreeMap<String, i64>,
}

/// An input bought from a hub.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Purchase {
    pub buyer_id: String,
    pub hub_id: String,
    pub category: String,
    pub quantity: i64,
}

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

fn whole(value: &Value, what: &str) -> Result<i64, PriceError> {
    let number = value.as_f64().ok_or_else(|| error(format!("the catalog does not give {what}")))?;
    if number.fract() != 0.0 {
        return Err(error(format!("{what} must be a whole number, got {number}")));
    }
    Ok(number as i64)
}

fn good<'v>(value: &'v Value) -> Result<&'v str, PriceError> {
    value.as_str().ok_or_else(|| error("an entry names no good".to_owned()))
}

/// A catalog range: "Infinity" for everywhere.
fn range(value: &Value) -> Result<i64, PriceError> {
    if value == "Infinity" { Ok(i64::MAX) } else { whole(value, "a range") }
}

fn staffing(building: &Building) -> Result<(i64, i64), PriceError> {
    let need = building.worker_need.ok_or_else(|| error(format!("staffing of {}: workerNeed is missing", building.kind)))?;
    if need <= 0 {
        return Ok((need, 0));
    }
    let have = building.workers.ok_or_else(|| error(format!("staffing of {}: worker is missing", building.kind)))?;
    Ok((need, have.max(0)))
}

/// Its road need is met and it has staff.
pub fn is_operational(catalog: &PriceCatalog, building: &Building) -> Result<bool, PriceError> {
    if catalog.definition(&building.kind)?["requiresRoad"] != false && building.road_count <= 0 {
        return Ok(false);
    }
    let (need, have) = staffing(building)?;
    Ok(need <= 0 || have > 0)
}

/// The inputs a recipe can cover: nothing is taken yet.
struct Plan<'e> {
    own: Vec<(&'e str, i64)>,
    draws: Vec<(String, &'e str, i64)>,
}

struct Harvest<'a, M: Market> {
    catalog: &'a PriceCatalog,
    world: &'a mut World,
    market: &'a M,
    calendar: &'a Calendar,
    id: &'a str,
    purchases: Vec<Purchase>,
}

impl<M: Market> Harvest<'_, M> {
    fn building(&self) -> &Building {
        &self.world.buildings[self.id]
    }

    fn building_mut(&mut self) -> &mut Building {
        self.world.buildings.get_mut(self.id).expect("the producer stays in the world")
    }

    /// Where an input declared with `from` would be drawn from: the nearest working holders in range, or `None` when they cannot cover it.
    fn plan_draw<'e>(&mut self, input: &'e Value, need: i64) -> Result<Option<Vec<(String, &'e str, i64)>>, PriceError> {
        let role = good(&input["from"]["role"])?;
        let category = good(&input["category"])?;
        let reach = if input["from"]["range"].is_null() { i64::MAX } else { range(&input["from"]["range"])? };
        let building = self.building();
        let mut holders: Vec<(i64, &String)> = Vec::new();
        for (id, holder) in &self.world.buildings {
            if id != self.id
                && self.catalog.has_role(&holder.kind, role, category)?
                && distance(building, holder) <= reach
                && is_operational(self.catalog, holder)?
            {
                holders.push((distance(building, holder), id));
            }
        }
        holders.sort();
        let holders: Vec<String> = holders.into_iter().map(|(_, id)| id.clone()).collect();

        let turn = self.calendar.turn;
        if let Some(nearest) = holders.first() {
            serving::record_demand(self.world, nearest, category, self.id, turn, need, 0)?;
        }
        let mut draws = Vec::new();
        let mut left = need;
        for holder in holders {
            let amount = serving::available_to(self.catalog, self.world, self.market, &holder, category, self.id, turn)?.min(left);
            if amount <= 0 {
                continue;
            }
            draws.push((holder, category, amount));
            left -= amount;
            if left <= 0 {
                break;
            }
        }
        Ok((left <= 0).then_some(draws))
    }

    /// All or nothing: the plan of the inputs, `None` when one is missing.
    fn plan_inputs<'e>(
        &mut self,
        inputs: &[&'e Value],
        need: &dyn Fn(&Value) -> Result<i64, PriceError>,
    ) -> Result<Option<Plan<'e>>, PriceError> {
        let mut plan = Plan { own: Vec::new(), draws: Vec::new() };
        let mut missing = false;
        for input in inputs.iter().filter(|input| input["from"].is_null()) {
            let category = good(&input["category"])?;
            let needed = need(input)?;
            missing |= amount_of(&self.building().stocks, category) < needed;
            plan.own.push((category, needed));
        }
        for input in inputs.iter().filter(|input| !input["from"].is_null()) {
            if missing {
                break;
            }
            match self.plan_draw(input, need(input)?)? {
                Some(draws) => plan.draws.extend(draws),
                None => missing = true,
            }
        }
        Ok((!missing).then_some(plan))
    }

    fn take_inputs(&mut self, plan: Plan<'_>) -> Result<(), PriceError> {
        let turn = self.calendar.turn;
        for (hub_id, category, amount) in plan.draws {
            serving::take(self.catalog, self.world, self.market, &hub_id, category, self.id, amount, turn)?;
            serving::record_demand(self.world, &hub_id, category, self.id, turn, 0, amount)?;
            self.purchases.push(Purchase {
                buyer_id: self.id.to_owned(),
                hub_id: hub_id.clone(),
                category: category.to_owned(),
                quantity: amount,
            });
            let holder = self.world.buildings.get_mut(&hub_id).expect("a holder planned from the world");
            // The holder's stock is written under the aggregate its own role files the good under.
            let (categories, total_key) = self.catalog.role_shape(&holder.kind, "hub", category)?;
            take(&mut holder.stocks, category, amount, &categories, total_key);
        }
        for (category, amount) in plan.own {
            let (categories, total_key) = self.catalog.stock_shape(category, None)?;
            take(&mut self.building_mut().stocks, category, amount, &categories, total_key);
        }
        Ok(())
    }

    fn produce(&mut self, entry: &Value, category: &str, amount: i64) -> Result<(), PriceError> {
        let (categories, total_key) = self.catalog.stock_shape(category, entry["totalKey"].as_str())?;
        add(&mut self.building_mut().stocks, category, amount, &categories, total_key);
        Ok(())
    }

    /// Advances a chain of steps by what this turn allows, and credits the finished product.
    fn advance_cycle(&mut self, entry: &Value, steps: &[Value], category: &str) -> Result<(), PriceError> {
        let previous = self.building().cycle_state.get(category).cloned();
        let was = previous.unwrap_or(CycleState { index: 0, value: 0.0, opened: false });
        let mut state = was.clone();
        let was_short = self.building().shortfall.get(category).copied() == Some(true);
        let mut short = was_short;
        let mut taken = None;
        let operational = entry["requiresOperational"] == false || is_operational(self.catalog, self.building())?;

        // A step done can open the next one in the same turn, never more than one lap.
        for _ in 0..=steps.len() {
            let step = steps.get(state.index).ok_or_else(|| error(format!("the cycle of {category} has no step {}", state.index)))?;
            let open = step["when"].is_null() || matches(&step["when"], self.calendar)?;
            state.opened |= open;
            let waits = step["wait"] == true;
            let factor_of = |field: &str, none: f64| step[field].as_f64().unwrap_or(none);
            let mut advanced = false;
            if open || (waits && state.opened) {
                let inputs: Vec<&Value> = step["inputs"].as_array().into_iter().flatten().collect();
                let need = |input: &Value| whole(&input["amount"], "an input's amount");
                let plan = if operational { self.plan_inputs(&inputs, &need)? } else { None };
                if let Some(plan) = plan {
                    self.take_inputs(plan)?;
                    state.value = if state.index == 0 { factor_of("amount", 0.0) } else { state.value * factor_of("factor", 1.0) };
                    advanced = true;
                    if !inputs.is_empty() {
                        short = false;
                        let mut by_category = BTreeMap::new();
                        for input in &inputs {
                            by_category.insert(good(&input["category"])?.to_owned(), need(input)?);
                        }
                        taken =
                            Some(InputsTaken { year: self.calendar.year, month_index: self.calendar.month_index, by_category });
                    }
                } else if operational && !inputs.is_empty() {
                    short = true;
                }
            } else if state.opened && !waits {
                // The window closed with the step undone.
                let missed = factor_of("missed", 0.0);
                state.value = if state.index == 0 { factor_of("amount", 0.0) * missed } else { state.value * missed };
                advanced = true;
            }
            if !advanced {
                break;
            }
            state.index += 1;
            state.opened = false;
            if state.index >= steps.len() {
                if state.value > 0.0 {
                    for produced in entry["categories"].as_array().into_iter().flatten() {
                        self.produce(entry, good(produced)?, state.value.floor() as i64)?;
                    }
                }
                state = CycleState { index: 0, value: 0.0, opened: false };
            }
        }

        let building = self.building_mut();
        if state != was {
            building.cycle_state.insert(category.to_owned(), state);
        }
        if short != was_short {
            building.shortfall.insert(category.to_owned(), short);
        }
        if let Some(taken) = taken {
            building.inputs_taken.insert(category.to_owned(), taken);
        }
        Ok(())
    }

    /// The natural sources of a resource in range, nearest first.
    fn sources(&self, source: &Value, resource: &str) -> Result<Vec<String>, PriceError> {
        let reach = range(&source["range"])?;
        let draw = source["draw"] == true;
        let building = self.building();
        let mut found: Vec<(i64, i64, i64, &String)> = Vec::new();
        for (id, candidate) in &self.world.buildings {
            if self.catalog.holds_deposit(&candidate.kind, resource)?
                && (!draw || amount_of(&candidate.stocks, resource) > 0)
                && distance(building, candidate) <= reach
            {
                found.push((distance(building, candidate), candidate.y, candidate.x, id));
            }
        }
        found.sort();
        Ok(found.into_iter().map(|(.., id)| id.clone()).collect())
    }

    /// Takes `amount` from the nearest sources; a source with nothing left leaves the game.
    fn draw_from(&mut self, sources: &[String], resource: &str, amount: i64) {
        let mut left = amount;
        for id in sources {
            if left <= 0 {
                break;
            }
            let source = self.world.buildings.get_mut(id).expect("a source found in the world");
            let held = amount_of(&source.stocks, resource);
            let taken = held.min(left);
            if taken <= 0 {
                continue;
            }
            left -= taken;
            source.stocks.insert(resource.to_owned(), held - taken);
            if source.stocks.values().all(|value| *value <= 0) {
                self.world.buildings.remove(id);
            }
        }
    }

    /// The first year the field gives a harvest, told the first day it is seen: it must have grown before.
    fn first_harvest_year(&mut self) -> Result<i64, PriceError> {
        if let Some(year) = self.building().first_harvest_year {
            return Ok(year);
        }
        let kind = &self.building().kind;
        let entry = harvest_entry(self.catalog, kind)?.ok_or_else(|| error(format!("{kind} is no field")))?;
        let months = self.catalog.figure("derived", "monthIds")?.as_array().ok_or_else(|| error("the calendar has no months".to_owned()))?;
        let harvest = months.iter().position(|month| *month == entry["schedule"]["values"][0]).ok_or_else(|| error(format!("{kind} names no harvest month")))?;
        let grown = harvest as i64 - self.calendar.month_index >= whole(self.catalog.figure("openPosts", "GROWTH_MONTHS")?, "the months a field grows")?;
        let year = self.calendar.year + i64::from(!grown);
        self.building_mut().first_harvest_year = Some(year);
        Ok(year)
    }

    /// Counts the day's hands; on the last day of the month, the days worked over those of a full crew. `None` while the harvest goes on, or when nobody worked.
    fn hands_of_the_month(&mut self) -> Result<Option<(i64, i64)>, PriceError> {
        let kind = &self.building().kind;
        let posts = whole(&self.catalog.definition(kind)?["employment"]["workerNeed"], "the posts of a field")?;
        let (_, have) = staffing(self.building())?;
        let before = self.building().harvest_work.filter(|(year, _)| *year == self.calendar.year).map_or(0, |(_, days)| days);
        let days = before + have.min(posts);
        let (year, month_days) = (self.calendar.year, self.calendar.days_per_month);
        self.building_mut().harvest_work = Some((year, days));
        let over = (self.calendar.turn + 1) % month_days == 0;
        Ok((over && days > 0).then_some((days, posts * month_days)))
    }

    fn plain_entry(
        &mut self,
        entry: &Value,
        category: &str,
        sources: &[String],
        source_need: usize,
        conditions: &Conditions,
    ) -> Result<(), PriceError> {
        let field = entry["gatheredOverMonth"] == true;
        let first_year = if field { self.first_harvest_year()? } else { self.calendar.year };
        if !matches(&entry["schedule"], self.calendar)? || self.calendar.year < first_year {
            return Ok(());
        }
        let gated = entry["requiresOperational"] != false && !field;
        if gated && !is_operational(self.catalog, self.building())? {
            return Ok(());
        }
        let lock = &entry["periodLock"];
        let period_key = match lock["unit"].as_str() {
            None => None,
            Some("year") => Some(self.calendar.year),
            Some("month") => Some(self.calendar.month_number()),
            Some(other) => return Err(error(format!("unknown period unit \"{other}\""))),
        };
        if let Some(key) = period_key {
            let ran = match lock["field"].as_str() {
                Some(field) => self.building().locks.get(field),
                None => self.building().served_flags.get(category),
            };
            if ran == Some(&key) {
                return Ok(());
            }
        }
        // A harvest is worked for over its month: each day's hands count, and it is in on the last one.
        let hands = if field {
            let Some(hands) = self.hands_of_the_month()? else { return Ok(()) };
            Some(hands)
        } else {
            None
        };
        if !entry["scale"].is_null() {
            return Err(error("an entry that scales with inhabitants is not ported".to_owned()));
        }
        let mut amount = whole(&entry["amount"], "what a producer makes")?;
        if let Some(name) = entry["yieldFactor"].as_str() {
            let factor = conditions
                .yield_factors
                .get(&(name.to_owned(), category.to_owned()))
                .ok_or_else(|| error(format!("the yield factor \"{name}\" of {category} was not given")))?;
            amount = round_quotient(i128::from(amount) * i128::from(round_half_up(factor * 10_000.0)), 10_000);
        }

        // A building makes what its staff makes; a transformation's inputs follow.
        let (need, have) = if gated { staffing(self.building())? } else { (0, 0) };
        let staffed = if gated && need > 0 { (have as f64 / need as f64).min(1.0) } else { 1.0 };
        if staffed < 1.0 && amount > 0 {
            let made = if staffed <= 0.0 { 0 } else { round_quotient(i128::from(amount) * i128::from(have), i128::from(need)) };
            amount = made.max(1);
        }
        if let Some((days, all)) = hands {
            amount = round_quotient(i128::from(amount) * i128::from(days), i128::from(all)).max(1);
        }
        let source = &entry["source"];
        let drawing = source["draw"] == true;
        if drawing {
            let resource = good(&source["resource"])?;
            let available = sources.iter().map(|id| amount_of(&self.world.buildings[id].stocks, resource)).sum();
            amount = amount.min(available);
        }

        // A reservoir cannot overflow: it makes only what fits, and burns only that share of its inputs.
        let mut share = staffed;
        if let Some(ceiling) = self.catalog.max_stock(&self.building().kind)?
            && amount > 0
        {
            let room = (ceiling - amount_of(&self.building().stocks, category) as f64).floor().max(0.0) as i64;
            if room <= 0 {
                return Ok(());
            }
            if room < amount {
                share *= room as f64 / amount as f64;
                amount = room;
            }
        }

        // Some are only asked in the months they name (the fodder of the winter).
        let mut inputs: Vec<&Value> = Vec::new();
        for input in entry["inputs"].as_array().into_iter().flatten() {
            if input["when"].is_null() || matches(&input["when"], self.calendar)? {
                inputs.push(input);
            }
        }
        let input_need = |input: &Value| {
            let needed = whole(&input["amount"], "an input's amount")?;
            Ok(if share < 1.0 { ((needed as f64 * share).ceil() as i64).max(1) } else { needed })
        };
        let plan = self.plan_inputs(&inputs, &input_need)?;
        if plan.is_none() != (self.building().shortfall.get(category).copied() == Some(true)) {
            self.building_mut().shortfall.insert(category.to_owned(), plan.is_none());
        }
        let Some(plan) = plan else {
            return Ok(());
        };
        if !source.is_null() {
            let resource = good(&source["resource"])?;
            if drawing {
                self.draw_from(sources, resource, amount);
            } else {
                for used in sources.iter().take(source_need) {
                    self.world.buildings.remove(used);
                }
            }
        }
        self.take_inputs(plan)?;
        for produced in entry["categories"].as_array().into_iter().flatten() {
            self.produce(entry, good(produced)?, amount)?;
        }
        if let Some(key) = period_key {
            let building = self.building_mut();
            match lock["field"].as_str() {
                Some(field) => building.locks.insert(field.to_owned(), key),
                None => building.served_flags.insert(category.to_owned(), key),
            };
        }
        Ok(())
    }
}

/// One turn of production of a building. Returns what it bought from hubs for its recipes.
pub fn produce(
    catalog: &PriceCatalog,
    world: &mut World,
    market: &impl Market,
    calendar: &Calendar,
    conditions: &Conditions,
    building_id: &str,
) -> Result<Vec<Purchase>, PriceError> {
    let producer = world.buildings.get(building_id).ok_or_else(|| error(format!("no building {building_id}")))?;
    let kind = producer.kind.clone();
    // A business needs walls, and people in them.
    if (producer.level == TENT_LEVEL || producer.inhabitants == 0) && catalog.category_of(&kind)?.is_some() {
        return Ok(Vec::new());
    }
    let mut harvest = Harvest { catalog, world, market, calendar, id: building_id, purchases: Vec::new() };
    for entry in catalog.roles(&kind)?.iter().filter(|role| role["role"] == "producer") {
        let category = good(&entry["categories"][0])?;
        if entry["requiresOpenDeal"] == true {
            // Read at each ask: the merchant house before this one may just have made some.
            let waiting: i64 = harvest.world.buildings.values().filter_map(|building| building.stocks.get(category)).sum();
            if !conditions.deal_volumes.get(category).is_some_and(|&volume| waiting < volume) {
                continue;
            }
        }
        let source = &entry["source"];
        let mut sources = Vec::new();
        let mut source_need = 0;
        if !source.is_null() {
            source_need = if source["consume"].is_null() { 1 } else { whole(&source["consume"], "what a source gives up")? as usize };
            sources = harvest.sources(source, good(&source["resource"])?)?;
            if sources.len() < source_need {
                continue;
            }
        }
        match entry["cycle"].as_array() {
            Some(steps) => harvest.advance_cycle(entry, steps, category)?,
            None => harvest.plain_entry(entry, category, &sources, source_need, conditions)?,
        }
    }
    Ok(harvest.purchases)
}
