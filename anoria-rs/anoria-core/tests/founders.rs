//! Parity of the days of the houses (`tests/parity/founders.test.js`): the same food gathered around the same houses, the same meals, the same hunger.
//! On demand: `FOUNDERS_OUT=$PWD/tests/parity/reference/founders.json pnpm test tests/parity/founders`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use std::collections::BTreeMap;

use anoria_core::employment::StaffingRule;
use anoria_core::city_row::building_of;
use anoria_core::founders::taxes_levied;
use anoria_core::meals::{MealsDay, feed_houses, provisions_for_groups, work_percent};
use anoria_core::people::Citizen;
use anoria_core::price::PriceCatalog;
use anoria_core::world::{Building, World};
use common::*;
use serde_json::{Value, json};

fn stocks_of(value: &Value) -> BTreeMap<String, i64> {
    object(value).iter().map(|(good, units)| (good.clone(), whole(units))).collect()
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
    let citizens: BTreeMap<String, Vec<Citizen>> =
        object(&scenario["people"]).iter().map(|(house, ids)| (house.clone(), list(ids).iter().map(citizen).collect())).collect();
    let max_groups = whole(catalog.figure("immigration", "EXPEDITION_MAX_GROUPS").expect("the groups of a journey"));
    let houses = ["camp", "house-1", "house-2"];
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
            for (house, delivered) in houses.iter().zip(list(&day["delivered"])) {
                let row = world.buildings.get_mut(*house).expect("a house");
                for (good, units) in stocks_of(delivered) {
                    *row.stocks.entry(good).or_default() += units;
                    *row.stocks.entry("food".to_owned()).or_default() += units;
                }
            }
            let foragers: Vec<i64> = list(&day["foragers"]).iter().map(whole).collect();
            let explorers: Vec<i64> = list(&day["explorers"]).iter().map(whole).collect();
            for at in [0, 1, 2] {
                // The journey, read by the reader of a row.
                let read = json!({ "id": "x", "type": "x", "x": 0, "y": 0, "roadCount": 0, "stocks": {}, "expedition": day["houses"][at]["expedition"] });
                let house = world.buildings.get_mut(houses[at]).expect("a house");
                house.expedition = building_of(&read).1.expedition;
                if at > 0 {
                    house.free_time = Some(BTreeMap::from([("forage".to_owned(), foragers[at]), ("explore".to_owned(), explorers[at])]));
                }
            }
            // The foragers and the explorer first, the others levy the taxes.
            let plan: Vec<StaffingRule> = list(&scenario["posts"])
                .iter()
                .map(|post| {
                    let kind = post.as_str().expect("a post").to_owned();
                    let limit = if post == &scenario["forager"] {
                        Some(foragers[0])
                    } else if post == &scenario["explorer"] {
                        Some(explorers[0])
                    } else {
                        None
                    };
                    StaffingRule { kind, priority: if limit.is_some() { 1 } else { 2 }, limit }
                })
                .collect();
            let fed = MealsDay {
                plan: &plan,
                season: text(day, "season"),
                month_number: whole(&day["monthNumber"]),
                turn: whole(&day["turn"]),
                days_per_month: whole(&game["daysPerMonth"]),
                can_die: game["canDie"] == true,
            };
            feed_houses(&catalog, &mut world, &citizens, &fed).expect("a day");

            for (house, expected) in houses.iter().zip(list(&day["houses"])) {
                let at = format!("{house}, game {number}, day {at}");
                let row = &world.buildings[*house];
                // Read by the reader of a row, the rest of which does not matter.
                let read = json!({ "id": house, "type": row.kind, "x": 0, "y": 0, "roadCount": 0, "stocks": {}, "mealTable": expected["table"] });
                assert_eq!(row.meal_table, building_of(&read).1.meal_table, "{at}");
                assert_eq!(row.stocks["food"], whole(&expected["food"]), "the market's food, {at}");
                let ate = &row.outcomes["lastConsumption"];
                let held = |stocks: BTreeMap<String, i64>| stocks.into_iter().filter(|(_, units)| *units > 0).collect::<BTreeMap<_, _>>();
                let packed = provisions_for_groups(&catalog, row, max_groups, citizens[*house].len() as i64 - 1, fed.days_per_month, fed.turn).expect("provisions");
                let by_js = &expected["provisions"];
                let packed_by_js = by_js.is_object().then(|| {
                    let read = json!({ "id": house, "type": row.kind, "x": 0, "y": 0, "roadCount": 0, "stocks": {}, "mealTable": by_js["fields"]["mealTable"] });
                    (whole(&by_js["groups"]), building_of(&read).1.meal_table.expect("a table"), held(stocks_of(&by_js["fields"]["stocks"])))
                });
                assert_eq!(packed.map(|(groups, table, stocks)| (groups, table, held(stocks))), packed_by_js, "the provisions, {at}");
                let by_js = &expected["consumption"];
                assert_eq!(
                    json!([ate.month, ate.demand as i64, ate.taken, ate.total_unfed, ate.categories_taken, ate.taken_by_category]),
                    json!([by_js["month"], by_js["demand"], by_js["taken"], by_js["totalUnfed"], by_js["categoriesTaken"], by_js["takenByCategory"]]),
                    "{at}"
                );
                assert_eq!(work_percent(&catalog, row.meal_table.as_ref()), Ok(whole(&expected["workPercent"])), "{at}");
            }
            for (piece, held) in list(&day["wild"]).iter().enumerate() {
                assert_eq!(world.buildings[&format!("piece-{piece}")].stocks, stocks_of(held), "piece {piece}, game {number}, day {at}");
            }
            // One founder is left at least for the taxes.
            if foragers[0] <= 3 {
                assert_eq!(taxes_levied(&catalog, &world, &plan).expect("a share"), whole(&day["houses"][0]["workPercent"]));
            }
            checked += 1;
        }
    }
    assert!(checked > 1000, "only {checked} days compared");
}
