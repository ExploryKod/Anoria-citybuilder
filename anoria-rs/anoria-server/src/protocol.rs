//! The messages between a client and the game (docs/perf.language.plan.md §5.2), whatever carries them: a command in, a diff or a refusal
//! with its reason out. JSON, with a protocol version that is refused when unknown.
//!
//! - in first: `{"version":1,"type":"login","pseudo":…,"password":…}` or `{…"type":"resume","pseudo":…,"token":…}`
//! - out, once logged in (with the `token` after a `login`): `{"version":1,"type":"snapshot","turn":…,"buildings":{all},"stateCash":{hamlet: centimes}}`
//! - in: `{"version":1,"type":"advance"}`
//! - out: `{"version":1,"type":"day","turn":…,"deliveries":[…],"buildings":{the changed ones},"removed":[ids],"stateCash":{hamlet: centimes}}`
//! - out: `{"version":1,"type":"refused","reason":"malformed"|"unknown_version"|"unknown_command"|"day_refused","detail":…}`

use anoria_core::game::Game;
use anoria_core::ledger::state_cash;
use serde_json::{Map, Value, json};

use crate::views::{buildings_of, hamlets_of};

pub const VERSION: u64 = 1;

pub fn refused(reason: &str, detail: impl Into<String>) -> Value {
    json!({ "version": VERSION, "type": "refused", "reason": reason, "detail": detail.into() })
}

/// The cash of each hamlet's State.
fn state_cash_of(game: &Game) -> Map<String, Value> {
    hamlets_of(&game.journal).into_iter().map(|hamlet| (hamlet.to_owned(), json!(state_cash(&game.journal, hamlet)))).collect()
}

/// The whole of what a client is shown, sent once when it connects: the diffs apply to it.
pub fn snapshot(game: &Game) -> Value {
    json!({
        "version": VERSION, "type": "snapshot", "turn": game.turn,
        "buildings": buildings_of(&game.world, &game.journal), "stateCash": state_cash_of(game),
    })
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

/// Plays a day and tells only what it changed.
fn advance(game: &mut Game) -> Value {
    let before = buildings_of(&game.world, &game.journal);
    let deliveries = match game.play_day() {
        Ok(rows) => rows,
        Err(message) => return refused("day_refused", message),
    };
    let after = buildings_of(&game.world, &game.journal);
    let removed: Vec<&String> = before.keys().filter(|id| !after.contains_key(*id)).collect();
    let buildings: Map<String, Value> =
        after.iter().filter(|(id, seen)| before.get(*id) != Some(*seen)).map(|(id, seen)| (id.clone(), seen.clone())).collect();
    json!({
        "version": VERSION, "type": "day", "turn": game.turn, "deliveries": deliveries,
        "buildings": buildings, "removed": removed, "stateCash": state_cash_of(game),
    })
}
