//! The monthly trade with the partner cities (`RunMonthlyCityTradeCycle.js`): what each partner does on its own, what our merchants export
//! against their deals and what they import against them, with the customs, the reasons to cease and each good's satisfaction. It also says
//! what one order takes of each deal's good (`dealVolumePerOrder`, `createTradeContext.js`). The relations and their events stay the JSON
//! the game stores. Amounts are worked in euros as the JS does, and written in centimes.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Map, Value, json};

use crate::city_prices::scarce_needs;
use crate::collect::Sellers;
use crate::distribute::total_key_of;
use crate::harvest::is_operational;
use crate::money::{scale, to_centimes};
use crate::price::{PriceCatalog, PriceError, Stage};
use crate::serving::{Market, available_to, deposit, record_demand, take};
use crate::storage::room_for;
use crate::world::{Building, Calendar, World, add, take as take_stock};

fn error(message: impl Into<String>) -> PriceError {
    PriceError::new(message.into())
}

/// What the hamlet holds of its trade: the relations, the journal of their events and the law's monthly limits.
#[derive(Debug, Clone)]
pub struct TradeState {
    pub relations: Vec<Value>,
    pub events: Vec<Value>,
    pub volume_limits: Vec<Value>,
}

impl TradeState {
    pub fn from_json(recorded: &Value) -> Result<Self, String> {
        let list = |name: &str| recorded[name].as_array().cloned().ok_or_else(|| format!("the trade gives no {name}"));
        let mut relations = list("relations")?;
        // The game lists them by city id, their key in its database.
        relations.sort_by(|a, b| a["cityId"].as_str().cmp(&b["cityId"].as_str()));
        Ok(Self { relations, events: list("events")?, volume_limits: list("volumeLimits")? })
    }

    /// Opens a relation with each partner of the catalog that has none, on a month's first day (`checkAndOpenNewRelations`).
    pub fn open_new_relations(&mut self, catalogs: &Value, month_index: i64) -> Result<(), PriceError> {
        for entry in list(&catalogs["trade"]["TRADE_CATALOG"], "partner")? {
            let city_id = text(&entry["cityId"], "partner id")?;
            if self.relations.iter().any(|one| one["cityId"] == city_id) {
                continue;
            }
            if entry["openingRequirements"].as_object().is_some_and(|required| !required.is_empty()) {
                return Err(error(format!("the requirements to open a relation with {city_id} are not played here")));
            }
            let start = &catalogs["trade"]["SATISFACTION_START"];
            let opening = |flow: &str| -> Map<String, Value> {
                traded_goods(entry, flow).into_iter().map(|good| (good.to_owned(), start.clone())).collect()
            };
            self.relations.push(json!({
                "cityId": city_id, "status": "active",
                "goodSatisfaction": { "export": opening("export"), "import": opening("import") },
                "goodReview": { "export": {}, "import": {} },
                "contractStartMonth": month_index, "contractEndMonth": null, "lastOrderMonth": null, "lastTradedTurn": null, "ceased": null,
                "importCeased": {}, "importFailures": {}, "exportCeased": {}, "exportFailures": {},
            }));
        }
        self.relations.sort_by(|a, b| a["cityId"].as_str().cmp(&b["cityId"].as_str()));
        Ok(())
    }

    /// How many cities the hamlet really trades with: the relation holds and goods went one way or the other within the last year (`isTradingWith`).
    pub fn trading_partners(&self, turn: i64, turns_per_year: i64) -> Result<i64, PriceError> {
        let mut count = 0;
        for relation in &self.relations {
            let last = match &relation["lastTradedTurn"] {
                Value::Null if relation.get("lastTradedTurn").is_some() => None,
                value => Some(value.as_i64().ok_or_else(|| {
                    error(format!("the relation with {} does not say when goods were last traded (lastTradedTurn)", relation["cityId"]))
                })?),
            };
            if relation["status"] == "active" && last.is_some_and(|last| turn - last < turns_per_year) {
                count += 1;
            }
        }
        Ok(count)
    }

    /// The events of one relation, oldest first.
    fn events_of(&self, city_id: &str) -> Vec<Value> {
        let mut events: Vec<Value> = self.events.iter().filter(|event| event["cityId"] == city_id).cloned().collect();
        events.sort_by_key(|event| event["turn"].as_i64());
        events
    }

    fn limit_of(&self, flow: &str, good: &str) -> Result<Option<i64>, PriceError> {
        let row = self.volume_limits.iter().find(|row| row["flow"] == flow && row["good"] == good);
        row.map(|row| row["perMonth"].as_i64().ok_or_else(|| error(format!("the limit of {flow} {good} has no figure")))).transpose()
    }
}

/// What the city charges at its borders, as collected in the month.
#[derive(Debug, Clone, Default)]
pub struct Duties {
    pub export: BTreeMap<String, f64>,
    pub import: BTreeMap<String, f64>,
}

/// The turn and the city the trade is worked in.
pub struct Trading<'a, M> {
    pub catalogs: &'a Value,
    pub catalog: &'a PriceCatalog,
    /// The sellers' prices of the month and the lots' prices.
    pub market: &'a M,
    pub duties: &'a Duties,
    pub world_index: &'a BTreeMap<String, f64>,
    pub calendar: &'a Calendar,
    pub turn: i64,
    pub days_per_month: i64,
}

/// A line the trade writes: on a merchant house's business account, or on the city's.
#[derive(Debug, Clone, PartialEq)]
pub struct TradeLine {
    /// The partner city of the deal.
    pub partner: String,
    pub kind: String,
    /// In centimes.
    pub amount: i64,
    pub house: Option<(String, String)>,
    pub description: String,
}

/// What a month's cycle wrote: the journal lines and the deliveries to trace.
#[derive(Debug, Default)]
pub struct Traded {
    pub lines: Vec<TradeLine>,
    pub rows: Vec<Value>,
}

fn euros(centimes: i64) -> f64 {
    centimes as f64 / 100.0
}

/// `roundToCentime`.
fn cents(amount: f64) -> f64 {
    euros(to_centimes(amount))
}

