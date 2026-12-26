//! What a day changed, in the shapes the game stores it in: the journal's lines, the fields of the buildings' rows, the inhabitants.
//! A building is told by the fields that moved, so that what the core does not hold (a name, a player's setting) stays as the game has it.

use std::collections::BTreeMap;

use anoria_core::journal::{Body, Line};
use anoria_core::people::{Citizen, Citizens};
use anoria_core::rules::{Signal, WageMove};
use anoria_core::employment::SkillMarket;
use anoria_core::world::{Building, Outcome, ShortfallMonth, World};
use serde_json::{Map, Value, json};

/// A journal line as `db.journal` holds it; the journal code follows from the type, the game adds it.
pub fn line_json(line: &Line) -> Value {
    let (hamlet, account, year) = match &line.body {
        Body::Informative { hamlet_id, account_key, year } => (hamlet_id.as_str(), account_key.as_deref(), *year),
        Body::Posted(entry) | Body::Closed(entry, _) => (entry.hamlet_id(), entry.account_key(), entry.year()),
    };
    let mut row = json!({
        "type": line.kind, "turn": line.turn, "month": line.month, "year": year, "hamletId": hamlet,
        "amount": line.amount as f64 / 100.0, "description": line.description,
    });
    if let Some(account) = account {
        match account.split_once('/') {
            Some((building, kind)) => {
                row["accountBuildingId"] = building.into();
                row["accountKind"] = kind.into();
            }
            None => row["accountBuildingId"] = account.into(),
        }
    }
    let optional = [
        ("buildingInstanceId", &line.building_instance_id),
        ("businessKey", &line.business_key),
        ("counterpartyBuildingId", &line.counterparty),
        ("transactionId", &line.transaction_id),
        ("resource", &line.resource),
        ("loanId", &line.loan_id),
    ];
    for (field, value) in optional {
        if let Some(value) = value {
            row[field] = value.as_str().into();
        }
    }
    if let Some(shares) = line.shares {
        row["shares"] = (shares as f64 / 1_000_000.0).into();
    }
    if let Some(loan) = line.loan {
        row["loan"] = json!({ "interestRate": loan.interest_rate, "interestStartsAfterMonths": loan.interest_starts_after_months });
    }
    if let Some(entry) = line.entry() {
        row["legs"] = entry.legs().iter().map(|leg| json!({ "account": leg.account, "debit": leg.debit, "credit": leg.credit })).collect();
    }
    row
}

fn shortfall_month(month: &ShortfallMonth) -> Value {
    let by_need: Map<String, Value> = month
        .by_need
        .iter()
        .map(|(need, missed)| {
            let row = json!({ "unpaid": missed.unpaid, "shortage": missed.shortage, "turn": missed.turn, "dayUnpaid": missed.day_unpaid, "dayShortage": missed.day_shortage });
            (need.clone(), row)
        })
        .collect();
    json!({ "year": month.year, "monthIndex": month.month_index, "byNeed": by_need })
}

fn outcome(outcome: &Outcome) -> Value {
    json!({
        "month": outcome.month, "demand": outcome.demand, "taken": outcome.taken, "totalUnfed": outcome.total_unfed,
        "categoriesTaken": outcome.categories_taken, "takenByCategory": outcome.taken_by_category,
    })
}

fn map<T>(entries: &BTreeMap<String, T>, row: impl Fn(&T) -> Value) -> Value {
    Value::Object(entries.iter().map(|(key, value)| (key.clone(), row(value))).collect())
}

