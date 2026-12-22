//! Parity with the JS land purchases and forest growth (docs/perf.language.plan.md, P3): the same plots, records and pieces after each drawn month.
//! On demand: `LAND_OUT=$PWD/tests/parity/reference/land.json pnpm test tests/parity/land`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use std::collections::{BTreeMap, VecDeque};

use anoria_core::land::{Landlord, Plot, buy_land, grow_forests};
use anoria_core::price::{PriceCatalog, PriceError};
use anoria_core::world::{Building, World};
use common::world::building_of;
use common::*;
use serde_json::Value;

/// What the JS drew for this month.
struct Drawn<'v> {
    step: &'v Value,
    record_types: &'v Value,
    created: VecDeque<String>,
}

impl Landlord for Drawn<'_> {
    fn sell(&mut self, buyer_id: &str, _: &str, _: usize) -> Result<bool, PriceError> {
        Ok(self.step["sales"][buyer_id].as_bool().expect("asked by the JS too"))
    }
    fn record_type(&self, prop: &str) -> Result<String, PriceError> {
        Ok(text(self.record_types, prop).to_owned())
    }
    fn new_record_id(&mut self, _: i64, _: i64) -> Result<String, PriceError> {
        Ok(self.created.pop_front().expect("planted by the JS too"))
    }
}

fn plots_of(value: &Value) -> Vec<Plot> {
    list(value)
        .iter()
        .map(|plot| Plot {
            x: whole(&plot["x"]),
            y: whole(&plot["y"]),
            use_id: text(plot, "use").to_owned(),
            owner: optional_text(plot, "owner").map(str::to_owned),
            crop: (!plot["crop"].is_null()).then(|| (text(&plot["crop"], "stage").to_owned(), whole(&plot["crop"]["since"]))),
            ground_y: plot["groundY"].as_f64().expect("a height"),
        })
        .collect()
}

fn buildings_of(rows: &Value) -> BTreeMap<String, Building> {
    // The harness places no staff nor residents on these rows.
    list(rows).iter().map(building_of).collect()
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_land_does_what_the_js_does() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/land.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");
    let mut world = World { buildings: buildings_of(&scenario["start"]["rows"]) };
    let mut plots = plots_of(&scenario["start"]["plots"]);

    for (index, step) in list(&scenario["steps"]).iter().enumerate() {
        let at = format!("month {index}");
        for gathered in list(&step["gathered"]) {
            let id = text(gathered, "id");
            match whole(&gathered["left"]) {
                0 => drop(world.buildings.remove(id)),
                left => drop(world.buildings.get_mut(id).expect("a tree").stocks.insert("wood".to_owned(), left)),
            }
        }
        if let Some(gone) = step["demolished"].as_str() {
            world.buildings.remove(gone);
        }
        let created = list(&step["created"]).iter().map(|id| id.as_str().expect("an id").to_owned()).collect();
        let mut drawn = Drawn { step, record_types: &scenario["recordTypes"], created };
        buy_land(&catalog, &world, &mut drawn, &mut plots).unwrap_or_else(|error| panic!("{at}: {error:?}"));
        let (year, month) = (whole(&step["time"]["year"]), whole(&step["time"]["monthIndex"]));
        let pieces = grow_forests(&catalog, &mut world, &mut drawn, &mut plots, year, month).unwrap_or_else(|error| panic!("{at}: {error:?}"));

        let drawn_by_js: Vec<(&str, &str, f64)> = list(&step["pieces"])
            .iter()
            .map(|piece| (text(piece, "id"), text(piece, "prop"), piece["groundY"].as_f64().expect("a height")))
            .collect();
        let mine: Vec<(&str, &str, f64)> =
            pieces.iter().map(|piece| (piece.record_id.as_str(), piece.prop.as_str(), piece.ground_y)).collect();
        assert_eq!(mine, drawn_by_js, "{at}");
        assert_eq!(plots, plots_of(&step["after"]["plots"]), "{at}");
        assert_eq!(world.buildings, buildings_of(&step["after"]["rows"]), "{at}");
    }
}
