//! The first month the starter city opens (`tests/parity/prefabMonth.test.js`): from the journal as the month finds it and the city's
//! rows, the lines the game writes, in order.
//! On demand: `PREFAB_MONTH_OUT=$PWD/tests/parity/reference/prefab-month.json pnpm test tests/parity/prefabMonth`, `pnpm catalog:export`,
//! then `cargo test -- --ignored`.

mod common;

use std::collections::{BTreeMap, BTreeSet};

use anoria_core::choices::Choices;
use anoria_core::city::{citizens_from_export, world_from_export};
use anoria_core::employment::{distribute_workers, free_time_plan, staffing_plan};
use anoria_core::journal::Journal;
use anoria_core::ledger::Date;
use anoria_core::month_play::{Closing, MonthPrices, MonthSettings, play_month};
use anoria_core::price::PriceCatalog;
use common::*;
use serde_json::Value;

/// What the game's price book said that month.
struct Recorded<'a>(&'a Value);

impl MonthPrices for Recorded<'_> {
    fn service(&self, building: &str, service: &str) -> Result<f64, String> {
        self.0["servicePrices"][format!("{building}:{service}")].as_f64().ok_or_else(|| format!("no price of \"{service}\" at {building}"))
    }

    fn spoiled(&self, building: &str, good: &str) -> Result<f64, String> {
        self.0["spoilagePrices"][format!("{building}:{good}")].as_f64().ok_or_else(|| format!("no price of \"{good}\" at {building}"))
    }

    fn stock_value(&self, building: &str) -> Result<i64, String> {
        self.0["stockValues"][building].as_i64().ok_or_else(|| format!("no stock value for {building}"))
    }
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_month_is_written_as_in_js() {
    let month = read(&format!("{ROOT}/tests/parity/reference/prefab-month.json"));
    let catalogs = catalogs();
    let catalog = PriceCatalog::from_export(&catalogs).expect("a catalog");
    let world = world_from_export(&month, &catalog).expect("a world");
    let mut journal = Journal::default();
    for line in list(&month["before"]) {
        assert!(journal.record(line_of(line)), "a key written twice: {line}");
    }
    let found = journal.lines().len();

    let turn = count(&month["turn"]);
    let (year, month_index) = (count(&month["year"]), count(&month["monthIndex"]) as u8);
    let previous = if month_index == 0 { (year - 1, 11) } else { (year, month_index - 1) };
    let expected = list(&month["lines"]);
    let closing = Closing {
        hamlet_id: text(&expected[0], "hamletId"),
        written: Date { turn, year, month_index },
        delivered: Date { turn: turn - 1, year: previous.0, month_index: previous.1 },
        month_name: text(&month, "monthName"),
        delivered_label: text(&month, "deliveredLabel"),
        days_per_month: whole(&month["daysPerMonth"]),
    };
    // Sharing the workers out again on the real city gives the posts and the market the game had.
    let mut shared = world.clone();
    let mut citizens = citizens_from_export(&month).expect("the citizens");
    let plan = staffing_plan(&month["conditions"]["staffing"]).expect("a staffing plan");
    let free = free_time_plan(&month["choices"]["freeTime"]).expect("the free activities");
    let ids = catalog.figure("derived", "monthIds").expect("the months").clone();
    let months = list(&ids);
    let distribution = distribute_workers(&catalog, &mut shared, &mut citizens, &plan, &free, &[], months[month_index as usize].as_str().expect("a month"), true).expect("the workers are shared out");
    for (id, building) in &world.buildings {
        let again = &shared.buildings[id];
        assert_eq!((&again.worker_sources, &again.absent_sources), (&building.worker_sources, &building.absent_sources), "the posts of {id}");
    }

    let mut settings = MonthSettings::from_json(&month).expect("the settings");

    // What the server derives from the player's choices is what the game found in force.
    let mut choices = Choices::from_json(&month["choices"]).expect("the choices");
    let force = choices.in_force(&catalog, &world, &journal).expect("the values in force");
    let figures = |value: &Value| -> BTreeMap<String, f64> {
        object(value).iter().map(|(good, rate)| (good.clone(), rate.as_f64().expect("a rate"))).collect()
    };
    assert_eq!(force.vat_rates, figures(&month["vatRates"]), "the VAT");
    assert_eq!(force.import_duty, figures(&month["conditions"]["importDuty"]), "the duties");
    let bank = &month["bank"];
    assert_eq!(
        (force.policy_rate, force.reserve_ratio, force.refinancing_available, force.lending_frozen),
        (
            bank["rate"].as_f64().expect("a rate"),
            bank["reserveRatio"].as_f64().expect("a ratio"),
            bank["refinancingAvailable"] == true,
            bank["frozen"] == true,
        ),
        "the bank"
    );
    // A figure read from JSON may be one bit off.
    assert!((force.deposit_rate - month["depositRate"].as_f64().expect("a rate")).abs() < 1e-12, "the deposit rate");
    // The month's own world prices are those recorded: nothing is drawn for it.
    let month_key = month["year"].as_i64().expect("a year") * 12 + month["monthIndex"].as_i64().expect("a month");
    let prices = choices.world_prices(&catalog, month_key, &mut || unreachable!("no draw"), &mut || unreachable!("no draw")).expect("the world prices");
    assert_eq!(prices, figures(&month["conditions"]["worldIndex"]), "the world prices");
    settings.apply(&force);
    let outcome = play_month(
        &mut journal,
        &catalogs,
        &closing,
        list(&month["buildings"]),
        &world,
        list(&month["deliveries"]),
        &distribution.labour_market,
        &mut settings,
        &Recorded(&month),
    )
    .expect("the month is played");

    // The wages the market moved are the game's.
    let mut wages: BTreeMap<String, i64> = object(&month["wageRates"]).iter().map(|(key, rate)| (key.clone(), centimes(rate))).collect();
    for moved in &outcome.wages {
        wages.insert(format!("{}:{}", moved.skill, moved.level), moved.amount);
    }
    let theirs: BTreeMap<String, i64> = object(&month["wageRatesAfter"]).iter().map(|(key, rate)| (key.clone(), centimes(rate))).collect();
    assert_eq!(wages, theirs, "the wages after the month");
    println!("{} wages moved", outcome.wages.len());

    // The game draws the id that ties the two lines of a deposit or a withdrawal: the same lines must be tied together, not by the same id.
    let mut drawn = BTreeMap::new();
    let ours = &journal.lines()[found..];
    for (at, (line, expected)) in ours.iter().zip(expected).enumerate() {
        let mut expected = line_of(expected);
        if matches!(line.kind.as_str(), "deposit" | "deposit_received" | "withdrawal" | "withdrawal_paid") {
            let (ours, theirs) = (line.transaction_id.clone().expect("an id"), expected.transaction_id.clone().expect("an id"));
            assert_eq!(drawn.entry(ours.clone()).or_insert_with(|| theirs.clone()), &theirs, "line {at}: not tied as in the game");
            expected.transaction_id = Some(ours);
        }
        assert_eq!(line, &expected, "line {at} of the month");
    }
    assert_eq!(drawn.values().collect::<BTreeSet<_>>().len(), drawn.len(), "two flows share an id in the game");
    assert_eq!(ours.len(), expected.len());
    println!("{} lines compared of {}", ours.len(), expected.len());
}
