//! Reading a building row of the game as the core's building. A field that is there and of the wrong shape stops the load, naming it.

use std::collections::BTreeMap;

use serde_json::{Map, Value};

use crate::depots::{Crew, DepotStaff};
use crate::serving::{ClientSetting, Demand};
use crate::world::{
    Awaiting, Ban, Booking, Building, CarryOver, CollectionRefusals, Crisis, CutOff, CycleState, Deaths, Expedition, FailedSale, MealTable, HubLink, InputsTaken, Marks, Missed, Move, Outcome, SaleToHub,
    HubTransfer, ShortfallMonth, Shortfalls, StorageOrder,
};

fn text<'a>(value: &'a Value, field: &str) -> &'a str {
    value[field].as_str().unwrap_or_else(|| panic!("`{field}` is no text in {value}"))
}

fn whole(value: &Value) -> i64 {
    value.as_i64().unwrap_or_else(|| panic!("not a whole number: {value}"))
}

fn object(value: &Value) -> &Map<String, Value> {
    value.as_object().unwrap_or_else(|| panic!("not an object: {value}"))
}

fn list(value: &Value) -> &[Value] {
    value.as_array().unwrap_or_else(|| panic!("not a list: {value}"))
}

/// An object of the row as a map; nothing when the row has no such field.
pub fn map_of<T>(value: &Value, read: impl Fn(&Value) -> T) -> BTreeMap<String, T> {
    value.as_object().into_iter().flatten().map(|(key, item)| (key.clone(), read(item))).collect()
}

fn move_of(value: &Value) -> Option<Move> {
    let count = value["count"].as_i64()?;
    let cause = value["cause"].as_str().map(str::to_owned);
    // Those who left say every distress they were in, those who came none.
    let causes = if cause.is_some() { list(&value["causes"]).iter().map(named).collect() } else { Vec::new() };
    Some(Move { turn: whole(&value["turn"]), count, cause, causes })
}

fn named(value: &Value) -> String {
    value.as_str().unwrap_or_else(|| panic!("not a name: {value}")).to_owned()
}

fn names(value: &Value) -> Vec<String> {
    value.as_array().into_iter().flatten().map(|name| name.as_str().expect("an id").to_owned()).collect()
}

fn shortfall_month(value: &Value) -> ShortfallMonth {
    ShortfallMonth {
        year: whole(&value["year"]),
        month_index: whole(&value["monthIndex"]),
        by_need: map_of(&value["byNeed"], |missed| Missed {
            unpaid: whole(&missed["unpaid"]),
            shortage: whole(&missed["shortage"]),
            turn: missed["turn"].as_i64(),
            day_unpaid: whole(&missed["dayUnpaid"]),
            day_shortage: whole(&missed["dayShortage"]),
        }),
    }
}

/// A field of the row that may be absent or null.
fn given<'v>(row: &'v Value, field: &str) -> Option<&'v Value> {
    row.get(field).filter(|value| !value.is_null())
}

fn marks_of(row: &Value) -> Marks {
    let dated = |value: &Value| (whole(&value["year"]), whole(&value["monthIndex"]));
    Marks {
        is_collecting: row["isCollecting"] == true,
        collected_by_hub: row["collectedByHub"] == true,
        distributor_too_far: row["distributorTooFar"] == true,
        no_sources_nearby: row["noSourcesNearby"] == true,
        sale_window_open: row["saleWindowOpen"] == true,
        unmet_demand: row["unmetDemand"].as_i64().unwrap_or(0),
        last_transaction: given(row, "lastTransaction").map(dated),
        last_outflow: given(row, "lastOutflow").map(|out| (dated(out).0, dated(out).1, whole(&out["units"]))),
        transfer_refusal: given(row, "transferRefusal")
            .map(|said| (text(said, "reason").to_owned(), text(said, "category").to_owned(), whole(&said["turn"]))),
        collection_refusals: given(row, "collectionRefusals").map(|said| CollectionRefusals {
            hub_reason: said["hubReason"].as_str().map(str::to_owned),
            goods: map_of(&said["goods"], |good| (whole(&good["waiting"]), map_of(&good["limits"], whole), whole(&good["turn"]))),
        }),
        hub_emptying: map_of(&row["hubEmptying"], |state| state.as_str().expect("a state").to_owned()),
        activity_collected: map_of(&row["activityCollected"], |done| (whole(&done["amount"]), whole(&done["turn"]))),
        failed_sale: given(row, "lastFailedSale").map(|failed| FailedSale {
            year: dated(failed).0,
            month_index: dated(failed).1,
            units: whole(&failed["units"]),
            cause: text(failed, "cause").to_owned(),
        }),
        carry_over: given(row, "carryOver").map(|kept| CarryOver {
            year: whole(&kept["year"]),
            stocks: map_of(&kept["stocks"], whole),
            harvested: map_of(&kept["harvested"], whole),
        }),
        last_collection: given(row, "lastCollection").map(|last| map_of(last, whole)),
        sales_to_hub: row["salesToHub"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|sale| SaleToHub {
                year: whole(&sale["year"]),
                category: text(sale, "productType").to_owned(),
                quantity: whole(&sale["quantity"]),
                count: whole(&sale["count"]),
                hub_id: text(sale, "hubId").to_owned(),
            })
            .collect(),
    }
}

