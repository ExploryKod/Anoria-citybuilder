//! The protocol on the starter city, opened as a client opens its own game. On demand, like the core's parity tests: `pnpm catalog:export` and
//! the recorded months first, then `cargo test -- --ignored`.

use anoria_core::chance::Seeded;
use anoria_core::city::{citizens_from_export, world_from_export};
use anoria_core::import::line_from_json;
use anoria_core::price::PriceCatalog;
use anoria_server::files::read;
use anoria_server::protocol::{answer, open, snapshot};
use serde_json::{Value, json};

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");
const PREFAB: &str = "src/shared/prefabs/anoria-tour-107";
const ADVANCE: &str = r#"{"version":1,"type":"advance"}"#;

fn file(path: &str) -> Value {
    read(&format!("{ROOT}/{path}")).expect("a file of the game")
}

fn prefab(name: &str) -> Value {
    file(&format!("{PREFAB}/{name}-2026-10-25-132501.json"))
}

/// The message a client opens its game with (`rustGameInputs.js`), made of the starter city's files and the game's recording of its month.
fn opening(catalogs: &Value) -> Value {
    let recorded = file("tests/parity/reference/prefab-month.json");
    let mut city = prefab("city");
    let hamlet = city["citizens"][0]["hamletId"].clone();
    city["config"]["hamletId"] = hamlet.clone();
    let mut entries = prefab("journal")["entries"].as_array().expect("the journal").clone();
    entries.extend(prefab("flux-prives")["entries"].as_array().expect("the private flows").clone());
    assert!(catalogs.is_object());
    json!({
        "version": 1, "type": "open", "hamletId": hamlet, "city": city, "transactions": prefab("transactions"), "entries": entries,
        "conditions": file("tests/parity/reference/prefab-day.json"), "settings": recorded.clone(), "choices": recorded["choices"].clone(),
        "trade": recorded["trade"].clone(), "sites": [],
    })
}

#[test]
#[ignore = "needs the generated month and the catalogs"]
fn an_opened_game_is_answered_by_a_diff_or_a_refusal() {
    let catalogs = file("catalogs/anoria-catalogs.json")["catalogs"].take();
    let refused = open(&catalogs, r#"{"version":1,"type":"open"}"#, &mut Seeded::new(1)).err().expect("a game with nothing in it");
    assert_eq!(refused["reason"], "open_refused");

    let mut game = open(&catalogs, &opening(&catalogs).to_string(), &mut Seeded::new(1)).expect("the starter city opens");
    let start = game.turn;
    assert_eq!(snapshot(&game)["turn"], start);
    for (message, reason) in [
        ("advance", "malformed"),
        (r#"{"version":2,"type":"advance"}"#, "unknown_version"),
        (r#"{"version":1,"type":"demolish"}"#, "unknown_command"),
    ] {
        assert_eq!(answer(&mut game, message)["reason"], reason, "{message}");
    }
    assert_eq!(game.turn, start);

    let day = answer(&mut game, ADVANCE);
    assert_eq!(day["type"], "day", "{day}");
    assert_eq!(day["turn"], start + 1);
    let changed = day["buildings"].as_object().expect("the changed buildings").len();
    assert!(changed > 0 && changed < game.world.buildings.len(), "only what changed, not {changed} buildings");

    // Across several months, what the days tell, laid on the game as it was sent, gives the server's game back: that is what a client saves.
    let message = opening(&catalogs);
    let mut game = open(&catalogs, &message.to_string(), &mut Seeded::new(2)).expect("the starter city opens");
    let mut city = message["city"].clone();
    for _ in 0..20 {
        let before = game.journal.lines().len();
        let day = answer(&mut game, ADVANCE);
        assert_eq!(day["type"], "day", "{day}");
        apply(&mut city, &day);
        let told: Vec<_> = day["lines"].as_array().expect("the lines").iter().map(|line| line_from_json(line).expect("a line")).collect();
        assert_eq!(told, game.journal.lines()[before..]);
    }
    let catalog = PriceCatalog::from_export(&catalogs).expect("the catalog");
    let rebuilt = world_from_export(&city, &catalog).expect("the patched city");
    for (id, building) in &game.world.buildings {
        assert_eq!(&rebuilt.buildings[id], building, "{id}");
    }
    assert_eq!(rebuilt.buildings.len(), game.world.buildings.len());
    let mut citizens = citizens_from_export(&city).expect("the patched citizens");
    citizens.retain(|_, residents| !residents.is_empty());
    let mut held = game.citizens.clone();
    held.retain(|_, residents| !residents.is_empty());
    assert_eq!(citizens, held);
}

/// Lays a day on a city as the client does (`applyServerDay.js`).
fn apply(city: &mut Value, day: &Value) {
    let removed: Vec<&Value> = day["removed"].as_array().expect("the removed").iter().collect();
    let buildings = city["buildings"].as_array_mut().expect("the buildings");
    buildings.retain(|row| !removed.contains(&&row["instanceId"]));
    for row in buildings {
        let id = row["instanceId"].as_str().expect("an id").to_owned();
        for (field, value) in day["buildings"][&id].as_object().into_iter().flatten() {
            if field == "employees" {
                for (part, figure) in value.as_object().expect("the employees") {
                    row["employees"][part] = figure.clone();
                }
            } else {
                row[field] = value.clone();
            }
        }
    }
    let citizens = city["citizens"].as_array_mut().expect("the citizens");
    for (house, residents) in day["citizens"].as_object().expect("the changed houses") {
        citizens.retain(|citizen| citizen["houseId"] != house.as_str());
        for resident in residents.as_array().expect("residents") {
            let mut resident = resident.clone();
            resident["houseId"] = house.as_str().into();
            citizens.push(resident);
        }
    }
}
