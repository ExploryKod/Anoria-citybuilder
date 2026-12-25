//! Parity of the loan installments and of the minimum wage revaluation (`tests/parity/cityLoans.test.js`): the same loans must write the
//! same journal, line by line.
//! On demand: `LOANS_OUT=$PWD/tests/parity/reference/city-loans.json pnpm test tests/parity/cityLoans`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use anoria_core::city_loans::{CityLoan, pay_city_loans};
use anoria_core::journal::Journal;
use anoria_core::ledger::{Chart, Date, Request, record};
use anoria_core::rules::revalued_minimum_wage;
use common::*;
use serde_json::Value;

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn loans_and_the_minimum_wage_are_settled_as_in_js() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/city-loans.json"));
    let chart = Chart::from_json(&catalogs()).expect("a chart");
    let lines = list(&scenario["lines"]);
    let mut journal = Journal::default();
    let mut checked = 0;

    for step in list(&scenario["steps"]) {
        let turn = count(&step["turn"]);
        let date = Date { turn, year: count(&step["year"]), month_index: count(&step["monthIndex"]) as u8 };
        let funding = centimes(&step["funding"]);
        if funding > 0 {
            let request = Request {
                kind: "housing_tax".to_owned(),
                amount: funding,
                description: "Fonds".to_owned(),
                business_key: Some(format!("funding:{turn}")),
                ..Request::default()
            };
            record(&mut journal, &chart, "h1", date, request).expect("funds");
        }
        let loans: Vec<CityLoan> = list(&step["loans"])
            .iter()
            .map(|loan| CityLoan {
                id: text(loan, "id").to_owned(),
                kind: text(loan, "type").to_owned(),
                borrowed: centimes(&loan["total"]) - centimes(&loan["interest"]),
                yearly_rate: loan["interestRate"].as_f64().expect("a rate"),
                late_surcharge_rate: loan["lateSurchargeRate"].as_f64().expect("a surcharge"),
                turns_per_year: count(&loan["turnsPerYear"]),
                duration: count(&loan["duration"]),
                remaining_turns: count(&loan["remainingTurns"]),
                outstanding: centimes(&loan["amount"]),
                arrears_interest: centimes(&loan["arrearsInterest"]),
                lender_building_id: optional_text(loan, "lenderBuildingId").map(str::to_owned),
            })
            .collect();

        pay_city_loans(&mut journal, &chart, "h1", date, &loans).expect("installments");

        let total = count(&step["lineCount"]) as usize;
        assert_eq!(journal.lines().len(), total, "lines at turn {turn}");
        for (line, expected) in journal.lines()[checked..].iter().zip(&lines[checked..total]) {
            let mut expected: Value = expected.clone();
            expected["hamletId"] = Value::from("h1");
            assert_eq!(line, &line_of(&expected), "a line of turn {turn}");
        }
        checked = total;
    }
    assert!(checked > 400, "only {checked} lines compared");

    for wage in list(&scenario["wages"]) {
        let revalued = revalued_minimum_wage(centimes(&wage["current"]), wage["cost"].as_f64(), wage["ratio"].as_f64().expect("a ratio"));
        let expected = (!wage["to"].is_null()).then(|| centimes(&wage["to"]));
        assert_eq!(revalued.expect("a wage"), expected, "{wage}");
    }
}