/// The fields of a building's row a day may move (`city_row.rs` reads them back). The workers count the sick, as the row does.
fn fields(building: &Building, is_house: bool) -> Map<String, Value> {
    let dated = |(year, month): (i64, i64)| json!({ "year": year, "monthIndex": month });
    let marks = &building.marks;
    let mut row = Map::new();
    let mut put = |field: &str, value: Value| {
        row.insert(field.to_owned(), value);
    };
    put("type", json!(building.kind));
    put("stocks", json!(building.stocks));
    for (field, period) in &building.locks {
        put(field, json!(period));
    }
    put("servedFlags", json!(building.served_flags));
    put("firstHarvestYear", json!(building.first_harvest_year));
    put("harvestWork", building.harvest_work.map_or(Value::Null, |(year, days)| json!({ "year": year, "days": days })));
    put("cycleState", map(&building.cycle_state, |state| json!({ "index": state.index, "value": state.value, "opened": state.opened })));
    put("activityShortfall", json!(building.shortfall));
    put("activityInputs", map(&building.inputs_taken, |taken| json!({ "year": taken.year, "monthIndex": taken.month_index, "takenByCategory": taken.by_category })));
    put("lots", json!(building.lots));
    put("clientDemand", map(&building.client_demand, |clients| {
        map(clients, |demand| json!({ "turn": demand.turn, "wanted": demand.wanted, "served": demand.served, "streak": demand.streak }))
    }));
    put("stockAges", map(&building.stock_ages, |batches| batches.iter().map(|(turn, units)| json!([turn, units])).collect()));
    put("unpaidByHub", json!(building.unpaid_by_hub));
    for (field, value) in &building.outcomes {
        put(field, outcome(value));
    }
    put("supplyShortfall", building.shortfall_of_supply.as_ref().map_or(Value::Null, |kept| {
        json!({ "current": shortfall_month(&kept.current), "previous": kept.previous.as_ref().map(shortfall_month) })
    }));
    put("serviceCutOff", building.cut_off.as_ref().map_or(Value::Null, |cut| json!({ "year": cut.year, "monthIndex": cut.month_index, "categories": cut.categories })));
    put("servedBy", json!(building.served_by));
    for (field, hub) in &building.links {
        put(field, json!(hub));
    }
    put("linkedDistributors", building.linked.iter().map(|link| json!({ "distributorId": link.distributor_id, "x": link.x, "y": link.y, "allocatedStocks": link.allocated })).collect());
    put("isCollecting", json!(marks.is_collecting));
    put("collectedByHub", json!(marks.collected_by_hub));
    put("distributorTooFar", json!(marks.distributor_too_far));
    put("noSourcesNearby", json!(marks.no_sources_nearby));
    put("saleWindowOpen", json!(marks.sale_window_open));
    put("unmetDemand", json!(marks.unmet_demand));
    put("lastTransaction", marks.last_transaction.map_or(Value::Null, dated));
    put("lastOutflow", marks.last_outflow.map_or(Value::Null, |(year, month, units)| json!({ "year": year, "monthIndex": month, "units": units })));
    put("transferRefusal", marks.transfer_refusal.as_ref().map_or(Value::Null, |(reason, category, turn)| json!({ "reason": reason, "category": category, "turn": turn })));
    put("collectionRefusals", marks.collection_refusals.as_ref().map_or(Value::Null, |said| {
        let goods = map(&said.goods, |(waiting, limits, turn)| json!({ "waiting": waiting, "limits": limits, "turn": turn }));
        json!({ "hubReason": said.hub_reason, "goods": goods })
    }));
    put("hubEmptying", json!(marks.hub_emptying));
    put("hubTransfers", building.hub_transfers.iter().map(|sent| json!({ "good": sent.good, "toId": sent.to_id, "units": sent.units, "state": sent.state })).collect());
    put("activityCollected", map(&marks.activity_collected, |(amount, turn)| json!({ "amount": amount, "turn": turn })));
    put("lastFailedSale", marks.failed_sale.as_ref().map_or(Value::Null, |failed| {
        json!({ "year": failed.year, "monthIndex": failed.month_index, "units": failed.units, "cause": failed.cause })
    }));
    put("carryOver", marks.carry_over.as_ref().map_or(Value::Null, |kept| json!({ "year": kept.year, "stocks": kept.stocks, "harvested": kept.harvested })));
    put("lastCollection", marks.last_collection.as_ref().map_or(Value::Null, |last| json!(last)));
    put("salesToHub", marks.sales_to_hub.iter().map(|sale| json!({ "year": sale.year, "productType": sale.category, "quantity": sale.quantity, "count": sale.count, "hubId": sale.hub_id })).collect());
    // A tent is a house of level 0.
    if is_house {
        put("level", json!(building.level));
        put("sickCount", json!(building.sick_count));
        put("invalidCount", json!(building.invalid_count));
        put("departures", map(&building.departures, |crisis| json!({ "of": crisis.of, "left": crisis.left, "count": crisis.count, "settledAt": crisis.settled_at })));
        put("repopulationBans", map(&building.repopulation_bans, |ban| json!({ "until": ban.until, "remaining": ban.remaining })));
        put("booking", building.booking.as_ref().map_or(Value::Null, |group| {
            json!({ "due": group.due, "count": group.count, "by": group.by, "cityId": group.city_id, "since": group.since })
        }));
        put("expedition", building.expedition.as_ref().map_or(Value::Null, |trip| {
            json!({ "citizenId": trip.citizen_id, "cityId": trip.city_id, "left": trip.left, "reaches": trip.reaches, "back": trip.back, "groups": trip.groups, "visited": trip.visited, "found": trip.found, "placeId": trip.place_id })
        }));
        put("expeditionWait", json!(building.expedition_wait));
        put("applicants", json!(building.applicants));
        put("livedInSince", json!(building.lived_in_since));
        put("wealthy", json!(building.wealthy));
        put("awaiting", building.awaiting.as_ref().map_or(Value::Null, |wait| json!({ "stage": wait.stage, "since": wait.since })));
        put("joblessSince", json!(building.jobless_since));
        for (field, moved) in [("movedIn", &building.moved_in), ("movedOut", &building.moved_out)] {
            if let Some(moved) = moved {
                put(field, match &moved.cause {
                    Some(cause) => json!({ "turn": moved.turn, "count": moved.count, "cause": cause, "causes": moved.causes }),
                    None => json!({ "turn": moved.turn, "count": moved.count }),
                });
            }
        }
        if let Some(dead) = &building.last_deaths {
            put("lastDeaths", json!({ "turn": dead.turn, "causes": dead.causes }));
        }
        if let Some(doing) = &building.free_time {
            put("freeTime", json!(doing));
        }
    }
    if let Some(table) = &building.meal_table {
        put("mealTable", json!({
            "fresh": table.fresh, "lastEaten": table.last_eaten, "reserve": table.reserve, "onTheWay": table.on_the_way, "brought": table.brought, "eaten": table.eaten, "hunger": table.hunger,
        }));
    }
    if let Some(workers) = building.workers {
        let absent: i64 = building.absent_sources.values().sum();
        let mut employees = json!({
            "worker": workers + absent, "workerSources": building.worker_sources, "absentSources": building.absent_sources, "appointedFrom": building.appointed_from, "worker_need": building.worker_need,
        });
        if let Some(staff) = &building.depot {
            employees["crews"] = staff.crews.iter().map(|crew| json!({ "role": crew.role(), "skill": crew.skill, "posts": crew.posts, "sources": crew.sources, "absent": crew.absent })).collect();
            employees["crewFloor"] = json!(staff.floor);
            employees["crewLevel"] = json!(staff.level);
        }
        put("employees", employees);
    }
    row
}

