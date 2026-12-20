//! Parity with the JS prices (docs/perf.language.plan.md, P3). On demand, once the cases and the catalogs are there:
//! `PRICES_OUT=$PWD/tests/parity/reference/prices.json pnpm test tests/parity/prices`, `pnpm catalog:export`, then `cargo test -- --ignored`.

mod common;

use anoria_core::price::{PriceCatalog, Stage};
use common::*;

#[test]
#[ignore = "needs the generated cases and the catalogs"]
fn the_prices_are_those_of_the_js() {
    let cases = read(&format!("{ROOT}/tests/parity/reference/prices.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");

    let chain = list(&cases["chain"]);
    assert!(!chain.is_empty());
    for case in chain {
        let stage = match text(case, "stage") {
            "producer" => Stage::Producer,
            "hub" => Stage::Hub,
            "distributor" => Stage::Distributor,
            other => panic!("a stage \"{other}\""),
        };
        let price = catalog.unit_price_at_stage(stage, text(case, "category")).expect("a price");
        assert_eq!(price, centimes(&case["price"]), "{case}");
        if !case["fromCost"].is_null() {
            assert_eq!(catalog.price_from_cost(stage, price).expect("a price"), centimes(&case["fromCost"]), "{case}");
        }
    }

    let imports = list(&cases["imports"]);
    assert!(!imports.is_empty());
    let figure = |case: &serde_json::Value, field: &str| case[field].as_f64().unwrap_or_else(|| panic!("no {field} in {case}"));
    for case in imports {
        let delivery = catalog
            .import_delivery(
                text(case, "cityId"),
                text(case, "good"),
                figure(case, "multiplier"),
                figure(case, "quantity"),
                figure(case, "dutyRate"),
                figure(case, "worldIndex"),
                centimes(&case["referencePrice"]),
            )
            .expect("a delivery");
        let parts =
            [delivery.foreign, delivery.transport, delivery.customs_value, delivery.duty, delivery.cost, delivery.margin, delivery.sale];
        let expected: Vec<i64> = list(&case["expected"]).iter().map(centimes).collect();
        assert_eq!(parts.to_vec(), expected, "{case}");
    }
}
