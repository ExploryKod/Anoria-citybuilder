//! Parity of the citizen tax (`tests/parity/citizenTax.test.js`): the same houses must write the same journal, line by line.
//! On demand: `TAX_OUT=$PWD/tests/parity/reference/citizen-tax.json pnpm test tests/parity/citizenTax`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use anoria_core::citizen_tax::{Collection, Levy, Taxpayer, collect_citizen_taxes};
use anoria_core::journal::Journal;
use anoria_core::ledger::{Chart, Date};
use common::*;
use serde_json::Value;

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_citizen_tax_is_collected_as_in_js() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/citizen-tax.json"));
    let catalogs = catalogs();
    let chart = Chart::from_json(&catalogs).expect("a chart");
    let residents_owe = catalogs["citizenStatuses"]["CITIZEN_STATUS_PROFILES"]["worker"]["accounting"]["paysCitizenTax"]
        .as_bool()
        .expect("whether a worker pays the citizen tax");
    let lines = list(&scenario["lines"]);
    let mut journal = Journal::default();
    let mut checked = 0;

    for step in list(&scenario["steps"]) {
        let turn = count(&step["turn"]);
        let date = Date { turn, year: count(&step["year"]), month_index: count(&step["monthIndex"]) as u8 };
        let levy = Levy {
            per_capita: step["perCapita"].as_f64().expect("a tax"),
            residents_owe,
            has_collector: step["hasCollector"].as_bool().expect("a collector or not"),
        };
        let houses: Vec<Taxpayer> = list(&step["houses"])
            .iter()
            .map(|house| Taxpayer { id: text(house, "id").to_owned(), level: count(&house["level"]), residents: whole(&house["pop"]) })
            .collect();

        let collection = collect_citizen_taxes(&mut journal, &chart, "h1", date, &levy, &houses).expect("a collection");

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