pub fn building_of(row: &Value) -> (String, Building) {
    let building = Building {
        kind: text(row, "type").to_owned(),
        x: whole(&row["x"]),
        y: whole(&row["y"]),
        road_count: whole(&row["roadCount"]),
        workers: row["worker"].as_i64(),
        worker_need: row["workerNeed"].as_i64(),
        stocks: map_of(&row["stocks"], whole),
        // The fields of its own that hold the period they last ran in.
        locks: object(row)
            .iter()
            .filter(|(field, key)| field.starts_with("last") && key.is_number())
            .map(|(field, key)| (field.clone(), whole(key)))
            .collect(),
        served_flags: map_of(&row["servedFlags"], whole),
        first_harvest_year: row["firstHarvestYear"].as_i64(),
        harvest_work: given(row, "harvestWork").map(|work| (whole(&work["year"]), whole(&work["days"]))),
        cycle_state: map_of(&row["cycleState"], |state| CycleState {
            index: whole(&state["index"]) as usize,
            value: state["value"].as_f64().expect("a value"),
            opened: state["opened"].as_bool().expect("opened"),
        }),
        shortfall: map_of(&row["activityShortfall"], |short| short.as_bool().expect("a shortfall")),
        inputs_taken: row["activityInputs"]
            .as_object()
            .into_iter()
            .flatten()
            .filter(|(_, taken)| !taken.is_null())
            .map(|(category, taken)| {
                let taken = InputsTaken {
                    year: whole(&taken["year"]),
                    month_index: whole(&taken["monthIndex"]),
                    by_category: map_of(&taken["takenByCategory"], whole),
                };
                (category.clone(), taken)
            })
            .collect(),
        lots: map_of(&row["lots"], |lots| map_of(lots, whole)),
        client_demand: map_of(&row["clientDemand"], |clients| {
            map_of(clients, |demand| Demand {
                turn: whole(&demand["turn"]),
                wanted: whole(&demand["wanted"]),
                served: whole(&demand["served"]),
                streak: whole(&demand["streak"]),
            })
        }),
        client_priorities: map_of(&row["clientPriorityByGood"], |saved| ClientSetting {
            order: names(&saved["order"]),
            disabled: names(&saved["disabled"]),
            clients_only: saved["clientsOnly"].as_bool(),
            only_client_type: saved["onlyClientType"].as_str().map(str::to_owned),
        }),
        max_stock: row["maxStock"].as_i64(),
        storage_orders: map_of(&row["hubStorageOrders"], |order| StorageOrder {
            mode: text(order, "mode").to_owned(),
            max_percent: whole(&order["maxPercent"]),
        }),
        storage_priority: names(&row["hubStoragePriority"]),
        hub_transfers: row["hubTransfers"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|sent| HubTransfer {
                good: text(sent, "good").to_owned(),
                to_id: text(sent, "toId").to_owned(),
                units: whole(&sent["units"]),
                state: text(sent, "state").to_owned(),
            })
            .collect(),
        stock_ages: map_of(&row["stockAges"], |batches| {
            list(batches).iter().map(|batch| (whole(&batch[0]) as u32, whole(&batch[1]))).collect()
        }),
        unpaid_by_hub: row["unpaidByHub"] == true,
        inhabitants: row["pop"].as_i64().unwrap_or(0),
        outcomes: object(row)
            .iter()
            .filter(|(_, value)| value.get("totalUnfed").is_some())
            .map(|(field, value)| {
                let outcome = Outcome {
                    month: whole(&value["month"]),
                    demand: value["demand"].as_f64().expect("a demand"),
                    taken: whole(&value["taken"]),
                    total_unfed: whole(&value["totalUnfed"]),
                    categories_taken: names(&value["categoriesTaken"]),
                    taken_by_category: map_of(&value["takenByCategory"], whole),
                };
                (field.clone(), outcome)
            })
            .collect(),
        shortfall_of_supply: row.get("supplyShortfall").filter(|stored| !stored.is_null()).map(|stored| Shortfalls {
            current: shortfall_month(&stored["current"]),
            previous: (!stored["previous"].is_null()).then(|| shortfall_month(&stored["previous"])),
        }),
        cut_off: row.get("serviceCutOff").filter(|cut| !cut.is_null()).map(|cut| CutOff {
            year: whole(&cut["year"]),
            month_index: whole(&cut["monthIndex"]),
            categories: names(&cut["categories"]),
        }),
        served_by: map_of(&row["servedBy"], |by| by.as_str().expect("an id").to_owned()),
        links: object(row)
            .iter()
            .filter(|(field, _)| field.ends_with("HubId"))
            .filter_map(|(field, hub)| hub.as_str().map(|hub| (field.clone(), hub.to_owned())))
            .collect(),
        linked: row["linkedDistributors"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|link| HubLink {
                distributor_id: text(link, "distributorId").to_owned(),
                x: whole(&link["x"]),
                y: whole(&link["y"]),
                allocated: map_of(&link["allocatedStocks"], whole),
            })
            .collect(),
        marks: marks_of(row),
        planted: row["planted"] == true,
        level: row["level"].as_i64().unwrap_or(0),
        worker_sources: map_of(&row["workerSources"], whole),
        absent_sources: map_of(&row["absentSources"], whole),
        appointed_from: map_of(&row["appointedFrom"], whole),
        sick_count: row["sickCount"].as_i64().unwrap_or(0),
        invalid_count: row["invalidCount"].as_i64().unwrap_or(0),
        departures: map_of(&row["departures"], |crisis| Crisis {
            of: whole(&crisis["of"]),
            left: whole(&crisis["left"]),
            count: whole(&crisis["count"]),
            settled_at: whole(&crisis["settledAt"]),
        }),
        repopulation_bans: map_of(&row["repopulationBans"], |ban| Ban { until: whole(&ban["until"]), remaining: whole(&ban["remaining"]) }),
        booking: row.get("booking").filter(|booking| !booking.is_null()).map(|booking| Booking {
            due: whole(&booking["due"]),
            count: whole(&booking["count"]),
            by: named(&booking["by"]),
            city_id: booking["cityId"].as_str().map(str::to_owned),
            since: whole(&booking["since"]),
        }),
        expedition: row.get("expedition").filter(|trip| !trip.is_null()).map(|trip| Expedition {
            citizen_id: named(&trip["citizenId"]),
            city_id: named(&trip["cityId"]),
            left: whole(&trip["left"]),
            reaches: whole(&trip["reaches"]),
            back: whole(&trip["back"]),
            groups: whole(&trip["groups"]),
            visited: whole(&trip["visited"]),
            found: whole(&trip["found"]),
            place_id: trip["placeId"].as_str().map(str::to_owned),
        }),
        expedition_wait: row["expeditionWait"].as_str().map(str::to_owned),
        applicants: map_of(&row["applicants"], whole),
        lived_in_since: row["livedInSince"].as_i64(),
        wealthy: row["wealthy"] == true,
        awaiting: row.get("awaiting").filter(|wait| !wait.is_null()).map(|wait| Awaiting { stage: wait["stage"].as_str().unwrap_or_else(|| panic!("a rich household waits for nothing named: {wait}")).to_owned(), since: whole(&wait["since"]) }),
        jobless_since: row["joblessSince"].as_i64(),
        moved_in: move_of(&row["movedIn"]),
        moved_out: move_of(&row["movedOut"]),
        last_deaths: row.get("lastDeaths").filter(|dead| !dead.is_null()).map(|dead| Deaths { turn: whole(&dead["turn"]), causes: map_of(&dead["causes"], whole) }),
        free_time: row.get("freeTime").filter(|doing| !doing.is_null()).map(|doing| map_of(doing, whole)),
        meal_table: row.get("mealTable").filter(|table| !table.is_null()).map(|table| MealTable {
            fresh: map_of(&table["fresh"], |batches| batches.as_array().expect("the batches of a wild food").iter().map(whole).collect()),
            reserve: map_of(&table["reserve"], whole),
            on_the_way: map_of(&table["onTheWay"], whole),
            brought: map_of(&table["brought"], whole),
            eaten: map_of(&table["eaten"], whole),
            last_eaten: map_of(&table["lastEaten"], whole),
            hunger: map_of(&table["hunger"], whole),
        }),
        depot: row["crews"].as_array().map(|crews| DepotStaff {
            crews: crews
                .iter()
                .map(|crew| Crew {
                    organiser: text(crew, "role") == "organiser",
                    skill: text(crew, "skill").to_owned(),
                    posts: whole(&crew["posts"]),
                    sources: map_of(&crew["sources"], whole),
                    absent: map_of(&crew["absent"], whole),
                })
                .collect(),
            floor: map_of(&row["crewFloor"], whole),
            level: whole(&row["crewLevel"]),
        }),
    };
    (text(row, "id").to_owned(), building)
}
