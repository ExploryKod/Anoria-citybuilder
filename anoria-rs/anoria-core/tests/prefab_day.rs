//! The last days of the starting month played by the server's game (`tests/parity/prefabSupplyDay.test.js`): the same buildings, deliveries and
//! journal lines as the game's supply. On demand:
//! `PREFAB_DAY_OUT=$PWD/tests/parity/reference/prefab-day.json pnpm test tests/parity/prefabSupplyDay`, `pnpm catalog:export`, then
//! `cargo test -- --ignored`.

mod common;

use std::collections::BTreeMap;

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

/// Each delivery of goods as (kind, from, to, good) → (units, centimes).
type Moves = BTreeMap<(String, String, String, String), (i64, i64)>;

fn moves(rows: &[Value], catalog: &PriceCatalog) -> Moves {
    let mut moves = Moves::new();
    for row in rows {
        let good = text(row, "foodType");
        if catalog.is_service(good).expect("a good") {
            continue;
        }
        let key = (text(row, "transactionType").to_owned(), text(row, "fromId").to_owned(), text(row, "toId").to_owned(), good.to_owned());
        let sum = moves.entry(key).or_default();
        sum.0 += whole(&row["quantity"]);
        sum.1 += whole(&row["quantity"]) * centimes(&row["price"]);
    }
    moves
}

/// Without the stocks of nothing: the game writes every good it knows, at zero.
fn stocked(mut world: World) -> World {
    for building in world.buildings.values_mut() {
        building.stocks.retain(|_, units| *units != 0);
    }
    world
}

fn assert_same(mine: &World, game: &World, when: &str) {
    let ids = |world: &World| world.buildings.keys().cloned().collect::<Vec<_>>();
    assert_eq!(ids(mine), ids(game), "{when}");
    let unlike: Vec<String> = game
        .buildings
        .iter()
        .filter(|(id, building)| mine.buildings[*id] != **building)
        .map(|(id, building)| format!("{id}\n  mine {:?}\n  game {building:?}", mine.buildings[id]))
        .collect();
    assert!(unlike.is_empty(), "{when}: {} buildings unlike the game, first: {}", unlike.len(), unlike[0]);
}

/// A line without its wording, nor the fields the game's recording leaves out.
fn bare(line: &Line) -> Line {
    let mut line = line.clone();
    line.description.clear();
    line.resource = None;
    line
}

/// Gives back who the game saw arrive, house by house; nobody it kept alive dies.
struct Drawn(Citizens);

impl Chance for Drawn {
    fn draw(&mut self) -> f64 {
        1.0 - f64::EPSILON
    }

    fn newcomer(&mut self, _: &PriceCatalog, house: &str, _: i64) -> Result<Citizen, PriceError> {
        let waiting = self.0.get_mut(house).filter(|waiting| !waiting.is_empty()).expect("someone the game saw arrive");
        let mut arriving = waiting.remove(0);
        // As they were on arrival: without a post yet.
        arriving.workplace_id = None;
        Ok(arriving)
    }
}

#[test]
#[ignore = "needs the generated days and the catalogs"]
fn the_server_plays_the_end_of_the_month_as_the_game_does() {
    let day = read(&format!("{ROOT}/tests/parity/reference/prefab-day.json"));
    let mut city = read(&format!("{ROOT}/{PREFAB}/city-2026-10-25-132501.json"));
    city["config"]["hamletId"] = city["citizens"][0]["hamletId"].clone();
    let transactions = read(&format!("{ROOT}/{PREFAB}/transactions-2026-10-25-132501.json"));
    let catalogs = catalogs();
    let catalog = PriceCatalog::from_export(&catalogs).expect("a complete catalog");
    let mut journal = Journal::default();
    for name in ["journal", "flux-prives"] {
        for line in list(&read(&format!("{ROOT}/{PREFAB}/{name}-2026-10-25-132501.json"))["entries"]) {
            assert!(journal.record(line_of(line)));
        }
    }
    let start = journal.lines().len();
    let read_rows = |rows: &Value, citizens: &Value| {
        let export = json!({ "buildings": rows, "citizens": citizens });
        stocked(world_from_export(&export, &catalog).expect("the game's rows"))
    };

    // Who was not in the city at the start arrived during the days.
    let after = citizens_from_export(&day).expect("the citizens after the days");
    let before: Vec<String> = citizens_from_export(&city).expect("the citizens").into_values().flatten().map(|one| one.id).collect();
    let mut arrivals = after.clone();
    for residents in arrivals.values_mut() {
        residents.retain(|one| !before.contains(&one.id));
    }

    let month = Month::from_json(&day).expect("the month's conditions");
    let mut game =
        Game::new(catalogs.clone(), city.clone(), transactions, journal, month, Box::new(Drawn(arrivals))).expect("a game");
    // The city the server reads is the one the game stores.
    assert_same(&stocked(game.world.clone()), &read_rows(&day["stored"], &city["citizens"]), "as read");

    // The prices were set on the city as stored; the days then start with the houses' larders emptied, as in the game.
    game.world = read_rows(&day["before"], &city["citizens"]);
    let mut rows = Vec::new();
    for played in list(&day["days"]) {
        rows.extend(game.play_day().expect("a day"));
        assert_eq!(game.turn, whole(&played["turn"]));
    }

    assert_eq!(moves(&rows, &catalog), moves(list(&day["moves"]), &catalog));
    assert_same(&stocked(game.world.clone()), &read_rows(&day["after"], &day["citizens"]), "after the days");
    let lived = |citizens: &Citizens| citizens.iter().filter(|(_, residents)| !residents.is_empty()).map(|(k, v)| (k.clone(), v.clone())).collect::<Citizens>();
    let (mine, theirs) = (lived(&game.citizens), lived(&after));
    assert_eq!(mine.keys().collect::<Vec<_>>(), theirs.keys().collect::<Vec<_>>(), "the houses lived in");
    for (house, residents) in &theirs {
        assert_eq!(mine[house].len(), residents.len(), "the residents of {house}");
        for (mine, theirs) in mine[house].iter().zip(residents) {
            // Without serde_json's `float_roundtrip`, a figure read from JSON may be one bit off.
            let close = |mine: f64, theirs: f64| (mine - theirs).abs() < 1e-9;
            assert!(close(mine.health, theirs.health) && close(mine.mental_health, theirs.mental_health), "in {house}: {mine:?}\n{theirs:?}");
            let read = Citizen { health: theirs.health, mental_health: theirs.mental_health, ..mine.clone() };
            assert_eq!(&read, theirs, "in {house}");
        }
    }
    println!("{} citizens after the days, {} at the start", after.values().map(Vec::len).sum::<usize>(), before.len());

    let sorted = |mut lines: Vec<Line>| {
        lines.sort_by(|a, b| a.business_key.cmp(&b.business_key));
        lines
    };
    let mine = sorted(game.journal.lines()[start..].iter().map(bare).collect());
    let theirs = sorted(list(&day["lines"]).iter().map(|line| bare(&line_of(line))).collect());
    assert!(!theirs.is_empty());
    assert_eq!(mine.len(), theirs.len(), "the lines written");
    for (mine, theirs) in mine.iter().zip(&theirs) {
        assert_eq!(mine, theirs);
    }

    // The month's accounts are not played: the next month is refused.
    assert!(game.play_day().is_err());
}
