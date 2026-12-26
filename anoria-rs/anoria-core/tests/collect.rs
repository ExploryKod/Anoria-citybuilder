//! Parity with the JS collection (docs/perf.language.plan.md, P3): the same purchases, refusals and buildings after each drawn pass. On demand:
//! `COLLECT_OUT=$PWD/tests/parity/reference/collect.json pnpm test tests/parity/collect`, `pnpm catalog:export`, then `cargo test -- --ignored`.

mod common;

use anoria_core::collect::{Refusal, Sellers, Transfer, collect};
use anoria_core::price::{PriceCatalog, PriceError};
use anoria_core::world::{Calendar, World};
use common::world::{building_of, map_of};
use common::*;
use serde_json::Value;

/// The prices the JS drew for this pass, in centimes.
struct Drawn<'v>(&'v Value);

impl Sellers for Drawn<'_> {
    fn selling_price(&self, _: &World, source_id: &str, category: &str) -> Result<i64, PriceError> {
        Ok(whole(&self.0[format!("{category} {source_id}")]))
    }
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_hubs_collect_what_the_js_hubs_collect() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/collect.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");
    let mut world = World { buildings: list(&scenario["start"]).iter().map(building_of).collect() };

    for (index, pass) in list(&scenario["passes"]).iter().enumerate() {
        let date = &pass["period"];
        let calendar = Calendar {
            season: text(date, "season").to_owned(),
            month: text(date, "month").to_owned(),
            year: whole(&date["year"]),
            month_index: whole(&date["monthIndex"]),
            turn: whole(&date["turn"]),
            days_per_month: 1,
        };
        for change in list(&pass["changed"]) {
            let stocks = &mut world.buildings.get_mut(text(change, "id")).expect("a building").stocks;
            stocks.extend(map_of(&change["stocks"], whole));
        }
        let hub = text(pass, "hubId");
        let at = format!("pass {index}, {hub} at turn {}", calendar.turn);
        let sources: Vec<&str> = list(&pass["sourceIds"]).iter().map(|id| id.as_str().expect("an id")).collect();
        let done = collect(&catalog, &mut world, &Drawn(&pass["prices"]), &calendar, hub, &sources, whole(&pass["budget"]))
            .unwrap_or_else(|error| panic!("{at}: {error:?}"));

        let outcome = &pass["outcome"];
        assert_eq!(done.reason, optional_text(outcome, "reason"), "{at}");
        let transfers: Vec<Transfer> = list(&outcome["transfers"])
            .iter()
            .map(|row| Transfer {
                source_id: text(row, "sourceId").to_owned(),
                category: text(row, "category").to_owned(),
                amount: whole(&row["amount"]),
            })
            .collect();
        assert_eq!(done.transfers, transfers, "{at}");
        let refusals = map_of(&outcome["refusals"], |row| Refusal { waiting: whole(&row["waiting"]), limits: map_of(&row["limits"], whole) });
        assert_eq!(done.refusals, refusals, "{at}");
        for row in list(&pass["after"]) {
            let (id, expected) = building_of(row);
            assert_eq!(world.buildings[&id], expected, "{id}, {at}");
        }
    }
}
