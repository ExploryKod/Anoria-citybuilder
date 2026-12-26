//! Parity of the days on the construction sites (`tests/parity/sites.test.js`): the same goods fetched, the same work done, the same lines.
//! On demand: `SITES_OUT=$PWD/tests/parity/reference/sites.json pnpm test tests/parity/sites`, `pnpm catalog:export`, then `cargo test -- --ignored`.

mod common;

use std::collections::BTreeMap;

use anoria_core::employment::StaffingRule;
use anoria_core::ledger::Date;
use anoria_core::price::{PriceCatalog, PriceError};
use anoria_core::serving::Market;
use anoria_core::sites::{Site, SiteDay, work_sites};
use anoria_core::world::World;
use common::world::building_of;
use common::*;
use serde_json::{Value, json};

/// No good of the scenario says who made it.
struct Unpriced;

impl Market for Unpriced {
    fn lot_price(&self, _: &World, _: &str, _: &str, _: i64) -> Result<Option<f64>, PriceError> {
        Ok(None)
    }
    fn external_clients(&self, _: &str) -> Vec<String> {
        Vec::new()
    }
}

/// The stocks that hold something.
fn held(stocks: impl Iterator<Item = (String, i64)>) -> BTreeMap<String, i64> {
    stocks.filter(|(_, units)| *units != 0).collect()
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_sites_go_up_as_in_js() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/sites.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");
    let mut checked = 0;
    for (number, game) in list(&scenario["games"]).iter().enumerate() {
        let mut world = World { buildings: list(&game["start"]).iter().map(building_of).collect() };
        let mut sites: Vec<Site> = list(&game["sites"]).iter().map(|site| Site::from_json(site).expect("a site")).collect();
        let builders = catalog.figure("founderPosts", "BUILDER_POST").expect("the post").as_str().expect("a name").to_owned();
        let plan = [StaffingRule { kind: builders, priority: 1, limit: Some(whole(&game["founders"])) }];
        let mut cash = whole(&game["cash"]);
        let mut owners = whole(&game["owners"]);
        let mut loans: BTreeMap<String, i64> = object(&game["loans"]).iter().map(|(id, left)| (id.clone(), whole(left))).collect();
        let mut companies: BTreeMap<String, i64> = object(&game["companies"]).iter().map(|(id, held)| (id.clone(), whole(held))).collect();
        for day in list(&game["days"]) {
            let turn = whole(&day["turn"]);
            let lines = work_sites(
                &catalog,
                &mut world,
                &mut sites,
                &SiteDay {
                    market: &Unpriced,
                    price: &|_: &World, _: &str, good: &str| Ok(whole(&game["prices"][good]) * 100),
                    founder_plan: &plan,
                    date: Date { turn: turn as u32, year: 0, month_index: 0 },
                    cash,
                    loans: &loans,
                    payer_cash: &|_: &str, _: &str| owners,
                    company_cash: &|id: &str| companies[id],
                },
            )
            .expect("a day");
            let place = format!("game {number}, turn {turn}");
            let written: Vec<Value> = lines
                .iter()
                .map(|line| json!({ "type": line.kind, "centimes": line.amount, "key": line.business_key, "account": line.account_building_id, "building": line.building_instance_id }))
                .collect();
            assert_eq!(written, list(&day["lines"]), "the lines, {place}");
            cash -= lines.iter().filter(|line| line.kind == "construction" || line.kind == "construction_subsidy").map(|line| line.amount).sum::<i64>();
            assert_eq!(cash, whole(&day["cash"]), "the money, {place}");
            for line in &lines {
                if line.kind == "mortgage_drawn" {
                    *loans.get_mut(line.counterparty.as_ref().expect("a household")).expect("a loan of the game") -= line.amount;
                }
                if line.kind == "house_works" && line.account_building_id.as_deref() == Some("camp") {
                    owners -= line.amount;
                }
                let sign = i64::from(line.kind == "works_revenue") - i64::from(line.kind == "producer_purchase");
                if sign != 0 {
                    *companies.get_mut(line.account_building_id.as_ref().expect("a company")).expect("a company of the game") += sign * line.amount;
                }
            }
            for (id, held) in &companies {
                assert_eq!(*held, whole(&day["companies"][id]), "the money of {id}, {place}");
            }
            for site in &sites {
                assert_eq!(site.progress(), day["sites"][&site.id], "{}, {place}", site.id);
            }
            let stocks = object(&day["stocks"]);
            for (id, building) in world.buildings.iter().filter(|(id, _)| ["piece", "hub", "yard"].iter().any(|kind| id.starts_with(kind))) {
                let theirs = stocks.get(id).unwrap_or_else(|| panic!("{id} is gone in the JS, {place}"));
                assert_eq!(held(building.stocks.clone().into_iter()), held(object(theirs).iter().map(|(good, units)| (good.clone(), whole(units)))), "{id}, {place}");
            }
            assert!(stocks.keys().all(|id| world.buildings.contains_key(id)), "a piece is gone in the core, {place}");
            checked += 1;
        }
    }
    assert!(checked > 1000, "only {checked} days compared");
}
