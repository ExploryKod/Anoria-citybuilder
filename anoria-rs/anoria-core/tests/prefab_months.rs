//! Two months of the starter city, turn by turn: the server's game, given the draws of the game, writes the same journal lines and leaves
//! the same buildings and inhabitants as the whole game (`tests/parity/prefabMonths.test.js`). On demand:
//! `PREFAB_MONTHS_OUT=$PWD/tests/parity/reference/prefab-months.json pnpm test tests/parity/prefabMonths`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use anoria_core::chance::Chance;
use anoria_core::city::{citizens_from_export, world_from_export};
use anoria_core::game::{Game, Month};
use anoria_core::journal::{Journal, Line};
use anoria_core::people::{Citizen, Citizens};
use anoria_core::price::{PriceCatalog, PriceError};
use anoria_core::world::World;
use common::*;
use serde_json::{Value, json};

const PREFAB: &str = "src/shared/prefabs/anoria-tour-107";

/// The game's draws: who it saw arrive, house by house, and the world market's. Nobody it kept alive dies.
struct Tape {
    arrivals: Citizens,
    world: VecDeque<f64>,
    trade: VecDeque<f64>,
    climate: VecDeque<f64>,
    world_climate: VecDeque<f64>,
    /// An inhabitant of the city, the mould of a stand-in.
    passer: Citizen,
}

impl Chance for Tape {
    fn climate_draw(&mut self) -> f64 {
        self.climate.pop_front().expect("a draw of the city's climate the game made")
    }

    fn world_climate_draw(&mut self) -> f64 {
        self.world_climate.pop_front().expect("a draw of the world's climate the game made")
    }

    fn trade_draw(&mut self) -> f64 {
        self.trade.pop_front().expect("a draw the game's trade made")
    }

    fn draw(&mut self) -> f64 {
        self.world.pop_front().unwrap_or(1.0 - f64::EPSILON)
    }

    fn newcomer(&mut self, _: &PriceCatalog, house: &str, turn: i64) -> Result<Citizen, PriceError> {
        let waiting = self.arrivals.get_mut(house).filter(|waiting| waiting.first().is_some_and(|one| one.arrival_turn <= turn));
        // Someone who moves in and is turned out the same day (the house drops a tier) is never in the recorded city: a stand-in takes
        // their place. Were they to stay, the inhabitants compared at the end of the turn would differ.
        let mut arriving = match waiting {
            Some(waiting) => waiting.remove(0),
            None => Citizen { id: format!("passing-{turn}-{house}"), arrival_turn: turn, ..self.passer.clone() },
        };
        arriving.workplace_id = None;
        arriving.severe_months = 0;
        arriving.invalid = false;
        Ok(arriving)
    }
}

/// A line without its wording; a link made of a random identifier says only that there is one.
fn bare(line: &Line) -> Line {
    let mut line = line.clone();
    line.description.clear();
    line.resource = None;
    // The game draws a uuid (recorded as `link#n`), the server numbers its own (`turn#n`).
    let numbered = |link: &String| {
        link.split_once('#').is_some_and(|(head, tail)| (head == "link" || head.parse::<u32>().is_ok()) && tail.parse::<u32>().is_ok())
    };
    let random = |link: &String| numbered(link) || (link.len() == 36 && link.matches('-').count() == 4);
    if line.transaction_id.as_ref().is_some_and(random) {
        line.transaction_id = Some("link".to_owned());
    }
    line
}

/// The lines one side wrote and not the other, however they are ordered.
fn only_in(mine: &[Line], theirs: &[Line]) -> Vec<String> {
    let mut left: Vec<String> = theirs.iter().map(|line| format!("{line:?}")).collect();
    let mut extra = Vec::new();
    for line in mine {
        let line = format!("{line:?}");
        match left.iter().position(|one| *one == line) {
            Some(at) => {
                left.swap_remove(at);
            }
            None => extra.push(line),
        }
    }
    extra.sort();
    extra
}

