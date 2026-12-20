//! Parity with the JS price book (docs/perf.language.plan.md, P3). On demand, once the cases and the catalogs are there:
//! `BOOK_OUT=$PWD/tests/parity/reference/price-book.json pnpm test tests/parity/priceBook`, `pnpm catalog:export`, then `cargo test -- --ignored`.

mod common;

use std::collections::BTreeMap;

use anoria_core::ages;
use anoria_core::book::{Costing, Inflow, Period, PriceBook, scarcity_factor};
use anoria_core::price::{PriceCatalog, PriceError, Stage};
use common::*;
use serde_json::Value;

fn float(value: &Value) -> f64 {
    value.as_f64().unwrap_or_else(|| panic!("not a number: {value}"))
}

fn figures(value: &Value) -> BTreeMap<String, f64> {
    object(value).iter().map(|(name, figure)| (name.clone(), float(figure))).collect()
}

fn batches(value: &Value) -> ages::Batches {
    list(value).iter().map(|batch| (count(&batch[0]), whole(&batch[1]))).collect()
}

fn assert_answer(given: Result<i64, PriceError>, expected: &Value, case: &Value) {
    match given {
        Ok(price) => assert_eq!(Some(price), expected.get("price").map(centimes), "{case}"),
        Err(error) => assert!(expected["refused"] == true, "{error}: {case}"),
    }
}

#[test]
#[ignore = "needs the generated cases and the catalogs"]
fn the_price_book_gives_what_the_js_gives() {
    let file = read(&format!("{ROOT}/tests/parity/reference/price-book.json"));
    let catalogs = catalogs();
    let catalog = PriceCatalog::from_export(&catalogs).expect("a complete catalog");
    let period = Period { year: count(&file["period"]["year"]), month_index: count(&file["period"]["monthIndex"]) };
    let turn = count(&file["turn"]);
    let days = count(&file["daysPerMonth"]);
    let stock_ages = batches(&file["ages"]);

    let inflows: Vec<Inflow> = list(&file["inflows"])
        .iter()
        .map(|row| Inflow {
            buyer_id: text(row, "buyerId").to_owned(),
            category: text(row, "category").to_owned(),
            stage: if text(row, "stage") == "hub" { Stage::Hub } else { Stage::Distributor },
            quantity: float(&row["quantity"]),
            amount: float(&row["amount"]),
        })
        .collect();
    let costing = Costing {
        wage_by_skill: figures(&file["costing"]["wageBySkill"]),
        maintenance_by_type: figures(&file["costing"]["maintenanceByType"]),
        employer_contribution_rate: float(&file["costing"]["employerContributionRate"]),
    };
    let mut book = PriceBook::default();
    book.open(period, &inflows, costing, figures(&file["scarcity"]));

    let cases = list(&file["cases"]);
    assert!(!cases.is_empty());
    for case in cases {
        let (kind, category) = (text(case, "type"), text(case, "category"));
        let selling = book.selling_price(&catalog, kind, kind, category, period);
        assert_answer(selling.clone(), &case["selling"], case);
        assert_answer(book.stock_unit_cost(&catalog, kind, kind, category, period), &case["stock"], case);
        for (expected, nth) in list(&case["fresh"]).iter().zip([0, 2, 5, 9]) {
            let base = selling.clone().expect("a price");
            assert_answer(PriceBook::fresh_unit_price(&catalog, base, kind, category, &stock_ages, nth, turn, days), expected, case);
        }
    }

    for case in list(&file["agesCases"]) {
        let amount = whole(&case["amount"]);
        assert_eq!(ages::reconcile(&stock_ages, amount, turn), batches(&case["reconciled"]), "{case}");
        let (taken, rest) = ages::take_oldest(&stock_ages, amount);
        assert_eq!((taken, rest), (batches(&case["taken"]["taken"]), batches(&case["taken"]["rest"])), "{case}");
        let (kept, lost) = ages::expire(&stock_ages, turn, (amount * 8) as f64);
        assert_eq!((kept, lost), (batches(&case["expired"]["kept"]), whole(&case["expired"]["lost"])), "{case}");
    }

    let response = &catalogs["scarcity"]["SCARCITY_RESPONSE"];
    for case in list(&file["scarcityCases"]) {
        let factor = scarcity_factor(
            float(&case["gap"]),
            float(&response["slopeShort"]),
            float(&response["slopeGlut"]),
            float(&response["floor"]),
            float(&response["cap"]),
        );
        assert_eq!(factor, float(&case["factor"]), "{case}");
    }
}
