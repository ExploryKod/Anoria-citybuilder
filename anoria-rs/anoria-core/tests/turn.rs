//! Parity with a whole supply turn of the JS (docs/perf.language.plan.md, P3): the same buildings and the same trace after each drawn turn,
//! buildings demolished and placed between them.
//! On demand: `TURN_OUT=$PWD/tests/parity/reference/turn.json pnpm test tests/parity/turn`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use std::collections::{BTreeMap, BTreeSet};

use anoria_core::collect::Sellers;
use anoria_core::distribute::Households;
use anoria_core::harvest::Conditions;
use anoria_core::price::{PriceCatalog, PriceError};
use anoria_core::serving::Market;
use anoria_core::turn::{Economy, Event, Turn, run};
use anoria_core::world::{Building, Calendar, HubTransfer, StorageOrder, World};
use anoria_core::{links, surplus};
use common::world::building_of;
use common::*;
use serde_json::{Value, json};

fn hash(text: &str) -> i64 {
    text.bytes().fold(0, |value, byte| (value * 31 + i64::from(byte)) % 1_000_003)
}

/// What the JS draws from the same hash. Amounts in centimes.
struct Drawn<'v> {
    turn: i64,
    external: &'v Value,
}

impl Drawn<'_> {
    fn price(&self, category: &str, id: &str) -> i64 {
        1 + hash(&format!("p {category} {id} {}", self.turn)) % 90
    }

    fn money(&self, kind: &str, id: &str, one_in: i64, below: i64, else_: i64) -> i64 {
        if hash(&format!("{kind} {id} {}", self.turn)) % one_in == 0 { hash(&format!("m {id} {}", self.turn)) % below } else { else_ }
    }
}

impl Market for Drawn<'_> {
    fn lot_price(&self, world: &World, lot_key: &str, category: &str, _: i64) -> Result<Option<f64>, PriceError> {
        let producer = lot_key.split('|').next().unwrap_or("");
        let priced = !producer.is_empty() && (producer.starts_with("city:") || world.buildings.contains_key(producer));
        Ok(priced.then(|| self.price(category, producer) as f64))
    }
    fn external_clients(&self, category: &str) -> Vec<String> {
        self.external[category].as_array().into_iter().flatten().map(|id| id.as_str().expect("an id").to_owned()).collect()
    }
}

impl Sellers for Drawn<'_> {
    fn selling_price(&self, _: &World, source_id: &str, category: &str) -> Result<i64, PriceError> {
        Ok(self.price(category, source_id))
    }
}

impl Households for Drawn<'_> {
    fn funds_of(&self, consumer_id: &str) -> Result<i64, PriceError> {
        Ok(self.money("f", consumer_id, 3, 400, 100_000))
    }
    fn is_service_cut_off(&self, house_id: &str, service: &str, _: i64, _: i64) -> Result<bool, PriceError> {
        Ok(hash(&format!("c {service} {house_id} {}", self.turn)) % 6 == 0)
    }
    fn order(&self, _: &str, houses: &[(&str, i64)]) -> Result<Vec<String>, PriceError> {
        let mut asked = houses.to_vec();
        asked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(b.0)));
        Ok(asked.into_iter().map(|(id, _)| id.to_owned()).collect())
    }
}

impl Economy for Drawn<'_> {
    fn purchasing_power(&self, buyer_id: &str) -> Result<i64, PriceError> {
        Ok(self.money("b", buyer_id, 4, 150, 10_000_000))
    }
}

fn traced(event: &Event) -> Value {
    match event {
        Event::Spoiled { building_id, category, quantity } => {
            json!({"type": "spoiled", "building": building_id, "category": category, "quantity": quantity})
        }
        Event::InputPurchase(bought) => {
            json!({"type": "input", "buyer": bought.buyer_id, "hub": bought.hub_id, "category": bought.category, "quantity": bought.quantity})
        }
        Event::HubSale(sale) => {
            json!({"type": "hubSale", "seller": sale.seller_id, "buyer": sale.buyer_id, "category": sale.category, "quantity": sale.quantity, "unitPrice": sale.unit_price})
        }
        Event::Collected { hub_id, transfers } => json!({"type": "collected", "hub": hub_id, "transfers": transfers
            .iter()
            .map(|t| json!({"sourceId": t.source_id, "category": t.category, "amount": t.amount}))
            .collect::<Vec<_>>()}),
        Event::Restocked { distributor_id, transfers } => json!({"type": "restocked", "distributor": distributor_id, "transfers": transfers
            .iter()
            .map(|t| json!({"sourceId": t.source_id, "category": t.category, "amount": t.amount, "unitPrice": t.unit_price}))
            .collect::<Vec<_>>()}),
        Event::Delivered { distributor_id, transfers } => json!({"type": "delivered", "distributor": distributor_id, "transfers": transfers
            .iter()
            .map(|t| json!({"consumerId": t.consumer_id, "category": t.category, "amount": t.amount, "unitPrice": t.unit_price}))
            .collect::<Vec<_>>()}),
        Event::Consumed { house_id, need } => json!({"type": "consumed", "house": house_id, "need": need}),
    }
}