/// Every figure as a decimal, without the database's own key.
fn decimal(value: &Value) -> Value {
    match value {
        Value::Number(number) => json!(number.as_f64()),
        Value::Array(values) => Value::Array(values.iter().map(decimal).collect()),
        Value::Object(fields) => Value::Object(fields.iter().filter(|(name, _)| *name != "id").map(|(name, value)| (name.clone(), decimal(value))).collect()),
        other => other.clone(),
    }
}

/// Without the stocks of nothing: the game writes every good it knows, at zero.
fn stocked(mut world: World) -> World {
    for building in world.buildings.values_mut() {
        building.stocks.retain(|_, units| *units != 0);
        // A figure read from JSON may be one bit off (1.4000000000000001 is read 1.4): the demands are compared to the billionth.
        for outcome in building.outcomes.values_mut() {
            outcome.demand = (outcome.demand * 1e9).round() / 1e9;
        }
    }
    world
}

#[test]
#[ignore = "needs the generated months and the catalogs"]
fn the_server_plays_two_months_as_the_game_does() {
    plays_as_recorded("prefab-months.json", false);
}

/// The same turns on a made-up trade (`PREFAB_MONTHS_SCENARIO=trade`, `PREFAB_MONTHS_OUT=.../prefab-months-trade.json`): embargoes on
/// both sides, a broken relation, volume limits.
#[test]
#[ignore = "needs the generated months and the catalogs"]
fn the_server_plays_a_provoked_trade_as_the_game_does() {
    plays_as_recorded("prefab-months-trade.json", true);
}