/// The fields that moved, building by building; `null` empties a field. `employees` is laid over the row's own.
pub fn buildings_changed(before: &World, after: &World, houses: &[String]) -> Map<String, Value> {
    let mut changed = Map::new();
    for (id, building) in &after.buildings {
        let is_house = houses.contains(id);
        let old = before.buildings.get(id).map(|building| fields(building, is_house)).unwrap_or_default();
        let new = fields(building, is_house);
        let mut patch: Map<String, Value> = new.iter().filter(|(field, value)| old.get(*field) != Some(*value)).map(|(field, value)| (field.clone(), value.clone())).collect();
        // A field that is gone (a link undone, a service no longer paid for) is emptied.
        patch.extend(old.keys().filter(|field| !new.contains_key(*field)).map(|field| (field.clone(), Value::Null)));
        if !patch.is_empty() {
            changed.insert(id.clone(), Value::Object(patch));
        }
    }
    changed
}

fn citizen(citizen: &Citizen) -> Value {
    json!({
        "id": citizen.id, "arrivalTurn": citizen.arrival_turn, "workplaceId": citizen.workplace_id,
        "constitution": { "convergence": citizen.convergence, "sensitivity": citizen.sensitivity },
        "health": citizen.health, "mentalHealth": citizen.mental_health, "severeMonths": citizen.severe_months, "invalid": citizen.invalid,
    })
}

/// Every resident of each house where something changed (an emptied house has none).
pub fn citizens_changed(before: &Citizens, after: &Citizens) -> Map<String, Value> {
    let none = Vec::new();
    before
        .keys()
        .chain(after.keys())
        .filter(|house| before.get(*house).unwrap_or(&none) != after.get(*house).unwrap_or(&none))
        .map(|house| (house.clone(), after.get(house).unwrap_or(&none).iter().map(citizen).collect()))
        .collect()
}

/// The wages a month moved, with the market each one answers (`DexieWageRateRepository`).
pub fn wages(moves: &[WageMove], market: &[SkillMarket]) -> Vec<Value> {
    moves
        .iter()
        .map(|moved| {
            let seen = market.iter().find(|one| one.skill == moved.skill && one.level == moved.level);
            let signal = match moved.signal {
                Signal::Shortage => "shortage",
                Signal::Slack => "slack",
                Signal::Balanced => "balanced",
            };
            json!({
                "skill": moved.skill, "level": moved.level, "amount": moved.amount as f64 / 100.0, "signal": signal,
                "jobs": seen.map(|one| one.jobs), "vacancies": seen.map(|one| one.vacancies), "idle": seen.map(|one| one.idle),
            })
        })
        .collect()
}
