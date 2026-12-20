//! Parity with the JS month closing (docs/perf.language.plan.md, P2): from the same journal, stocks and buildings, the same lines, step by step, a
//! purge in the middle. On demand, once the scenario and the catalogs are there:
//! `MONTH_CLOSING_OUT=$PWD/tests/parity/reference/month-closing.json pnpm test tests/parity/monthClosing`, `pnpm catalog:export`,
//! then `cargo test -- --ignored`.

mod common;

use std::collections::{BTreeMap, BTreeSet};

use anoria_core::journal::{Journal, Line};
use anoria_core::month_closing::{Building, ClosingCatalog, Holdings, Month, Nature, StockAccount, close_month};
use common::*;
use serde_json::Value;

fn catalog_of(catalogs: &Value) -> ClosingCatalog {
    let share = &catalogs["socialFunds"]["UNEMPLOYMENT_CONTRIBUTION_SHARE"];
    ClosingCatalog {
        operations: object(&catalogs["pcgJournal"]["OPERATIONS_DIVERSES"])
            .iter()
            .map(|(kind, legs)| (kind.clone(), (text(legs, "debit").to_owned(), text(legs, "credit").to_owned())))
            .collect(),
        depreciation_years: object(&catalogs["depreciation"]["DEPRECIATION_YEARS"]).iter().map(|(family, years)| (family.clone(), count(years))).collect(),
        unemployment_share: (whole(&share["parts"]), whole(&share["of"])),
        health_account: text(&catalogs["socialFunds"], "HEALTH_FUND_ACCOUNT").to_owned(),
    }
}

fn stock_of(stock: &Value) -> StockAccount {
    let nature = match text(stock, "nature") {
        "merchandise" => Nature::Merchandise,
        "production" => Nature::Production,
        other => panic!("a stock of \"{other}\""),
    };
    StockAccount {
        building_id: text(stock, "buildingId").to_owned(),
        account_kind: optional_text(stock, "accountKind").map(str::to_owned),
        nature,
        live: centimes(&stock["live"]),
    }
}

fn building_of(building: &Value) -> Building {
    Building {
        building_id: text(building, "buildingId").to_owned(),
        category: optional_text(building, "category").map(str::to_owned),
        cost: centimes(&building["cost"]),
        built_key: count(&building["builtKey"]),
        held: building["held"].as_bool().expect("held"),
    }
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_month_closing_writes_what_the_js_writes() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/month-closing.json"));
    let catalogs = catalogs();
    let catalog = catalog_of(&catalogs);
    let kept: BTreeSet<String> =
        list(&catalogs["yearClosing"]["KEPT_BY_PURGE_TYPES"]).iter().map(|kind| kind.as_str().expect("a type").to_owned()).collect();
    let hamlet = text(&scenario, "hamletId");

    let mut journal = Journal::default();
    for step in list(&scenario["steps"]) {
        if step["purge"].as_bool() == Some(true) {
            assert!(journal.purge(0, &kept) > 0);
        }
        assert!(journal.record(line_of(&step["received"])));
        let month = Month {
            hamlet_id: hamlet.to_owned(),
            turn: count(&step["turn"]),
            year: count(&step["stamp"]["year"]),
            month: u8::try_from(whole(&step["stamp"]["month"])).expect("month"),
            closed_year: count(&step["delivered"]["year"]),
            closed_month_index: count(&step["delivered"]["monthIndex"]),
            label: format!("{} {}", text(&step["delivered"], "month"), count(&step["delivered"]["year"])),
        };
        let stocks: Vec<StockAccount> = list(&step["stocks"]).iter().map(stock_of).collect();
        let holdings = Holdings {
            owner_id: "sci".to_owned(),
            account_kind: "entreprise:rent".to_owned(),
            buildings: list(&step["constructions"]).iter().map(building_of).collect(),
        };
        let before = journal.lines().len();
        close_month(&mut journal, &catalog, &month, &stocks, Some(&holdings)).expect("closed");
        let written: Vec<Line> = journal.lines()[before..].to_vec();
        let expected: Vec<Line> = list(&step["written"]).iter().map(line_of).collect();
        assert_eq!(written, expected, "turn {}", month.turn);

        let count = journal.lines().len();
        close_month(&mut journal, &catalog, &month, &stocks, Some(&holdings)).expect("closed");
        assert_eq!(journal.lines().len(), count, "a second run of turn {} writes nothing", month.turn);
    }

    // What the books say a stock is worth, the purge included, is what it was worth at the last closing.
    let steps = list(&scenario["steps"]);
    let mut books: BTreeMap<String, i64> = BTreeMap::new();
    for stock in list(&steps[steps.len() - 1]["stocks"]).iter().map(stock_of) {
        let account = anoria_core::entry::account_key(Some(&stock.building_id), stock.account_kind.as_deref()).expect("account");
        let compte = if stock.nature == Nature::Merchandise { "37" } else { "35" };
        assert_eq!(journal.fold().balance_of(compte, account.as_deref(), Some(hamlet), None), stock.live, "stock of {}", stock.building_id);
        books.insert(stock.building_id, stock.live);
    }
    assert_eq!(books.len(), 2);
}
