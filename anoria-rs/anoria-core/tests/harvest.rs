//! Parity with the JS production (docs/perf.language.plan.md, P3): the same buildings after the same months, building by building. On demand:
//! `HARVEST_OUT=$PWD/tests/parity/reference/harvest.json pnpm test tests/parity/harvest`, `pnpm catalog:export`, then `cargo test -- --ignored`.

mod common;

use std::collections::BTreeMap;

use anoria_core::harvest::{Conditions, Purchase, produce};
use anoria_core::price::{PriceCatalog, PriceError};
use anoria_core::serving::Market;
use anoria_core::world::{Building, Calendar, World};
use common::world::building_of;
use common::*;

/// The made-up prices of the JS scenario; no buyer outside the city.
struct KeyLengthPrices;

impl Market for KeyLengthPrices {
    fn lot_price(&self, _: &World, lot_key: &str, _: &str, _: i64) -> Result<Option<f64>, PriceError> {
        Ok(Some((lot_key.len() % 3) as f64))
    }
    fn external_clients(&self, _: &str) -> Vec<String> {
        Vec::new()
    }
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_harvest_does_what_the_js_does() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/harvest.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");
    let mut world = World { buildings: list(&scenario["start"]).iter().map(building_of).collect() };
    let order: Vec<&str> = list(&scenario["order"]).iter().map(|id| id.as_str().expect("an id")).collect();
    let mut conditions = Conditions::default();
    // The scenario says which deals are open, whatever waits.
    conditions.deal_volumes = list(&scenario["deals"]).iter().map(|good| (good.as_str().expect("a good").to_owned(), i64::MAX)).collect();
    let climate = scenario["yields"]["climate"].as_f64().expect("the climate");

    for month in list(&scenario["months"]) {
        let date = &month["calendar"];
        let calendar = Calendar {
            season: text(date, "season").to_owned(),
            month: text(date, "month").to_owned(),
            year: whole(&date["year"]),
            month_index: whole(&date["monthIndex"]),
            turn: whole(&date["turn"]),
            days_per_month: whole(&scenario["daysPerMonth"]),
        };
        conditions.yield_factors = order
            .iter()
            .flat_map(|id| world.buildings.get(*id))
            .flat_map(|building| catalog.roles(&building.kind).expect("roles"))
            .filter_map(|role| role["categories"][0].as_str())
            .map(|good| (("climate".to_owned(), good.to_owned()), climate))
            .collect();
        let mut bought: Vec<Purchase> = Vec::new();
        for id in &order {
            bought.extend(produce(&catalog, &mut world, &KeyLengthPrices, &calendar, &conditions, id).expect("produced"));
        }

        let expected: BTreeMap<String, Building> = list(&month["rows"]).iter().map(building_of).collect();
        assert_eq!(world.buildings.keys().collect::<Vec<_>>(), expected.keys().collect::<Vec<_>>(), "turn {}", calendar.turn);
        for (id, building) in &world.buildings {
            assert_eq!(building, &expected[id], "{id} at turn {}", calendar.turn);
        }
        let purchases: Vec<Purchase> = list(&month["purchases"])
            .iter()
            .map(|row| Purchase {
                buyer_id: text(row, "buyerId").to_owned(),
                hub_id: text(row, "hubId").to_owned(),
                category: text(row, "category").to_owned(),
                quantity: whole(&row["quantity"]),
            })
            .collect();
        assert_eq!(bought, purchases, "purchases of turn {}", calendar.turn);
    }
}
