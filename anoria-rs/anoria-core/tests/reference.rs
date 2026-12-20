//! Parity with the JS (docs/perf.language.plan.md, P2): the Rust journal must give, from the reference's lines, the balances the JS fold wrote beside
//! them, then the same à-nouveaux as the JS purge, without moving a balance. The reference and the catalogs are generated and not in git, so the test is
//! run on demand, once they are there (`pnpm catalog:export`, and `tests/parity/purge.test.js` for the closings):
//! `cargo test -- --ignored` (`ANORIA_REFERENCE` names another file than the 30-day one).

mod common;

use std::collections::{BTreeMap, BTreeSet};

use anoria_core::closing::YEAR_CLOSING;
use anoria_core::entry::{CashFlow, Stamp};
use anoria_core::fold::LegsFold;
use anoria_core::journal::{Body, Journal, Line};
use common::*;
use serde_json::Value;

fn assert_balances(fold: &LegsFold, balances: &Value) {
    let balances = list(balances);
    assert!(!balances.is_empty());
    for scope in balances {
        let (hamlet, account) = (Some(text(scope, "hamletId")), optional_text(scope, "accountKey"));
        let totals: BTreeMap<&str, i64> =
            fold.totals_of(account, hamlet, None).into_iter().map(|(compte, total)| (compte, total.debit - total.credit)).collect();
        // A closing carries nets, and the charges and products under the carried result: the balance sheet accounts must keep theirs.
        for (compte, (debit, credit)) in pairs(&scope["totals"]) {
            if !compte.starts_with(['6', '7']) && compte != "12" {
                assert_eq!(totals.get(compte).copied().unwrap_or(0), debit - credit, "balance of {compte} of {account:?}");
            }
        }
        for (year, expected) in object(&scope["flows"]) {
            let flows: BTreeMap<&str, (i64, i64)> = fold
                .cash_flows_of(account, hamlet, anoria_core::fold::Span::Year(year.parse().expect("year")))
                .into_iter()
                .map(|(compte, CashFlow { r#in, out })| (compte, (r#in, out)))
                .collect();
            assert_eq!(flows, pairs(expected), "cash flows of {account:?} in year {year}");
        }
    }
}

fn assert_closing(line: &Line, expected: &Value) {
    let key = text(expected, "businessKey");
    let Body::Closed(entry, digest) = &line.body else {
        panic!("{key}: not a closing");
    };
    assert_eq!(line.business_key.as_deref(), Some(key));
    assert_eq!(line.turn, count(&expected["turn"]), "{key}");
    assert_eq!(line.amount, centimes(&expected["amount"]), "{key}");
    assert_eq!(line.description, text(expected, "description"), "{key}");
    assert_eq!(entry.hamlet_id(), text(expected, "hamletId"), "{key}");
    assert_eq!(entry.account_key(), account_of(expected).as_deref(), "{key}");
    assert_eq!(entry.legs(), legs_of(list(&expected["legs"])), "legs of {key}");

    let closing = &expected["closing"];
    let Stamp::Opening { cash_flows } = entry.stamp() else {
        panic!("{key}: not an à-nouveaux");
    };
    let flows: BTreeMap<&str, (i64, i64)> = cash_flows.iter().map(|(account, flow)| (account.as_str(), (flow.r#in, flow.out))).collect();
    let expected_flows: BTreeMap<&str, (i64, i64)> =
        object(&closing["cashFlows"]).iter().map(|(account, flow)| (account.as_str(), (whole(&flow["in"]), whole(&flow["out"])))).collect();
    assert_eq!(flows, expected_flows, "cash flows of {key}");

    let amounts = |value: &Value| object(value).iter().map(|(name, amount)| (name.clone(), centimes(amount))).collect::<BTreeMap<_, _>>();
    assert_eq!(digest.net, centimes(&closing["net"]), "net of {key}");
    assert_eq!(digest.result, centimes(&closing["result"]), "result of {key}");
    assert_eq!(digest.month_count as i64, whole(&closing["monthCount"]), "months of {key}");
    assert_eq!(digest.line_count as i64, whole(&closing["lineCount"]), "lines of {key}");
    assert_eq!(digest.by_type, amounts(&closing["byType"]), "totals per type of {key}");
    assert_eq!(digest.assets, amounts(&closing["assets"]), "assets of {key}");
    let built: BTreeMap<&str, (i64, i64, Option<&str>)> = digest
        .constructions
        .iter()
        .map(|(id, built)| (id.as_str(), (built.cost, i64::from(built.built_key), built.building_type.as_deref())))
        .collect();
    let expected_built: BTreeMap<&str, (i64, i64, Option<&str>)> = object(&closing["constructions"])
        .iter()
        .map(|(id, built)| (id.as_str(), (centimes(&built["cost"]), whole(&built["builtKey"]), optional_text(built, "type"))))
        .collect();
    assert_eq!(built, expected_built, "constructions of {key}");
}

#[test]
#[ignore = "needs the generated reference, its closings and the catalogs"]
fn the_journal_gives_what_the_js_gives() {
    let path = std::env::var("ANORIA_REFERENCE").unwrap_or_else(|_| format!("{ROOT}/tests/parity/reference/anoria-tour-107-30d.json"));
    let reference = read(&path);
    let purged = read(&path.replace(".json", ".purged.json"));
    let kept: BTreeSet<String> =
        list(&catalogs()["yearClosing"]["KEPT_BY_PURGE_TYPES"]).iter().map(|kind| kind.as_str().expect("a type").to_owned()).collect();

    let mut journal = Journal::default();
    for line in list(&reference["lines"]) {
        assert!(journal.record(line_of(line)), "a business key written twice: {line}");
    }
    assert_balances(journal.fold(), &reference["balances"]);

    let closed = journal.purge(0, &kept);
    let expected = list(&purged["closings"]);
    assert_eq!(closed, expected.len());
    let closings: Vec<&Line> = journal.lines().iter().filter(|line| line.kind == YEAR_CLOSING).collect();
    for (line, expected) in closings.into_iter().zip(expected) {
        assert_closing(line, expected);
    }
    assert_balances(journal.fold(), &reference["balances"]);
}
