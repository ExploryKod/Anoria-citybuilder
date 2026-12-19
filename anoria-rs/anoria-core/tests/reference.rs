//! Parity with the JS (docs/perf.language.plan.md, P2): the Rust fold of the reference's lines must give the balances the
//! JS fold wrote beside them, to the centime. The reference is generated and not in git, so the test is run on demand:
//! `cargo test -- --ignored` (`ANORIA_REFERENCE` names another file than the 30-day one).

use std::collections::BTreeMap;

use anoria_core::entry::{CashFlow, Entry, Leg, Stamp, account_key};
use anoria_core::fold::LegsFold;
use serde_json::Value;

fn text<'a>(value: &'a Value, field: &str) -> &'a str {
    value[field].as_str().unwrap_or_else(|| panic!("`{field}` is no text in {value}"))
}

fn optional_text<'a>(value: &'a Value, field: &str) -> Option<&'a str> {
    match &value[field] {
        Value::Null => None,
        _ => Some(text(value, field)),
    }
}

fn whole(value: &Value) -> i64 {
    value.as_i64().unwrap_or_else(|| panic!("not a whole number: {value}"))
}

fn pairs(value: &Value) -> BTreeMap<&str, (i64, i64)> {
    let object = value.as_object().unwrap_or_else(|| panic!("not an object: {value}"));
    object.iter().map(|(key, pair)| (key.as_str(), (whole(&pair[0]), whole(&pair[1])))).collect()
}

/// `None` for an informative line, which moves nothing.
fn entry_of(line: &Value) -> Option<Entry> {
    let kind = text(line, "type");
    let Some(legs) = line["legs"].as_array() else {
        assert!(kind.starts_with("info_"), "the écriture \"{kind}\" carries no legs: {line}");
        return None;
    };
    let legs = legs
        .iter()
        .map(|leg| Leg { account: text(leg, "account").to_owned(), debit: whole(&leg["debit"]), credit: whole(&leg["credit"]) })
        .collect();
    assert_ne!(line["journal"], "AN", "this test does not read à-nouveaux yet: {line}");
    let year = u32::try_from(whole(&line["year"])).expect("year");
    let month = u8::try_from(whole(&line["month"])).expect("month");
    let key = account_key(optional_text(line, "accountBuildingId"), optional_text(line, "accountKind")).expect("account");
    Some(Entry::new(kind, text(line, "hamletId"), key, year, Stamp::Month(month), legs).expect("a balanced écriture"))
}

#[test]
#[ignore = "needs the generated reference"]
fn the_fold_gives_the_balances_of_the_js() {
    let path = std::env::var("ANORIA_REFERENCE")
        .unwrap_or_else(|_| concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/parity/reference/anoria-tour-107-30d.json").to_owned());
    let file = std::fs::read(&path).unwrap_or_else(|error| panic!("no reference at {path}: {error}"));
    let reference: Value = serde_json::from_slice(&file).expect("JSON");

    let mut fold = LegsFold::default();
    for line in reference["lines"].as_array().expect("lines") {
        if let Some(entry) = entry_of(line) {
            fold.add(&entry);
        }
    }

    let balances = reference["balances"].as_array().expect("balances: regenerate the reference");
    assert!(!balances.is_empty());
    for scope in balances {
        let (hamlet, account) = (Some(text(scope, "hamletId")), optional_text(scope, "accountKey"));
        let totals: BTreeMap<&str, (i64, i64)> =
            fold.totals_of(account, hamlet, None).into_iter().map(|(compte, total)| (compte, (total.debit, total.credit))).collect();
        assert_eq!(totals, pairs(&scope["totals"]), "totals of {account:?}");
        for (year, expected) in scope["flows"].as_object().expect("flows") {
            let flows: BTreeMap<&str, (i64, i64)> = fold
                .cash_flows_of(account, hamlet, year.parse().expect("year"))
                .into_iter()
                .map(|(compte, CashFlow { r#in, out })| (compte, (r#in, out)))
                .collect();
            assert_eq!(flows, pairs(expected), "cash flows of {account:?} in year {year}");
        }
    }
}