/// The goods whose yield or deal a turn is told about: all a producer makes.
fn produced(catalog: &PriceCatalog) -> BTreeSet<String> {
    catalog
        .building_types()
        .flat_map(|kind| catalog.roles(kind).expect("a building"))
        .filter(|role| role["role"] == "producer")
        .flat_map(|role| role["categories"].as_array().expect("goods"))
        .map(|good| good.as_str().expect("a good").to_owned())
        .collect()
}

fn names(value: &Value) -> Vec<String> {
    list(value).iter().map(|name| name.as_str().expect("a name").to_owned()).collect()
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn a_turn_does_what_the_js_does() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/turn.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");
    let mut world = World { buildings: list(&scenario["start"]).iter().map(building_of).collect() };
    let mut expected: BTreeMap<String, Building> = world.buildings.clone();
    let reach = names(&scenario["reachCategories"]);
    let needs: Vec<Vec<String>> = list(&scenario["needs"]).iter().map(names).collect();
    let goods = produced(&catalog);

    for (index, step) in list(&scenario["steps"]).iter().enumerate() {
        let kind = text(step, "kind");
        let at = format!("step {index} ({kind})");
        match kind {
            "distributor" => {
                let gone = text(step, "gone");
                links::detach(&catalog, &mut world, gone).expect("detached");
                world.buildings.remove(gone);
                let (id, placed) = building_of(&step["placed"]);
                world.buildings.insert(id.clone(), placed);
                links::assign(&catalog, &mut world, &id).expect("assigned");
            }
            "hub" => {
                let gone = text(step, "gone");
                let doomed = links::cascade(&catalog, &mut world, gone).expect("cascaded");
                assert_eq!(doomed, names(&step["dependents"]), "{at}");
                for id in doomed.iter().map(String::as_str).chain([gone]) {
                    world.buildings.remove(id);
                }
                let (id, placed) = building_of(&step["placed"]);
                world.buildings.insert(id.clone(), placed);
                links::link_waiting(&catalog, &mut world, &id).expect("linked");
            }
            "merchant" => {
                let gone = text(step, "gone");
                let deal_goods: BTreeSet<String> = names(&step["dealGoods"]).into_iter().collect();
                let count = surplus::count_deals(&catalog, &world, gone, &deal_goods).expect("counted");
                assert_eq!(count, whole(&step["count"]), "{at}");
                surplus::discard_deals(&catalog, &mut world, gone, &deal_goods).expect("discarded");
                world.buildings.remove(gone);
                let (id, placed) = building_of(&step["placed"]);
                world.buildings.insert(id, placed);
            }
            "order" => {
                let hub = world.buildings.get_mut(text(step, "hubId")).expect("a hub");
                hub.storage_orders.insert(text(step, "good").to_owned(), StorageOrder { mode: "empty".to_owned(), max_percent: 30 });
                hub.hub_transfers = list(&step["transfers"])
                    .iter()
                    .map(|sent| HubTransfer {
                        good: text(sent, "good").to_owned(),
                        to_id: text(sent, "toId").to_owned(),
                        units: whole(&sent["units"]),
                        state: text(sent, "state").to_owned(),
                    })
                    .collect();
            }
            _ => {
                let date = &step["period"];
                let calendar = Calendar {
                    season: text(date, "season").to_owned(),
                    month: text(date, "month").to_owned(),
                    year: whole(&date["year"]),
                    month_index: whole(&date["monthIndex"]),
                    turn: whole(&date["turn"]),
                    days_per_month: whole(&scenario["daysPerMonth"]),
                };
                let conditions = Conditions {
                    yield_factors: goods
                        .iter()
                        .map(|good| {
                            let factor = (50 + hash(&format!("y {good} {}", calendar.year)) % 100) as f64 / 100.0;
                            (("climate".to_owned(), good.clone()), factor)
                        })
                        .collect(),
                    // As the recorded scenario: a deal is open whatever waits, or closed.
                    deal_volumes: goods.iter().filter(|good| hash(&format!("d {good} {}", calendar.turn)) % 3 != 0).map(|good| (good.clone(), i64::MAX)).collect(),
                };
                let turn = Turn {
                    calendar: &calendar,
                    day_in_month: whole(&date["dayInMonth"]),
                    days_per_month: whole(&scenario["daysPerMonth"]) as u32,
                    conditions: &conditions,
                    reach_categories: &reach,
                    needs: &needs,
                };
                let economy = Drawn { turn: calendar.turn, external: &scenario["externalClients"] };
                let events = run(&catalog, &mut world, &economy, &turn).unwrap_or_else(|error| panic!("{at}: {error:?}"));
                let traced: Vec<Value> = events.iter().map(traced).collect();
                let wanted = list(&step["events"]);
                for (nth, (mine, theirs)) in traced.iter().zip(wanted).enumerate() {
                    assert_eq!(mine, theirs, "event {nth}, {at}");
                }
                assert_eq!(traced.len(), wanted.len(), "{at}");
            }
        }
        for id in list(&step["removed"]) {
            expected.remove(id.as_str().expect("an id"));
        }
        expected.extend(list(&step["changed"]).iter().map(building_of));
        let ids = |buildings: &BTreeMap<String, Building>| buildings.keys().cloned().collect::<Vec<_>>();
        assert_eq!(ids(&world.buildings), ids(&expected), "{at}");
        for (id, building) in &expected {
            assert_eq!(&world.buildings[id], building, "{id} ({}), {at}", building.kind);
        }
    }
}
