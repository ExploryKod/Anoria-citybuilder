//! Parity of the founders' days (`tests/parity/founders.test.js`): the same food gathered around the same camp, the same meals, the same hunger.
//! On demand: `FOUNDERS_OUT=$PWD/tests/parity/reference/founders.json pnpm test tests/parity/founders`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use std::collections::BTreeMap;

use anoria_core::employment::StaffingRule;
use anoria_core::founders::{FoundersDay, feed_founders, taxes_levied};
use anoria_core::people::Citizen;
use anoria_core::price::PriceCatalog;
use anoria_core::world::{Building, FoundersTable, World};
use common::*;
use serde_json::{Value, json};

fn stocks_of(value: &Value) -> BTreeMap<String, i64> {
    object(value).iter().map(|(good, units)| (good.clone(), whole(units))).collect()
}

fn table_of(value: &Value) -> FoundersTable {
    FoundersTable {
        reserve: whole(&value["reserve"]),
        on_the_way: whole(&value["onTheWay"]),
        market_meals: whole(&value["marketMeals"]),
        brought: whole(&value["brought"]),
        hunger: stocks_of(&value["hunger"]),
    }
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_founders_live_the_same_days_as_in_js() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/founders.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a catalog");
    let citizen = |id: &Value| Citizen {
        id: id.as_str().expect("an id").to_owned(),
        arrival_turn: 0,
        convergence: 0.5,
        sensitivity: 1.0,
        workplace_id: None,
        health: 80.0,
        mental_health: 80.0,
        severe_months: 0,
        invalid: false,
    };
    let citizens = BTreeMap::from([("camp".to_owned(), list(&scenario["founders"]).iter().map(citizen).collect::<Vec<_>>())]);
    let mut checked = 0;
    for (number, game) in list(&scenario["games"]).iter().enumerate() {
        let mut world = World::default();
        for row in list(&game["start"]) {
            let building = Building {
                kind: text(row, "type").to_owned(),
                x: whole(&row["x"]),
                y: whole(&row["y"]),
                inhabitants: row["pop"].as_i64().unwrap_or(0),
                stocks: stocks_of(&row["stocks"]),
                ..Building::default()
            };
            world.buildings.insert(text(row, "instanceId").to_owned(), building);
        }
        for (at, day) in list(&game["days"]).iter().enumerate() {
            let camp = world.buildings.get_mut("camp").expect("the camp");
            for (good, units) in stocks_of(&day["delivered"]) {
                *camp.stocks.entry(good).or_default() += units;
                *camp.stocks.entry("food".to_owned()).or_default() += units;
            }
            // The foragers first, the others levy the taxes.
            let plan: Vec<StaffingRule> = list(&scenario["posts"])
                .iter()
                .map(|post| {
                    let forager = post == &scenario["forager"];
                    let kind = post.as_str().expect("a post").to_owned();
                    let limit = if forager { Some(whole(&day["foragers"])) } else { None };
                    StaffingRule { kind, priority: if forager { 1 } else { 2 }, limit }
                })
                .collect();
            let fed = FoundersDay {
                plan: &plan,
                season: text(day, "season"),
                month_index: whole(&day["monthIndex"]),
                days_per_month: whole(&game["daysPerMonth"]),
                can_die: game["canDie"] == true,
            };
            feed_founders(&catalog, &mut world, &citizens, &fed).expect("a day");

            let camp = &world.buildings["camp"];
            assert_eq!(camp.founders_table, Some(table_of(&day["table"])), "game {number}, day {at}");
            assert_eq!(camp.stocks["food"], whole(&day["food"]), "the market's food, game {number}, day {at}");
            let ate = &camp.outcomes["lastConsumption"];
            assert_eq!(
                json!([ate.month, ate.demand as i64, ate.taken, ate.total_unfed, ate.categories_taken, ate.taken_by_category]),
                json!([
                    day["consumption"]["month"], day["consumption"]["demand"], day["consumption"]["taken"], day["consumption"]["totalUnfed"],
                    day["consumption"]["categoriesTaken"], day["consumption"]["takenByCategory"]
                ])
            );
            for (piece, held) in list(&day["wild"]).iter().enumerate() {
                assert_eq!(world.buildings[&format!("piece-{piece}")].stocks, stocks_of(held), "piece {piece}, game {number}, day {at}");
            }
            if whole(&day["foragers"]) <= 4 {
                assert_eq!(taxes_levied(&catalog, &world, &plan).expect("a share"), whole(&day["workPercent"]));
            }
            checked += 1;
        }
    }
    assert!(checked > 1000, "only {checked} days compared");
}
