//! The messages between a client and the game (docs/perf.language.plan.md §5.2), whatever carries them: a command in, a diff or a refusal
//! with its reason out. JSON, with a protocol version that is refused when unknown.
//!
//! - in first: `{"version":1,"type":"resume"}`; who it is was said by the session cookie the socket was opened with (`api.rs`)
//! - out, once logged in: `{"version":1,"type":"ready"}`
//! - in: `{"version":1,"type":"open","hamletId":…,"city":…,"transactions":[…],"entries":[…],"conditions":…,"settings":…,"choices":…,"trade":…,"sites":…}`, the client's own game
//! - out: `{"version":1,"type":"snapshot","turn":…}`, the game is open
//! - in: `{"version":1,"type":"advance"}`
//! - out: `{"version":1,"type":"day","turn":…,…}`, everything the day changed (`export.rs`); a later `open` replaces the game
//! - out: `{"version":1,"type":"refused","reason":"malformed"|"unknown_version"|"unknown_command"|"open_refused"|"day_refused","detail":…}`

use std::panic::{AssertUnwindSafe, catch_unwind};

use anoria_core::chance::Seeded;
use anoria_core::game::{Game, Month};
use anoria_core::import::line_from_json;
use anoria_core::journal::Journal;
use serde_json::{Value, json};

use crate::export::{buildings_changed, citizens_changed, line_json, wages};

pub const VERSION: u64 = 1;

pub fn refused(reason: &str, detail: impl Into<String>) -> Value {
    json!({ "version": VERSION, "type": "refused", "reason": reason, "detail": detail.into() })
}


/// Said once the game a client sent is open.
pub fn snapshot(game: &Game) -> Value {
    json!({ "version": VERSION, "type": "snapshot", "turn": game.turn })
}

/// Answers one message; a refused one leaves the game as it was.
pub fn answer(game: &mut Game, message: &str) -> Value {
    let command: Value = match serde_json::from_str(message) {
        Ok(command) => command,
        Err(error) => return refused("malformed", error.to_string()),
    };
    if command["version"].as_u64() != Some(VERSION) {
        return refused("unknown_version", format!("this server speaks version {VERSION}"));
    }
    match command["type"].as_str() {
        Some("advance") => advance(game),
        _ => refused("unknown_command", format!("no such command: {}", command["type"])),
    }
}

/// Plays a day and tells everything it changed.
fn advance(game: &mut Game) -> Value {
    let (world, citizens, sites) = (game.world.clone(), game.citizens.clone(), game.sites.clone());
    let (lines, rows) = (game.journal.lines().len(), game.transactions().len());
    let (relations, events) = game.trade().map_or_else(Default::default, |trade| (trade.relations.clone(), trade.events.len()));
    let drawn = game.drawn();
    if let Err(message) = game.play_day() {
        return refused("day_refused", message);
    }
    let removed: Vec<&String> = world.buildings.keys().filter(|id| !game.world.buildings.contains_key(*id)).collect();
    let houses = match game.houses() {
        Ok(houses) => houses,
        Err(message) => return refused("day_refused", message),
    };
    let mut day = json!({
        "version": VERSION, "type": "day", "turn": game.turn,
        "buildings": buildings_changed(&world, &game.world, &houses), "removed": removed,
        "citizens": citizens_changed(&citizens, &game.citizens),
        "lines": game.journal.lines()[lines..]
            .iter()
            .zip(lines..)
            .map(|(line, at)| {
                let mut row = line_json(line);
                if let Some(partner) = game.partners.get(&at) {
                    row["partnerId"] = partner.as_str().into();
                }
                row
            })
            .collect::<Vec<_>>(),
        "sites": game.sites.iter().zip(&sites).filter(|(now, before)| now != before)
            .map(|(site, _)| (site.id.clone(), site.progress())).collect::<serde_json::Map<_, _>>(),
        "deliveries": &game.transactions()[rows..],
        "wages": wages(&game.wage_moves, &game.wage_market),
        "neglected": game.neglected,
        "stateUnpaid": game.state_unpaid.iter().map(|(kind, amount)| (kind.clone(), json!(*amount as f64 / 100.0))).collect::<serde_json::Map<_, _>>(),
        "taxUncollectedYear": game.tax_uncollected,
        "deaths": { "health": game.health_deaths, "suicide": game.suicides },
    });
    if let Some(trade) = game.trade() {
        if trade.relations != relations {
            day["relations"] = trade.relations.clone().into();
        }
        day["relationEvents"] = trade.events[events..].to_vec().into();
    }
    // Only what a month has just drawn.
    let now = game.drawn();
    if now != drawn {
        day["drawn"] = now.unwrap_or_default();
    }
    day
}

/// Builds the game a client sends, or says why it cannot be played here. `chance`: the connection's, each opening draws from a sequence of its own.
pub fn open(catalogs: &Value, message: &str, chance: &mut Seeded) -> Result<Game, Value> {
    let mut command: Value = serde_json::from_str(message).map_err(|error| refused("malformed", error.to_string()))?;
    if command["version"].as_u64() != Some(VERSION) {
        return Err(refused("unknown_version", format!("this server speaks version {VERSION}")));
    }
    if command["type"].as_str() != Some("open") {
        return Err(refused("unknown_command", "open a game first"));
    }
    // A row of the wrong shape stops the core with a panic, which names it in the server's log.
    catch_unwind(AssertUnwindSafe(|| build(catalogs, &mut command, chance.branch())))
        .unwrap_or_else(|_| Err("a building of this game cannot be read, see the server's log".to_owned()))
        .map_err(|reason| refused("open_refused", reason))
}

fn build(catalogs: &Value, command: &mut Value, chance: Seeded) -> Result<Game, String> {
    let mut journal = Journal::default();
    for line in command["entries"].as_array().ok_or("the game has no journal")? {
        if !journal.record(line_from_json(line)?) {
            return Err(format!("a business key written twice: {line}"));
        }
    }
    let month = Month::from_json(&command["conditions"])?;
    let mut settings = command["settings"].take();
    settings["choices"] = command["choices"].take();
    Game::new(catalogs.clone(), command["city"].take(), command["transactions"].take(), journal, month, Box::new(chance))?
        .with_choices(&settings)?
        .with_trade(&command["trade"])?
        .with_sites(&command["sites"])
}