fn number(value: &Value, what: &str) -> Result<f64, PriceError> {
    value.as_f64().ok_or_else(|| error(format!("the trade gives no {what}")))
}

fn text<'v>(value: &'v Value, what: &str) -> Result<&'v str, PriceError> {
    value.as_str().ok_or_else(|| error(format!("the trade gives no {what}")))
}

fn list<'v>(value: &'v Value, what: &str) -> Result<&'v Vec<Value>, PriceError> {
    value.as_array().ok_or_else(|| error(format!("the trade gives no {what}")))
}

fn object<'v>(value: &'v mut Value, what: &str) -> Result<&'v mut Map<String, Value>, PriceError> {
    value.as_object_mut().ok_or_else(|| error(format!("the relation holds no {what}")))
}

fn key(flow: &str, good: &str) -> String {
    format!("{flow}:{good}")
}

/// Our embargoes in force.
fn embargoes(events: &[Value]) -> BTreeSet<String> {
    let mut in_force = BTreeSet::new();
    for event in events {
        let key = key(event["flow"].as_str().unwrap_or(""), event["good"].as_str().unwrap_or(""));
        match event["kind"].as_str() {
            Some("embargo_decreed") => _ = in_force.insert(key),
            Some("embargo_lifted") => _ = in_force.remove(&key),
            _ => {}
        }
    }
    in_force
}

/// The partner's embargoes on us still in force.
fn partner_embargoes(events: &[Value], now: i64) -> BTreeSet<String> {
    events
        .iter()
        .filter(|event| event["kind"] == "partner_embargo_started" && event["cause"]["untilTurn"].as_i64().is_some_and(|until| until > now))
        .map(|event| key(event["flow"].as_str().unwrap_or(""), event["good"].as_str().unwrap_or("")))
        .collect()
}

/// What the merchants' exports and imports of one good are called in the relation.
struct Flow {
    name: &'static str,
    ceased: &'static str,
    failures: &'static str,
}

const EXPORT: Flow = Flow { name: "export", ceased: "exportCeased", failures: "exportFailures" };
const IMPORT: Flow = Flow { name: "import", ceased: "importCeased", failures: "importFailures" };

/// The goods of a partner in one flow.
fn traded_goods<'e>(entry: &'e Value, flow: &str) -> Vec<&'e str> {
    let rows = entry[if flow == "export" { "wants" } else { "offers" }].as_array();
    rows.into_iter()
        .flatten()
        .filter(|row| flow == "import" || row["merchantGood"].is_string())
        .filter_map(|row| row["good"].as_str())
        .collect()
}

fn satisfaction(relation: &Value, flow: &str, good: &str) -> Result<f64, PriceError> {
    number(&relation["goodSatisfaction"][flow][good], &format!("{flow} satisfaction for {good}"))
}

/// The share of its order a partner places (`orderShare`).
fn order_share(catalogs: &Value, score: f64) -> Result<f64, PriceError> {
    if score >= 0.0 {
        return Ok(1.0);
    }
    let floor = number(&catalogs["trade"]["SATISFACTION_EFFECTS"]["quantityFloor"], "quantity floor")?;
    Ok(floor + (1.0 - floor) * ((100.0 + score) / 100.0))
}

/// Splits a total by weight, to the centime; the last share takes what is left.
fn split(total: f64, weights: &[i64]) -> Vec<f64> {
    let sum: i64 = weights.iter().sum();
    let mut given = 0.0;
    weights
        .iter()
        .enumerate()
        .map(|(index, &weight)| {
            let part = if index == weights.len() - 1 { cents(total - given) } else { cents(total * weight as f64 / sum as f64) };
            given = cents(given + part);
            part
        })
        .collect()
}

struct Price {
    foreign: f64,
    transport: f64,
    duty: f64,
    margin: f64,
    unit_sale: f64,
}

struct Lot {
    key: String,
    amount: i64,
}

#[derive(Clone)]
struct Taken {
    hub: String,
    amount: i64,
}

