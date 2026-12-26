//! Parity with the JS wages, climate, world prices and collapses (docs/perf.language.plan.md). On demand:
//! `RULES_OUT=$PWD/tests/parity/reference/rules.json pnpm test tests/parity/rules`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use std::collections::{BTreeMap, VecDeque};

use anoria_core::employment::SkillMarket;
use anoria_core::price::{PriceCatalog, PriceError};
use anoria_core::rules::{
    Ruins, Signal, WageMove, advance_world_market, crop_harvest_factor, draw_climate_year, settle_wages, Standing, wear_buildings,
};
use common::*;
use serde_json::Value;

fn exact(value: &Value) -> f64 {
    value.as_str().expect("a figure as text").parse().expect("a figure")
}

fn draws_of(value: &Value) -> VecDeque<f64> {
    list(value).iter().map(exact).collect()
}

#[derive(Default)]
struct Falls<'v> {
    people: BTreeMap<&'v str, usize>,
    fallen: Vec<(String, Vec<usize>)>,
}

impl Ruins for Falls<'_> {
    fn people_inside(&mut self, id: &str) -> Result<usize, PriceError> {
        Ok(self.people[id])
    }
    fn demolish(&mut self, id: &str, dead: &[usize]) -> Result<(), PriceError> {
        self.fallen.push((id.to_owned(), dead.to_vec()));
        Ok(())
    }
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_rules_do_what_the_js_does() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/rules.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");

    for (index, month) in list(&scenario["months"]).iter().enumerate() {
        let market: Vec<SkillMarket> = list(&month["rows"])
            .iter()
            .map(|row| SkillMarket {
                skill: text(row, "skill").to_owned(),
                level: whole(&row["level"]),
                jobs: whole(&row["jobs"]),
                filled: 0,
                vacancies: whole(&row["vacancies"]),
                idle: whole(&row["idle"]),
            })
            .collect();
        let current = list(&month["current"])
            .iter()
            .map(|row| ((text(row, "skill").to_owned(), whole(&row["level"])), (whole(&row["amount"]), row["read"] == true)))
            .collect();
        let moved: Vec<WageMove> = list(&month["moved"])
            .iter()
            .map(|row| WageMove {
                skill: text(row, "skill").to_owned(),
                level: whole(&row["level"]),
                amount: whole(&row["amount"]),
                signal: match text(row, "signal") {
                    "shortage" => Signal::Shortage,
                    "slack" => Signal::Slack,
                    _ => Signal::Balanced,
                },
            })
            .collect();
        assert_eq!(settle_wages(&catalog, &market, &current, month["floor"].as_i64()), Ok(moved), "wages of month {index}");
    }

    for (index, year) in list(&scenario["years"]).iter().enumerate() {
        let mut draws = draws_of(&year["draws"]);
        let drawn = draw_climate_year(&catalog, text(year, "previous"), &mut || Ok(draws.pop_front().expect("drawn too")))
            .unwrap_or_else(|error| panic!("year {index}: {error}"));
        assert_eq!((drawn.phase.as_str(), drawn.harvest_factor), (text(year, "phase"), exact(&year["factor"])), "year {index}");
        for (crop, factor) in object(&year["crops"]) {
            assert_eq!(crop_harvest_factor(&catalog, crop, drawn.harvest_factor), Ok(exact(factor)), "year {index}: {crop}");
        }
    }

    let goods: Vec<String> = list(&scenario["goods"]).iter().map(|good| good.as_str().expect("a good").to_owned()).collect();
    let mut indices: BTreeMap<String, f64> = goods.iter().map(|good| (good.clone(), 1.0)).collect();
    for (index, month) in list(&scenario["prices"]).iter().enumerate() {
        let mut draws = draws_of(&month["draws"]);
        advance_world_market(&catalog, &goods, &mut indices, exact(&month["harvest"]), &mut || {
            Ok(draws.pop_front().expect("drawn too"))
        })
        .unwrap_or_else(|error| panic!("world month {index}: {error}"));
        let by_js: BTreeMap<String, f64> = object(&month["indices"]).iter().map(|(good, value)| (good.clone(), exact(value))).collect();
        assert_eq!(indices, by_js, "world month {index}");
    }

    let mut falls = Falls::default();
    let mut solidities = Vec::new();
    for building in list(&scenario["start"]) {
        falls.people.insert(text(building, "id"), whole(&building["people"]) as usize);
        solidities.push(Standing {
            id: text(building, "id").to_owned(),
            kind: text(building, "type").to_owned(),
            solidity: whole(&building["solidity"]) as f64,
        });
    }
    for (index, month) in list(&scenario["wearMonths"]).iter().enumerate() {
        let neglected: Vec<String> =
            list(&month["neglected"]).iter().map(|id| id.as_str().expect("an id").to_owned()).collect();
        let mut draws = draws_of(&month["draws"]);
        falls.fallen.clear();
        wear_buildings(&catalog, &mut solidities, &neglected, &mut falls, &mut || Ok(draws.pop_front().expect("drawn too")))
            .unwrap_or_else(|error| panic!("wear month {index}: {error}"));
        let by_js: Vec<(String, Vec<usize>)> = list(&month["falls"])
            .iter()
            .map(|fall| (text(fall, "id").to_owned(), list(&fall["dead"]).iter().map(|dead| whole(dead) as usize).collect()))
            .collect();
        assert_eq!(falls.fallen, by_js, "wear month {index}");
        solidities.retain(|building| !falls.fallen.iter().any(|(fallen, _)| *fallen == building.id));
        let standing: Vec<(String, f64)> = list(&month["standing"])
            .iter()
            .map(|row| (text(row, "id").to_owned(), whole(&row["solidity"]) as f64))
            .collect();
        let worn: Vec<(String, f64)> = solidities.iter().map(|building| (building.id.clone(), building.solidity)).collect();
        assert_eq!(worn, standing, "wear month {index}");
    }
}
