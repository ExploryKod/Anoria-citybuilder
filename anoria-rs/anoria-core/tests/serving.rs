//! Parity with how the JS hubs serve (docs/perf.language.plan.md, P3): the same lots and demands after each of a few thousand drawn
//! operations. On demand: `SERVING_OUT=$PWD/tests/parity/reference/serving.json pnpm test tests/parity/hubServing`, `pnpm catalog:export`,
//! then `cargo test -- --ignored`.

mod common;

use anoria_core::price::{PriceCatalog, PriceError};
use anoria_core::serving::{self, Market};
use anoria_core::world::World;
use common::world::building_of;
use common::*;
use serde_json::Value;

/// The prices the JS drew, by good and lot, and the buyers outside the city.
struct Drawn<'v> {
    prices: &'v Value,
    external: &'v Value,
}

impl Market for Drawn<'_> {
    fn lot_price(&self, _: &World, lot_key: &str, category: &str, _: i64) -> Result<Option<f64>, PriceError> {
        // A lot the JS never priced would mean the two sides disagree about which lots there are.
        let price = object(self.prices).get(&format!("{category} {lot_key}"));
        Ok(price.unwrap_or_else(|| panic!("the JS never priced {category} {lot_key}")).as_f64())
    }
    fn external_clients(&self, category: &str) -> Vec<String> {
        list(&self.external[category]).iter().map(|id| id.as_str().expect("an id").to_owned()).collect()
    }
}

fn takes_of(value: &Value) -> Vec<(String, i64)> {
    list(value).iter().map(|take| (text(take, "key").to_owned(), whole(&take["amount"]))).collect()
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_hubs_serve_as_the_js_hubs_do() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/serving.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");
    let mut world = World { buildings: list(&scenario["start"]).iter().map(building_of).collect() };
    let market = Drawn { prices: &scenario["prices"], external: &scenario["external"] };

    for (index, operation) in list(&scenario["operations"]).iter().enumerate() {
        let (kind, hub, good) = (text(operation, "kind"), text(operation, "hubId"), text(operation, "good"));
        let turn = whole(&operation["turn"]);
        let other = optional_text(operation, "other");
        let amount = whole(&operation["amount"]);
        let set_stock = |world: &mut World, id: &str, change: i64| {
            let stock = &mut world.buildings.get_mut(id).expect("a hub").stocks;
            *stock.entry(good.to_owned()).or_default() += change;
        };
        let at = format!("operation {index} ({kind} {good} at {hub})");
        match (kind, other) {
            ("deposit", Some(producer)) => {
                set_stock(&mut world, hub, amount);
                let after = world.buildings[hub].stocks[good];
                serving::deposit(&mut world, hub, good, producer, amount, after).expect("a delivery");
            }
            ("demand", Some(client)) => {
                serving::record_demand(&mut world, hub, good, client, turn, amount, whole(&operation["served"])).expect("a demand");
            }
            ("take", Some(client)) => {
                let takes = serving::take(&catalog, &mut world, &market, hub, good, client, amount, turn).expect("a take");
                assert_eq!(takes, takes_of(&operation["takes"]), "{at}");
                set_stock(&mut world, hub, -takes.iter().map(|(_, amount)| amount).sum::<i64>());
            }
            ("available", Some(client)) => {
                let available = serving::available_to(&catalog, &world, &market, hub, good, client, turn).expect("what is there");
                assert_eq!(available, amount, "{at}");
            }
            ("move", Some(to)) => {
                let moved = serving::move_lots(&mut world, hub, to, good, amount).expect("a move");
                assert_eq!(moved, takes_of(&operation["takes"]), "{at}");
                let total: i64 = moved.iter().map(|(_, amount)| amount).sum();
                set_stock(&mut world, hub, -total);
                set_stock(&mut world, to, total);
            }
            ("spoil", _) => {
                world.buildings.get_mut(hub).expect("a hub").stocks.insert(good.to_owned(), amount);
            }
            _ => panic!("unknown {at}"),
        }
        for row in list(&operation["after"]) {
            let (id, expected) = building_of(row);
            let building = &world.buildings[&id];
            assert_eq!(building.lots, expected.lots, "lots of {id}, {at}");
            assert_eq!(building.client_demand, expected.client_demand, "demand on {id}, {at}");
            assert_eq!(building.stocks.get(good).unwrap_or(&0), expected.stocks.get(good).unwrap_or(&0), "stock of {id}, {at}");
        }
    }
}