impl<M: Market + Sellers> Trading<'_, M> {
    fn entry(&self, city_id: &str) -> Result<Option<&Value>, PriceError> {
        Ok(list(&self.catalogs["trade"]["TRADE_CATALOG"], "partner")?.iter().find(|entry| entry["cityId"] == city_id))
    }

    fn reference(&self, good: &str) -> Result<f64, PriceError> {
        number(&self.catalogs["derived"]["worldReferencePrices"][good], &format!("world reference price of {good}"))
    }

    fn world_index(&self, good: &str) -> Result<f64, PriceError> {
        self.world_index.get(good).copied().ok_or_else(|| error(format!("no world price index of {good}")))
    }

    fn duty(&self, duties: &BTreeMap<String, f64>, good: &str) -> Result<f64, PriceError> {
        duties.get(good).copied().ok_or_else(|| error(format!("no customs duty of {good}")))
    }

    /// An amount at a partner's development level (`worldAmount`).
    fn world_amount(&self, entry: &Value, good: &str, multiplier: f64, quantity: i64, factors: &[f64]) -> Result<f64, PriceError> {
        let development = text(&entry["development"], "development class")?;
        let level = number(&self.catalogs["trade"]["DEVELOPMENT_CLASSES"][development]["priceLevel"], "price level")?;
        let mut all = vec![level, multiplier, quantity as f64];
        all.extend_from_slice(factors);
        Ok(euros(scale(to_centimes(self.reference(good)?), &all)))
    }

    /// What a delivery of an offer costs, landed (`priceImportDelivery`).
    fn delivery(&self, city_id: &str, offer: &Value, quantity: i64) -> Result<Price, PriceError> {
        let good = text(&offer["good"], "good")?;
        let delivery = self.catalog.import_delivery(
            city_id,
            good,
            number(&offer["baseMultiplier"], "premium")?,
            quantity as f64,
            self.duty(&self.duties.import, good)?,
            self.world_index(good)?,
            to_centimes(self.reference(good)?),
        )?;
        Ok(Price {
            foreign: euros(delivery.foreign),
            transport: euros(delivery.transport),
            duty: euros(delivery.duty),
            margin: euros(delivery.margin),
            unit_sale: euros(delivery.sale) / quantity as f64,
        })
    }

    /// The buildings holding a role for a good, by id.
    fn holders<'w>(&'w self, world: &'w World, role: &'w str, good: &'w str) -> Result<Vec<&'w str>, PriceError> {
        let mut ids = Vec::new();
        for (id, building) in &world.buildings {
            let holds = self.catalog.roles(&building.kind)?.iter().any(|entry| {
                entry["role"] == role && entry["categories"].as_array().is_some_and(|goods| goods.iter().any(|one| one == good))
            });
            if holds {
                ids.push(id.as_str());
            }
        }
        Ok(ids)
    }

    fn hubs_holding(&self, world: &World, good: &str) -> Result<Vec<String>, PriceError> {
        Ok(self.holders(world, "hub", good)?.into_iter().map(str::to_owned).collect())
    }

    fn waiting(world: &World, hubs: &[String], good: &str) -> i64 {
        hubs.iter().filter_map(|id| world.buildings[id].stocks.get(good)).sum()
    }

    fn average_price(&self, world: &World, role: &str, good: &str) -> Result<Option<f64>, PriceError> {
        let mut prices = Vec::new();
        for id in self.holders(world, role, good)? {
            prices.push(euros(self.market.selling_price(world, id, good)?));
        }
        Ok((!prices.is_empty()).then(|| prices.iter().sum::<f64>() / prices.len() as f64))
    }

    /// The price at home of a good the city makes itself, or none for one it does not make (`homePriceOf`).
    fn home_price(&self, world: &World, good: &str) -> Result<Option<f64>, PriceError> {
        let needs = scarce_needs(self.catalogs, self.catalog, world).map_err(error)?;
        let scarce = needs.iter().any(|need| need.categories.contains(good));
        if scarce {
            // What is eaten: the shelf price, the reference chain's while no market sells it yet.
            let shelf = self.average_price(world, "distributor", good)?;
            return Ok(Some(match shelf {
                Some(price) => price,
                None => euros(self.catalog.unit_price_at_stage(Stage::Distributor, good)?),
            }));
        }
        if self.holders(world, "producer", good)?.is_empty() {
            return Ok(None);
        }
        self.average_price(world, "hub", good)
    }

    /// What one order takes of each deal's good, for those something would take.
    pub fn deal_volumes(&self, world: &World, state: &TradeState) -> Result<BTreeMap<String, i64>, PriceError> {
        let mut goods: BTreeMap<(&str, &str, &str), i64> = BTreeMap::new();
        for entry in list(&self.catalogs["trade"]["TRADE_CATALOG"], "partner")? {
            let city_id = text(&entry["cityId"], "partner id")?;
            let Some(relation) = state.relations.iter().find(|one| one["cityId"] == city_id && one["status"] == "active") else { continue };
            let events = state.events_of(city_id);
            let forbidden: BTreeSet<String> = embargoes(&events).union(&partner_embargoes(&events, self.turn)).cloned().collect();
            for offer in list(&entry["offers"], "offer")? {
                let (good, deal) = (text(&offer["good"], "good")?, offer["merchantGood"].as_str());
                let Some(deal) = deal else { continue };
                if relation["importCeased"][good]["reason"] == "unprofitable" || forbidden.contains(&key("import", good)) {
                    continue;
                }
                let quantity = number(&offer["quantityPerOrder"], "quantity per order")? as i64;
                if let Some(home) = self.home_price(world, good)? {
                    if self.delivery(city_id, offer, quantity)?.unit_sale >= home {
                        continue;
                    }
                }
                *goods.entry((deal, "import", good)).or_default() += quantity;
            }
            for want in list(&entry["wants"], "want")? {
                let (good, deal) = (text(&want["good"], "good")?, want["merchantGood"].as_str());
                let Some(deal) = deal else { continue };
                if relation["exportCeased"][good]["reason"] == "export_unprofitable" || forbidden.contains(&key("export", good)) {
                    continue;
                }
                *goods.entry((deal, "export", good)).or_default() += number(&entry["trade"]["quantityPerOrder"], "quantity per order")? as i64;
            }
        }
        let mut volumes = BTreeMap::new();
        for ((deal, flow, good), quantity) in goods {
            let quantity = state.limit_of(flow, good)?.map_or(quantity, |limit| quantity.min(limit));
            *volumes.entry(deal.to_owned()).or_default() += quantity;
        }
        volumes.retain(|_, volume| *volume > 0);
        Ok(volumes)
    }

    /// The month's cycle, on the month's last day.
    pub fn run(&self, world: &mut World, state: &mut TradeState, random: &mut impl FnMut() -> f64) -> Result<Traded, PriceError> {
        let mut traded = Traded::default();
        // What was traded this month against the law's limits, whoever the partner.
        let mut used: BTreeMap<String, i64> = BTreeMap::new();
        let order_month = self.turn / self.days_per_month + 1;
        for index in 0..state.relations.len() {
            if state.relations[index]["status"] != "active" {
                continue;
            }
            let mut relation = state.relations[index].clone();
            let city_id = text(&relation["cityId"], "partner id")?.to_owned();
            let Some(entry) = self.entry(&city_id)? else { continue };
            let first_line = traded.lines.len();
            if !self.partner_policy(state, &mut relation, entry, random)? {
                let frequency = number(&entry["trade"]["frequencyMonths"], "order rhythm")? as i64;
                let last = relation["lastOrderMonth"].as_i64().unwrap_or(order_month - frequency);
                if order_month - last >= frequency {
                    for want in list(&entry["wants"], "want")? {
                        if want["merchantGood"].is_string() {
                            self.run_want(world, state, &mut relation, entry, want, &mut used, random, &mut traded)?;
                        }
                    }
                    for offer in list(&entry["offers"], "offer")? {
                        self.run_offer(world, state, &mut relation, entry, offer, &mut used, &mut traded)?;
                    }
                    relation["lastOrderMonth"] = json!(order_month);
                }
            }
            // Every line of this relation is a deal with that city.
            for line in &mut traded.lines[first_line..] {
                line.partner.clone_from(&city_id);
            }
            state.relations[index] = relation;
        }
        Ok(traded)
    }

    fn write_event(&self, state: &mut TradeState, city_id: &str, kind: &str, mut fields: Value) -> Result<(), PriceError> {
        let weight = self.catalogs["trade"]["RELATION_EVENT_KINDS"][kind]["weight"].clone();
        let event = fields.as_object_mut().ok_or_else(|| error("an event is an object"))?;
        for (name, value) in [("cityId", json!(city_id)), ("kind", json!(kind)), ("turn", json!(self.turn)), ("weight", weight)] {
            event.insert(name.to_owned(), value);
        }
        event.insert("year".to_owned(), json!(self.calendar.year));
        event.insert("monthIndex".to_owned(), json!(self.calendar.month_index));
        state.events.push(fields);
        Ok(())
    }

    /// The level a partner has of a trait of its personality.
    fn trait_of(&self, entry: &Value, name: &str) -> Result<&Value, PriceError> {
        let level = text(&entry["personality"][name], name)?;
        let found = &self.catalogs["trade"]["PARTNER_TRAITS"][name][level];
        if found.is_null() { Err(error(format!("\"{level}\" is no level of the trait {name}"))) } else { Ok(found) }
    }

    /// The relation's score and its step, from the faded memory of its events (`readRelation`).
    fn read_relation(&self, events: &[Value], entry: &Value) -> Result<(f64, &str), PriceError> {
        let memory = self.trait_of(entry, "memory")?;
        let (loss, residue) = (number(&memory["yearlyLoss"], "yearly loss")?, number(&memory["residue"], "residue")?);
        let turns_per_year = (self.days_per_month * 12) as f64;
        let mut sum = 0.0;
        for event in events {
            let age = (self.turn - number(&event["turn"], "event turn")? as i64).max(0) as f64 / turns_per_year;
            sum += number(&event["weight"], "event weight")? * residue.max(1.0 - loss * age);
        }
        let range = &self.catalogs["trade"]["RELATION_RANGE"];
        let score = (sum + 0.5).floor().clamp(number(&range["min"], "lowest relation")?, number(&range["max"], "highest relation")?);
        let mut tier = None;
        for step in list(&self.catalogs["trade"]["RELATION_TIERS"], "relation step")? {
            if score >= number(&step["from"], "step start")? {
                tier = step["label"].as_str();
            }
        }
        Ok((score, tier.ok_or_else(|| error(format!("the relation {score} is under the first step")))?))
    }

    /// What a partner does on its own this month (`PartnerPolicy.js`); whether it cut the relation.
    fn partner_policy(
        &self,
        state: &mut TradeState,
        relation: &mut Value,
        entry: &Value,
        random: &mut impl FnMut() -> f64,
    ) -> Result<bool, PriceError> {
        let city_id = text(&relation["cityId"], "partner id")?.to_owned();
        let events = state.events_of(&city_id);
        let (score, tier) = self.read_relation(&events, entry)?;
        let reaction = self.trait_of(entry, "embargoReaction")?;
        if entry["personality"]["embargoReaction"] == "breaks" && score < number(&entry["relation"]["breakThreshold"], "break threshold")? {
            relation["status"] = json!("expired");
            relation["ceased"] = json!({ "by": "partner", "reason": "relation_broken", "turn": self.turn });
            self.write_event(state, &city_id, "relation_broken", json!({}))?;
            return Ok(true);
        }

        let ours = embargoes(&events);
        let on_us = partner_embargoes(&events, self.turn);
        if let Some(delay) = reaction["delayMonths"].as_i64() {
            let answered: BTreeSet<&str> = events
                .iter()
                .filter(|event| event["kind"] == "partner_embargo_started")
                .filter_map(|event| event["cause"]["answers"].as_str())
                .collect();
            for decree in events.iter().filter(|event| event["kind"] == "embargo_decreed") {
                let (flow, good) = (text(&decree["flow"], "embargo flow")?, text(&decree["good"], "embargo good")?);
                let turn = number(&decree["turn"], "embargo turn")? as i64;
                let answers = format!("{}@{turn}", key(flow, good));
                if answered.contains(answers.as_str()) || !ours.contains(&key(flow, good)) || turn + delay * self.days_per_month > self.turn {
                    continue;
                }
                let other = if flow == "export" { "import" } else { "export" };
                if let Some(mirror) = traded_goods(entry, other).into_iter().find(|one| !on_us.contains(&key(other, one))) {
                    let months = number(&reaction["durationMonths"], "embargo length")? as i64;
                    let until = self.turn + months * self.days_per_month;
                    let cause = json!({ "untilTurn": until, "reason": "retaliation", "answers": answers });
                    self.write_event(state, &city_id, "partner_embargo_started", json!({ "good": mirror, "flow": other, "cause": cause }))?;
                    return Ok(false);
                }
            }
        }

        if !on_us.is_empty() {
            return Ok(false);
        }
        let embargo = &self.catalogs["trade"]["PARTNER_EMBARGO"];
        let draw = random();
        // Hostile customs: those whose last move on a good is above its tolerance.
        let mut customs: BTreeMap<String, &str> = BTreeMap::new();
        for event in &events {
            if let Some(kind) = event["kind"].as_str().filter(|kind| kind.starts_with("customs_")) {
                customs.insert(key(event["flow"].as_str().unwrap_or(""), event["good"].as_str().unwrap_or("")), kind);
            }
        }
        let hostile = customs.values().filter(|kind| **kind == "customs_hostile").count() as f64;
        let chance = number(&embargo["chanceByTier"][tier], "chance of an embargo")?
            + number(&embargo["perHostileCustoms"], "chance by hostile customs")? * hostile
            + number(&embargo["perOurEmbargo"], "chance by embargo of ours")? * ours.len() as f64;
        if draw < chance.clamp(0.0, 1.0) {
            let targets: Vec<(&str, &str)> =
                ["export", "import"].into_iter().flat_map(|flow| traded_goods(entry, flow).into_iter().map(move |good| (flow, good))).collect();
            let at = (random() * targets.len() as f64).floor() as usize;
            if let Some(&(flow, good)) = targets.get(at) {
                let months = number(&embargo["durationMonths"], "embargo length")? as i64;
                let cause = json!({ "untilTurn": self.turn + months * self.days_per_month, "reason": "spontaneous" });
                self.write_event(state, &city_id, "partner_embargo_started", json!({ "good": good, "flow": flow, "cause": cause }))?;
            }
        }
        Ok(false)
    }

    fn room_under_limit(state: &TradeState, used: &BTreeMap<String, i64>, flow: &str, good: &str) -> Result<i64, PriceError> {
        let taken = used.get(&key(flow, good)).copied().unwrap_or(0);
        Ok(state.limit_of(flow, good)?.map_or(i64::MAX, |limit| (limit - taken).max(0)))
    }

    /// Our duty against the partner's tolerance: crossing it either way is an event.
    fn watch_customs(&self, state: &mut TradeState, entry: &Value, city_id: &str, flow: &str, good: &str, rate: f64) -> Result<(), PriceError> {
        let tolerance = number(&self.trait_of(entry, "customsSensitivity")?["tolerance"], "tolerance")?;
        let was_above = state
            .events_of(city_id)
            .iter()
            .rfind(|event| {
                event["kind"].as_str().is_some_and(|kind| kind.starts_with("customs_")) && event["good"] == good && event["flow"] == flow
            })
            .is_some_and(|event| event["kind"] == "customs_hostile");
        let kind = match (rate > tolerance, was_above) {
            (true, false) => "customs_hostile",
            (false, true) => "customs_relieved",
            _ => return Ok(()),
        };
        let fields = json!({ "good": good, "flow": flow, "cause": { "dutyRate": rate, "tolerance": tolerance } });
        self.write_event(state, city_id, kind, fields)
    }

    /// The count of consecutive orders each reason held, kept on the relation.
    fn count_failures(relation: &mut Value, flow: &Flow, good: &str, waiting: i64, reasons: &[(&str, bool)]) -> Result<Value, PriceError> {
        let before = relation[flow.failures][good].clone();
        let counts: Map<String, Value> = reasons
            .iter()
            .map(|&(reason, holds)| {
                let count = if waiting == 0 && holds { before[reason].as_i64().unwrap_or(0) + 1 } else { 0 };
                (reason.to_owned(), json!(count))
            })
            .collect();
        let counts = Value::Object(counts);
        object(&mut relation[flow.failures], flow.failures)?.insert(good.to_owned(), counts.clone());
        Ok(counts)
    }

    /// Keeps the reason a good is ceased on the relation, or lifts it.
    fn keep_ceased(&self, relation: &mut Value, flow: &Flow, good: &str, ceases: Option<(&str, &str)>) -> Result<(), PriceError> {
        let turn = self.turn;
        let ceased = object(&mut relation[flow.ceased], flow.ceased)?;
        match ceases {
            Some((reason, by)) => {
                if ceased.get(good).is_none_or(|before| before["reason"] != reason) {
                    ceased.insert(good.to_owned(), json!({ "reason": reason, "by": by, "turn": turn }));
                }
            }
            None => _ = ceased.remove(good),
        }
        Ok(())
    }

    /// The review of a good's satisfaction after its order (`TradeSatisfactionPolicy.js`).
    fn review(
        &self,
        relation: &mut Value,
        entry: &Value,
        flow: &Flow,
        good: &str,
        sold: bool,
        ready: f64,
        duty_rate: f64,
    ) -> Result<(), PriceError> {
        let current = satisfaction(relation, flow.name, good)?;
        let common = list(&self.catalogs["trade"]["COMMON_SATISFACTION_FACTORS"], "satisfaction factor")?;
        let mut points = 0.0;
        let mut contributions = Map::new();
        for spec in list(&entry["satisfaction"], "satisfaction factor")?.iter().chain(common) {
            let name = text(&spec["name"], "factor name")?;
            let contribution = match name {
                "sales" if sold => number(&spec["gain"], "gain")?,
                "sales" => -number(&spec["loss"], "loss")?,
                "availability" => (2.0 * ready - 1.0) * number(&spec["points"], "points")?,
                "barriers" => -duty_rate * number(&spec["perDuty"], "points by duty")?,
                other => return Err(error(format!("unknown satisfaction factor \"{other}\""))),
            };
            // A duty of nothing takes nothing: written 0, never -0.
            contributions.insert(name.to_owned(), json!(contribution + 0.0));
            points += contribution;
        }
        let range = &self.catalogs["trade"]["SATISFACTION_RANGE"];
        let score = (current + points + 0.5).floor().clamp(number(&range["min"], "lowest")?, number(&range["max"], "highest")?);
        object(&mut relation["goodSatisfaction"][flow.name], "goodSatisfaction")?.insert(good.to_owned(), json!(score as i64));
        object(&mut relation["goodReview"][flow.name], "goodReview")?.insert(good.to_owned(), Value::Object(contributions));
        Ok(())
    }

    /// One want of a partner at its order month.
    #[allow(clippy::too_many_arguments)]
    fn run_want(
        &self,
        world: &mut World,
        state: &mut TradeState,
        relation: &mut Value,
        entry: &Value,
        want: &Value,
        used: &mut BTreeMap<String, i64>,
        random: &mut impl FnMut() -> f64,
        traded: &mut Traded,
    ) -> Result<(), PriceError> {
        let city_id = text(&relation["cityId"], "partner id")?.to_owned();
        let (good, deal) = (text(&want["good"], "good")?, text(&want["merchantGood"], "deal good")?);
        let order = number(&entry["trade"]["quantityPerOrder"], "quantity per order")?;
        let dealing = self.hubs_holding(world, deal)?;
        let waiting = Self::waiting(world, &dealing, deal);
        let reasons = [("export_no_merchants", !dealing.is_empty()), ("export_no_warehouse", dealing.is_empty())];
        let failures = Self::count_failures(relation, &EXPORT, good, waiting, &reasons)?;

        let rate = self.duty(&self.duties.export, good)?;
        self.watch_customs(state, entry, &city_id, "export", good, rate)?;
        let ready = (waiting as f64 / order).min(1.0);

        // What the merchants pay for a unit where it is cheapest, against what the city pays at the centre of its range, duty taken off.
        let mut cheapest: Option<i64> = None;
        for hub in self.hubs_holding(world, good)? {
            let price = self.market.selling_price(world, &hub, good)?;
            cheapest = Some(cheapest.map_or(price, |least| least.min(price)));
        }
        let cost = match cheapest {
            Some(price) => euros(price),
            None => euros(self.catalog.unit_price_at_stage(Stage::Hub, good)?),
        };
        let multiplier = number(&want["baseMultiplier"], "premium")?;
        let net = self.world_amount(entry, good, multiplier, 1, &[self.world_index(good)?, 1.0 - rate])?;

        let events = state.events_of(&city_id);
        let failed = number(&self.catalogs["trade"]["TRADE_EXPORT"]["failedOrdersBeforeCease"], "failed orders")? as i64;
        let too_often = |reason: &str| failures[reason].as_i64().unwrap_or(0) >= failed;
        let ceases = if embargoes(&events).contains(&key("export", good)) {
            Some(("export_embargo", "city"))
        } else if partner_embargoes(&events, self.turn).contains(&key("export", good)) {
            Some(("export_partner_embargo", "partner"))
        } else if net < cost {
            Some(("export_unprofitable", "merchants"))
        } else if too_often("export_no_merchants") {
            Some(("export_no_merchants", "merchants"))
        } else if too_often("export_no_warehouse") {
            Some(("export_no_warehouse", "merchants"))
        } else {
            None
        };
        self.keep_ceased(relation, &EXPORT, good, ceases)?;
        if ceases.is_some() || waiting <= 0 {
            return self.review(relation, entry, &EXPORT, good, false, ready, rate);
        }

        let share = order_share(self.catalogs, satisfaction(relation, "export", good)?)?;
        let ordered = (order * share).ceil() as i64;
        let quantity = ordered.min(waiting).min(Self::room_under_limit(state, used, "export", good)?);
        if quantity <= 0 {
            return self.review(relation, entry, &EXPORT, good, false, ready, rate);
        }
        let sold = self.sell(world, relation, entry, want, rate, quantity, random, traded)?;
        *used.entry(key("export", good)).or_default() += sold;
        if sold > 0 {
            relation["lastTradedTurn"] = json!(self.turn);
        }
        self.review(relation, entry, &EXPORT, good, sold > 0, ready, rate)
    }

    /// Takes a good from the hubs for a city, through their lots and the merchants' priorities.
    fn take_for(&self, world: &mut World, good: &str, client: &str, quantity: i64) -> Result<(Vec<Taken>, Vec<Lot>), PriceError> {
        let mut remaining = quantity;
        let (mut by_hub, mut lots) = (Vec::new(), Vec::new());
        for hub in self.hubs_holding(world, good)? {
            if remaining <= 0 {
                break;
            }
            let wanted = available_to(self.catalog, world, self.market, &hub, good, client, self.turn)?.min(remaining);
            if wanted <= 0 {
                continue;
            }
            let takes = take(self.catalog, world, self.market, &hub, good, client, wanted, self.turn)?;
            let amount: i64 = takes.iter().map(|(_, amount)| amount).sum();
            if amount <= 0 {
                continue;
            }
            let building = world.buildings.get_mut(&hub).ok_or_else(|| error(format!("no building {hub}")))?;
            let (categories, total_key) = self.hub_store(building)?;
            take_stock(&mut building.stocks, good, amount, &categories, total_key);
            record_demand(world, &hub, good, client, self.turn, wanted, amount)?;
            by_hub.push(Taken { hub, amount });
            lots.extend(takes.into_iter().map(|(key, amount)| Lot { key, amount }));
            remaining -= amount;
        }
        Ok((by_hub, lots))
    }

    /// The goods a hub stores and the key of their shared total.
    fn hub_store(&self, hub: &Building) -> Result<(Vec<&str>, &str), PriceError> {
        let roles: Vec<&Value> = self.catalog.roles(&hub.kind)?.iter().filter(|entry| entry["role"] == "hub").collect();
        let first = roles.first().ok_or_else(|| error(format!("\"{}\" is no hub", hub.kind)))?;
        let categories = roles.iter().flat_map(|entry| entry["categories"].as_array().into_iter().flatten()).filter_map(Value::as_str);
        Ok((categories.collect(), total_key_of(first, &hub.kind)?))
    }

    /// The units each merchant house made of the deals taken, in the order the lots came.
    fn houses(lots: &[Lot]) -> Result<Vec<(String, i64)>, PriceError> {
        let mut houses: Vec<(String, i64)> = Vec::new();
        for lot in lots {
            let house = lot.key.split('|').next().filter(|house| !house.is_empty());
            let house = house.ok_or_else(|| error(format!("the deal lot \"{}\" names no merchant house", lot.key)))?;
            match houses.iter_mut().find(|(id, _)| id == house) {
                Some((_, units)) => *units += lot.amount,
                None => houses.push((house.to_owned(), lot.amount)),
            }
        }
        Ok(houses)
    }

    /// The business account of the enterprise of a house that works its recipes.
    fn business_account(&self, world: &World, house: &str) -> Result<String, PriceError> {
        let building = world.buildings.get(house).ok_or_else(|| error(format!("house {house} is not in the game")))?;
        let category = self.catalog.category_of(&building.kind)?.ok_or_else(|| error(format!("{house} is no house")))?;
        let enterprise = category["enterprises"].as_array().into_iter().flatten().find(|one| one["activity"] == "recipes");
        let id = enterprise.and_then(|one| one["id"].as_str()).ok_or_else(|| error(format!("{house} has no merchant enterprise")))?;
        Ok(format!("entreprise:{id}"))
    }

    fn line(traded: &mut Traded, kind: String, amount: f64, house: Option<(&str, &str)>, description: String) {
        if amount > 0.0 {
            let house = house.map(|(id, account)| (id.to_owned(), account.to_owned()));
            traded.lines.push(TradeLine { partner: String::new(), kind, amount: to_centimes(amount), house, description });
        }
    }

    /// Sells the deals to the city: each merchant house is credited its share and pays its share of the duty.
    #[allow(clippy::too_many_arguments)]
    fn sell(
        &self,
        world: &mut World,
        relation: &Value,
        entry: &Value,
        want: &Value,
        duty_rate: f64,
        quantity: i64,
        random: &mut impl FnMut() -> f64,
        traded: &mut Traded,
    ) -> Result<i64, PriceError> {
        let city_id = text(&relation["cityId"], "partner id")?;
        let (good, deal) = (text(&want["good"], "good")?, text(&want["merchantGood"], "deal good")?);
        let (by_hub, lots) = self.take_for(world, deal, &format!("city:{city_id}"), quantity)?;
        let taken: i64 = by_hub.iter().map(|one| one.amount).sum();
        if taken <= 0 {
            return Ok(0);
        }

        // Where the sale falls in its range: centred on the good's satisfaction, the draw picking the point.
        let sale = &entry["sale"];
        let bias = satisfaction(relation, "export", good)? / 100.0
            * number(&self.catalogs["trade"]["SATISFACTION_EFFECTS"]["priceBias"], "price bias")?;
        let position = (bias.clamp(-1.0, 1.0) + (2.0 * random() - 1.0) * number(&sale["drawWidth"], "draw width")?).clamp(-1.0, 1.0);
        let ratio = number(&want["baseMultiplier"], "premium")? * (1.0 + number(&sale["spread"], "spread")? * position);
        let factors = [ratio, self.world_index(good)?];
        let gross = self.world_amount(entry, good, 1.0, taken, &factors)?;
        let duty = euros(scale(to_centimes(gross), &[duty_rate]));

        let houses = Self::houses(&lots)?;
        let weights: Vec<i64> = houses.iter().map(|(_, units)| *units).collect();
        let (gross_of, duty_of) = (split(gross, &weights), split(duty, &weights));
        let percent = (duty_rate * 100.0 + 0.5).floor();
        for (index, (house, units)) in houses.iter().enumerate() {
            let account = self.business_account(world, house)?;
            let holder = Some((house.as_str(), account.as_str()));
            let sold = format!("Vente export {good} → {city_id} ({units} unités)");
            Self::line(traded, format!("abroad_sale_{good}"), gross_of[index], holder, sold);
            let paid = format!("Douane export {good} → {city_id} ({units} unités × {percent}%)");
            Self::line(traded, format!("duty_paid_export_{good}"), duty_of[index], holder, paid);
        }
        let levied = format!("Douane export {good} → {city_id} ({taken} unités × {percent}%)");
        Self::line(traded, format!("export_{good}"), duty, None, levied);

        for one in &by_hub {
            traded.rows.push(json!({
                "transactionType": "merchant_sale", "fromId": one.hub, "toId": city_id, "foodType": deal, "quantity": one.amount,
                "price": gross / taken as f64, "year": self.calendar.year, "month": self.calendar.month_index,
            }));
        }
        Ok(taken)
    }

    /// One offer of a partner at its order month.
    #[allow(clippy::too_many_arguments)]
    fn run_offer(
        &self,
        world: &mut World,
        state: &mut TradeState,
        relation: &mut Value,
        entry: &Value,
        offer: &Value,
        used: &mut BTreeMap<String, i64>,
        traded: &mut Traded,
    ) -> Result<(), PriceError> {
        let city_id = text(&relation["cityId"], "partner id")?.to_owned();
        let (good, deal) = (text(&offer["good"], "good")?, text(&offer["merchantGood"], "deal good")?);
        let order = number(&offer["quantityPerOrder"], "quantity per order")?;
        let dealing = self.hubs_holding(world, deal)?;
        let receiving = self.hubs_holding(world, good)?;
        let waiting = Self::waiting(world, &dealing, deal);
        let mut room = 0;
        for hub in &receiving {
            room += self.hub_room(world, hub, good)?;
        }
        // The deals taken from a warehouse that also receives the good leave their room to it.
        let shared: Vec<String> = dealing.iter().filter(|hub| receiving.contains(hub)).cloned().collect();
        let freed = Self::waiting(world, &shared, deal);
        let reasons = [
            ("no_merchants", !receiving.is_empty() && room > 0),
            ("no_warehouse", receiving.is_empty()),
            ("warehouse_full", !receiving.is_empty() && room <= 0),
        ];
        let failures = Self::count_failures(relation, &IMPORT, good, waiting, &reasons)?;

        let share = order_share(self.catalogs, satisfaction(relation, "import", good)?)?;
        let ordered = (order * share).ceil() as i64;
        // What the warehouses can take bounds the delivery (the filing below counts on it); the law's limit and the deals on offer bound it too.
        let planned = ordered.min(waiting).min(room + freed).min(Self::room_under_limit(state, used, "import", good)?);
        let rate = self.duty(&self.duties.import, good)?;
        self.watch_customs(state, entry, &city_id, "import", good, rate)?;
        let ready = (waiting as f64 / order).min(1.0);
        let pricing = self.delivery(&city_id, offer, if planned > 0 { planned } else { order as i64 })?;

        let events = state.events_of(&city_id);
        let terms = &self.catalogs["trade"]["TRADE_IMPORT"];
        let failed = number(&terms["failedOrdersBeforeCease"], "failed orders")? as i64;
        let too_often = |reason: &str| failures[reason].as_i64().unwrap_or(0) >= failed;
        let ceiling = match self.home_price(world, good)? {
            Some(price) => price,
            None => self.reference(good)? * number(&terms["marketCeiling"], "market ceiling")?,
        };
        let ceases = if embargoes(&events).contains(&key("import", good)) {
            Some(("embargo", "city"))
        } else if partner_embargoes(&events, self.turn).contains(&key("import", good)) {
            Some(("partner_embargo", "partner"))
        } else if pricing.unit_sale > ceiling {
            Some(("unprofitable", "merchants"))
        } else {
            ["no_warehouse", "warehouse_full", "no_merchants"].into_iter().find(|reason| too_often(reason)).map(|reason| (reason, "merchants"))
        };
        self.keep_ceased(relation, &IMPORT, good, ceases)?;
        if ceases.is_some() || planned <= 0 {
            return self.review(relation, entry, &IMPORT, good, false, ready, rate);
        }
        let delivered = self.deliver(world, &city_id, offer, planned, traded)?;
        *used.entry(key("import", good)).or_default() += delivered;
        if delivered > 0 {
            relation["lastTradedTurn"] = json!(self.turn);
        }
        self.review(relation, entry, &IMPORT, good, delivered > 0, ready, rate)
    }

    /// The room an import may take in a hub: what the player's storage orders leave the good, and what is free less what the coming harvest
    /// will need.
    fn hub_room(&self, world: &World, hub_id: &str, good: &str) -> Result<i64, PriceError> {
        let hub = &world.buildings[hub_id];
        let (_, total_key) = self.hub_store(hub)?;
        let max = hub.max_stock.ok_or_else(|| error(format!("{hub_id} declares no maxStock")))?;
        let held = hub.stocks.get(total_key).copied().unwrap_or(0);

        let mut to_come = 0.0;
        for id in self.holders(world, "producer", good)? {
            let field = &world.buildings[id];
            let yearly = self.catalog.roles(&field.kind)?.iter().find(|entry| {
                entry["role"] == "producer"
                    && entry["periodLock"]["unit"] == "year"
                    && entry["categories"].as_array().is_some_and(|goods| goods.iter().any(|one| one == good))
            });
            let Some(entry) = yearly else { continue };
            let lock = text(&entry["periodLock"]["field"], "lock field")?;
            if !is_operational(self.catalog, field)? || field.locks.get(lock) == Some(&self.calendar.year) || field.first_harvest_year.is_some_and(|year| year > self.calendar.year) {
                continue;
            }
            let need = field.worker_need.unwrap_or(0);
            let staffed = if need > 0 { (field.workers.unwrap_or(0) as f64 / need as f64).min(1.0) } else { 1.0 };
            to_come += number(&entry["amount"], "yield")? * staffed;
        }
        let reserve = if to_come == 0.0 { 0 } else { (to_come / self.hubs_holding(world, good)?.len().max(1) as f64).ceil() as i64 };
        Ok((max - held - reserve).min(room_for(self.catalog, hub, good, &hub.stocks)?).max(0))
    }

    /// Takes the deals, books the delivery on the importers' accounts and files the goods in the hubs with room.
    fn deliver(&self, world: &mut World, city_id: &str, offer: &Value, quantity: i64, traded: &mut Traded) -> Result<i64, PriceError> {
        let (good, deal) = (text(&offer["good"], "good")?, text(&offer["merchantGood"], "deal good")?);
        let client = format!("city:{city_id}");
        // A deal that becomes its good keeps its place: each hub takes in what it had room for before the deals left, and as many as left it.
        let mut room_in = BTreeMap::new();
        for hub in self.hubs_holding(world, good)? {
            room_in.insert(hub.clone(), self.hub_room(world, &hub, good)?);
        }
        let (by_hub, lots) = self.take_for(world, deal, &client, quantity)?;
        for one in &by_hub {
            if let Some(room) = room_in.get_mut(&one.hub) {
                *room += one.amount;
            }
        }
        let taken: i64 = by_hub.iter().map(|one| one.amount).sum();
        if taken <= 0 {
            return Ok(0);
        }
        let delivery = self.delivery(city_id, offer, taken)?;
        let rate = self.duty(&self.duties.import, good)?;
        let houses = Self::houses(&lots)?;
        let weights: Vec<i64> = houses.iter().map(|(_, units)| *units).collect();
        let foreign = split(delivery.foreign, &weights);
        let transport = split(delivery.transport, &weights);
        let duty = split(delivery.duty, &weights);
        let margin = split(delivery.margin, &weights);
        let percent = (rate * 100.0 + 0.5).floor();

        // Each house's units, with the price of one as the house sells it to the hub, and what of them is left to file.
        let mut queue = Vec::new();
        for (index, (house, units)) in houses.iter().enumerate() {
            let account = self.business_account(world, house)?;
            let holder = Some((house.as_str(), account.as_str()));
            let bought = format!("Import {good} ← {city_id} ({units} unités)");
            Self::line(traded, format!("import_{good}"), foreign[index], holder, bought);
            let carried = format!("Transport {good} ← {city_id} ({units} unités)");
            Self::line(traded, format!("freight_{good}"), transport[index], holder, carried);
            let paid = format!("Douane import {good} ← {city_id} ({units} unités × {percent}%)");
            Self::line(traded, format!("duty_paid_import_{good}"), duty[index], holder, paid);
            let sale = cents(foreign[index] + transport[index] + duty[index] + margin[index]);
            queue.push((house.clone(), *units, sale / *units as f64));
        }
        let levied = format!("Douane import {good} ← {city_id} ({taken} unités × {percent}%)");
        Self::line(traded, format!("customs_import_{good}"), delivery.duty, None, levied);

        let mut remaining = taken;
        for hub in self.hubs_holding(world, good)? {
            if remaining <= 0 {
                break;
            }
            let amount = remaining.min(room_in[&hub]);
            if amount <= 0 {
                continue;
            }
            let building = world.buildings.get_mut(&hub).ok_or_else(|| error(format!("no building {hub}")))?;
            let (categories, total_key) = self.hub_store(building)?;
            add(&mut building.stocks, good, amount, &categories, total_key);
            let stock_after = building.stocks.get(good).copied().unwrap_or(0);
            deposit(world, &hub, good, &client, amount, stock_after)?;

            let mut to_place = amount;
            for (house, left, unit_price) in &mut queue {
                let units = (*left).min(to_place);
                if units <= 0 {
                    continue;
                }
                traded.rows.push(json!({
                    "transactionType": "source_to_hub", "fromId": house, "toId": hub, "foodType": good, "quantity": units,
                    "price": unit_price, "year": self.calendar.year, "month": self.calendar.month_index,
                }));
                *left -= units;
                to_place -= units;
            }
            remaining -= amount;
        }
        if remaining > 0 {
            return Err(error(format!("{remaining} {good} from {city_id} fit in no warehouse although the room was counted")));
        }
        Ok(taken)
    }
}
