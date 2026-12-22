//! Parity on the starter city itself (`tests/parity/prefabPrices.test.js`): what each seller charges at its first turn. On demand:
//! `PREFAB_PRICES_OUT=$PWD/tests/parity/reference/prefab-prices.json pnpm test tests/parity/prefabPrices`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use std::collections::BTreeMap;

use anoria_core::city::world_from_export;
use anoria_core::city_economy::{CityEconomy, CityFiles, Given};
use anoria_core::city_prices::{city_prices, open_prices};
use anoria_core::distribute::Households as _;
use anoria_core::journal::Journal;
use anoria_core::price::PriceCatalog;
use anoria_core::serving::Market as _;
use anoria_core::turn::Economy as _;
use common::*;

const PREFAB: &str = "src/shared/prefabs/anoria-tour-107";

#[test]
#[ignore = "needs the generated prices and the catalogs"]
fn the_starter_city_charges_what_the_js_charges() {
    let reference = read(&format!("{ROOT}/tests/parity/reference/prefab-prices.json"));
    let mut city = read(&format!("{ROOT}/{PREFAB}/city-2026-10-25-132501.json"));
    let transactions = read(&format!("{ROOT}/{PREFAB}/transactions-2026-10-25-132501.json"));
    city["config"]["hamletId"] = city["citizens"][0]["hamletId"].clone();
    let world = world_from_export(&city, &PriceCatalog::from_export(&catalogs()).expect("a complete catalog")).expect("a city");
    let prices = city_prices(&catalogs(), &world, &transactions, whole(&reference["turn"]), whole(&city["config"]["daysPerMonth"])).expect("prices");

    let mine: BTreeMap<(&str, &str, &str), i64> =
        prices.iter().map(|price| ((price.stage, price.building_id.as_str(), price.category.as_str()), price.price)).collect();
    let theirs: BTreeMap<(&str, &str, &str), i64> = list(&reference["prices"])
        .iter()
        .map(|price| ((text(price, "stage"), text(price, "buildingId"), text(price, "category")), centimes(&price["price"])))
        .collect();
    assert_eq!(mine, theirs);

    // What a turn is told: money, purchasing power, service order, what each lot costs.
    let mut journal = Journal::default();
    for name in ["journal", "flux-prives"] {
        for line in list(&read(&format!("{ROOT}/{PREFAB}/{name}-2026-10-25-132501.json"))["entries"]) {
            assert!(journal.record(line_of(line)));
        }
    }
    let figures = |name: &str| -> BTreeMap<String, f64> {
        reference[name].as_object().expect(name).iter().map(|(good, value)| (good.clone(), value.as_f64().expect("a figure"))).collect()
    };
    let given = Given { world_index: figures("worldIndex"), import_duty: figures("importDuty"), vat_rates: BTreeMap::new() };
    let catalogs = catalogs();
    let files = CityFiles { catalogs: &catalogs, city: &city, transactions: &transactions };
    let prices = open_prices(&catalogs, &world, &transactions, whole(&city["config"]["turn"]), whole(&city["config"]["daysPerMonth"]), None).expect("prices");
    let economy = CityEconomy::new(&files, &world, &journal, given, &prices).expect("an economy");

    for (house, funds) in reference["funds"].as_object().expect("funds") {
        assert_eq!(economy.funds_of(house).expect("funds"), centimes(funds), "the money of {house}");
    }
    let power = reference["power"].as_object().expect("power");
    assert!(!power.is_empty());
    for (buyer, spend) in power {
        let theirs = if spend == "Infinity" { i64::MAX } else { centimes(spend) };
        assert_eq!(economy.purchasing_power(buyer).expect("power"), theirs, "what {buyer} may spend");
    }
    let queue: Vec<&str> = list(&reference["queue"]).iter().map(|id| id.as_str().expect("an id")).collect();
    let mut asked: Vec<(&str, i64)> = queue.iter().map(|id| (*id, 1)).collect();
    asked.sort_unstable();
    assert_eq!(economy.order("lowestHealth", &asked).expect("an order"), queue);
    for lot in list(&reference["lots"]) {
        let (key, category) = (text(lot, "lotKey"), text(lot, "category"));
        let mine = economy.lot_price(&world, key, category, whole(&reference["turn"])).expect("a lot price");
        // An import's unit price is a share of a delivery: compared to a thousandth of a centime.
        let thousandths = |centimes: f64| (centimes * 1000.0).round() as i64;
        assert_eq!(mine.map(thousandths), lot["price"].as_f64().map(|euros| thousandths(euros * 100.0)), "the lot {key} of {category}");
    }
}