fn plays_as_recorded(file: &str, sold_between_hubs: bool) {
    let recorded = read(&format!("{ROOT}/tests/parity/reference/{file}"));
    let mut city = read(&format!("{ROOT}/{PREFAB}/city-2026-10-25-132501.json"));
    city["config"]["hamletId"] = city["citizens"][0]["hamletId"].clone();
    let mut transactions = read(&format!("{ROOT}/{PREFAB}/transactions-2026-10-25-132501.json"));
    if sold_between_hubs {
        // The sale between two hubs the scenario adds to the starter city's deliveries.
        let deliveries = list(&recorded["deliveries"]);
        assert_eq!(deliveries.len(), 1);
        transactions.as_array_mut().expect("the deliveries").extend(deliveries.iter().cloned());
    }
    let catalogs = catalogs();
    let catalog = PriceCatalog::from_export(&catalogs).expect("a complete catalog");
    let mut journal = Journal::default();
    for name in ["journal", "flux-prives"] {
        for line in list(&read(&format!("{ROOT}/{PREFAB}/{name}-2026-10-25-132501.json"))["entries"]) {
            assert!(journal.record(line_of(line)));
        }
    }
    let turns = list(&recorded["turns"]);

    // Who was not in the city at the start, as each was first seen.
    let mut seen: BTreeSet<String> = citizens_from_export(&city).expect("the citizens").into_values().flatten().map(|one| one.id).collect();
    let mut arrivals = Citizens::new();
    for day in turns {
        for (house, residents) in citizens_from_export(day).expect("the citizens of a turn") {
            for one in residents {
                if seen.insert(one.id.clone()) {
                    arrivals.entry(house.clone()).or_default().push(one);
                }
            }
        }
    }
    let passer = citizens_from_export(&city).expect("the citizens").into_values().flatten().next().expect("an inhabitant");
    let draws = list(&recorded["worldDraws"]).iter().map(|draw| draw.as_f64().expect("a draw")).collect();
    let month = Month::from_json(&recorded["conditions"]).expect("the month's conditions");
    let trade_draws = list(&recorded["tradeDraws"]).iter().map(|draw| draw.as_f64().expect("a draw")).collect();
    let climate_draws = |name: &str| list(&recorded[name]).iter().map(|draw| draw.as_f64().expect("a draw")).collect();
    let (climate, world_climate) = (climate_draws("climateDraws"), climate_draws("worldClimateDraws"));
    let tape = Tape { arrivals, world: draws, trade: trade_draws, climate, world_climate, passer };
    let mut game = Game::new(catalogs.clone(), city.clone(), transactions, journal, month, Box::new(tape))
        .expect("a game")
        .with_choices(&recorded)
        .expect("the choices")
        .with_trade(&recorded["trade"])
        .expect("the trade");

    for day in turns {
        let turn = whole(&day["turn"]);
        let start = game.journal.lines().len();
        game.play_day().unwrap_or_else(|error| panic!("turn {turn}: {error}"));
        let mut unlike = Vec::new();

        let mine: Vec<Line> = game.journal.lines()[start..].iter().map(bare).collect();
        let theirs: Vec<Line> = list(&day["lines"]).iter().map(|line| bare(&line_of(line))).collect();
        for (side, lines) in [("only the server", only_in(&mine, &theirs)), ("only the game", only_in(&theirs, &mine))] {
            if !lines.is_empty() {
                unlike.push(format!("{} lines written by {side}:\n{}", lines.len(), lines[..lines.len().min(6)].join("\n")));
            }
        }

        // The relations and their events; a figure may be written whole on one side and decimal on the other.
        let trade = game.trade().expect("the trade");
        let expected_trade = &day["trade"];
        for (what, mine, theirs) in [("relations", &trade.relations, &expected_trade["relations"]), ("events", &trade.events, &expected_trade["events"])] {
            let plain = |values: &[Value]| {
                let mut all: Vec<String> = values.iter().map(|value| decimal(value).to_string()).collect();
                all.sort();
                all
            };
            let (mine, theirs) = (plain(mine), plain(list(theirs)));
            if mine != theirs {
                let alone = |from: &[String], other: &[String]| from.iter().filter(|one| !other.contains(one)).cloned().collect::<Vec<_>>().join("\n    ");
                unlike.push(format!("{what} unlike:\n  only server:\n    {}\n  only game:\n    {}", alone(&mine, &theirs), alone(&theirs, &mine)));
            }
        }

        let export = json!({ "buildings": day["buildings"], "citizens": day["citizens"] });
        let expected = stocked(world_from_export(&export, &catalog).expect("the game's rows"));
        let world = stocked(game.world.clone());
        let buildings: Vec<String> = expected
            .buildings
            .iter()
            .filter(|(id, building)| world.buildings.get(*id) != Some(building))
            .map(|(id, game)| match world.buildings.get(id) {
                Some(server) => {
                    let (server, game_text) = (format!("{server:#?}"), format!("{game:#?}"));
                    let differing = |from: &str, other: &str| {
                        let other: Vec<&str> = other.lines().collect();
                        let lines: Vec<&str> = from.lines().filter(|line| !other.contains(line)).map(str::trim).collect();
                        lines.join(" ")
                    };
                    format!("{id} ({})\n  only server: {}\n  only game: {}", game.kind, differing(&server, &game_text), differing(&game_text, &server))
                }
                None => format!("{id} is missing from the server"),
            })
            .collect();
        if !buildings.is_empty() {
            unlike.push(format!("{} buildings unlike:\n{}", buildings.len(), buildings.join("\n")));
        }

        // A figure read from JSON may be one bit off: health is compared to the billionth.
        let lived = |citizens: &Citizens| -> BTreeMap<String, Vec<String>> {
            let one = |one: &Citizen| format!("{} {:?} {:.9} {:.9} {} {}", one.id, one.workplace_id, one.health, one.mental_health, one.severe_months, one.invalid);
            citizens.iter().filter(|(_, residents)| !residents.is_empty()).map(|(house, residents)| (house.clone(), residents.iter().map(one).collect())).collect()
        };
        let (mine, theirs) = (lived(&game.citizens), lived(&citizens_from_export(day).expect("the citizens")));
        let houses: Vec<&String> = theirs.keys().chain(mine.keys()).filter(|house| mine.get(*house) != theirs.get(*house)).collect();
        if let Some(house) = houses.first() {
            unlike.push(format!("{} houses lived in unlike, {house}:\n  server {:?}\n  game   {:?}", houses.len(), mine.get(*house), theirs.get(*house)));
        }

        assert!(unlike.is_empty(), "turn {turn}:\n{}", unlike.join("\n"));
        println!("turn {turn}: {} lines, as the game", theirs_len(day));
    }
}

fn theirs_len(day: &Value) -> usize {
    list(&day["lines"]).len()
}
