//! Parity of the housing tax (`tests/parity/housingTax.test.js`): the same houses must write the same journal, line by line.
//! On demand: `TAX_OUT=$PWD/tests/parity/reference/housing-tax.json pnpm test tests/parity/housingTax`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use anoria_core::housing_tax::{Collection, Levy, Taxpayer, collect_housing_tax};
use anoria_core::journal::Journal;
use anoria_core::ledger::{Chart, Date};
use anoria_core::people::rental_value;
use anoria_core::price::PriceCatalog;
use common::*;
use serde_json::Value;

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_housing_tax_is_collected_as_in_js() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/housing-tax.json"));
    let catalogs = catalogs();
    let chart = Chart::from_json(&catalogs).expect("a chart");
    let residents_owe = catalogs["citizenStatuses"]["CITIZEN_STATUS_PROFILES"]["worker"]["accounting"]["paysHousingTax"]
        .as_bool()
        .expect("whether a worker pays the housing tax");
    let catalog = PriceCatalog::from_export(&catalogs).expect("a catalog");
    let lines = list(&scenario["lines"]);
    let mut journal = Journal::default();
    let mut checked = 0;

    for step in list(&scenario["steps"]) {
        let turn = count(&step["turn"]);
        let date = Date { turn, year: count(&step["year"]), month_index: count(&step["monthIndex"]) as u8 };
        let levy = Levy {
            rate: step["rate"].as_f64().expect("a rate"),
            residents_owe,
            has_collector: step["hasCollector"].as_bool().expect("a collector or not"),
        };
        let houses: Vec<Taxpayer> = list(&step["houses"])
            .iter()
            .map(|house| Taxpayer {
                id: text(house, "id").to_owned(),
                level: count(&house["level"]),
                residents: whole(&house["pop"]),
                rental_value: rental_value(&catalog, text(house, "type"), whole(&house["level"])).expect("a value"),
            })
            .collect();

        let collection = collect_housing_tax(&mut journal, &chart, "h1", date, &levy, &houses).expect("a collection");

        assert_eq!(collection == Collection::NoCollector, step["uncollected"].as_bool().expect("told or not"), "turn {turn}");
        let total = count(&step["lineCount"]) as usize;
        assert_eq!(journal.lines().len(), total, "lines at turn {turn}");
        for (line, expected) in journal.lines()[checked..].iter().zip(&lines[checked..total]) {
            let mut expected: Value = expected.clone();
            expected["hamletId"] = Value::from("h1");
            assert_eq!(line, &line_of(&expected), "a line of turn {turn}");
        }
        checked = total;
    }
    assert_eq!(checked, lines.len());
    assert!(checked > 40, "only {checked} lines compared");
}
