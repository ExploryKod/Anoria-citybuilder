//! The server: keeps the account and its saved games in SQLite (`api.rs`, `store.rs`), and holds a game in memory whose days it plays when asked.
//! `cargo run -p anoria-server -- <catalogs.json> <city.json> <transactions.json> <month.json> <journal.json>... --db <saves.db>` from
//! `anoria-rs/`, `month.json` being the game's recording of the month's conditions, the journal files the whole journal, oldest first. With
//! `--choices <prefab-month.json>`, the game's recording of the hamlet's settings, the server opens the following months itself.

use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use anoria_core::chance::Seeded;
use anoria_core::game::{Game, Month};
use anoria_core::journal::Journal;
use anoria_server::api::{Saves, routes};
use anoria_server::files::{load, read};
use anoria_server::protocol::{VERSION, answer, refused, snapshot};
use anoria_server::store::Store;
use axum::Router;
use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::header::ORIGIN;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use serde_json::Value;

const ADDRESS: &str = "127.0.0.1:3000";
const USAGE: &str =
    "usage: cargo run -p anoria-server -- <catalogs.json> <city.json> <transactions.json> <month.json> <journal.json>... --db <saves.db> [--choices <prefab-month.json>]";

struct Server {
    game: Game,
    /// The account a player of the server's game logs in to.
    saves: Saves,
}

type Shared = Arc<Mutex<Server>>;

/// A browser says which page opens the socket: only one served by this machine is let in. A program that is no browser says nothing.
fn from_this_machine(headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(ORIGIN) else { return true };
    let host = origin.to_str().ok().and_then(|origin| origin.split_once("://")).map(|(_, address)| address.split(':').next());
    matches!(host, Some(Some("localhost" | "127.0.0.1")))
}

/// The game's messages (`protocol.rs`) over a WebSocket: one answer for each command received, once the player is known.
async fn socket(upgrade: WebSocketUpgrade, headers: HeaderMap, State(server): State<Shared>) -> Response {
    if !from_this_machine(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    // A command is a few bytes: nothing bigger is read.
    upgrade.max_message_size(64 * 1024).on_upgrade(move |socket| converse(socket, server))
}

/// The first message: `{"type":"login","pseudo","password"}` or `{"type":"resume","pseudo","token"}`. The answer is the game's snapshot, with
/// the session's token when the password was given.
fn welcome(server: &Server, message: &str) -> Result<Value, Value> {
    let command: Value = serde_json::from_str(message).map_err(|error| refused("malformed", error.to_string()))?;
    if command["version"].as_u64() != Some(VERSION) {
        return Err(refused("unknown_version", format!("this server speaks version {VERSION}")));
    }
    let text = |name: &str| command[name].as_str().ok_or_else(|| refused("malformed", format!("no {name}")));
    let failed = |error: String| refused("save_failed", error);
    let mut opening = snapshot(&server.game);
    match text("type")? {
        "login" => {
            let token = server.saves.lock().map_err(|error| failed(error.to_string()))?.login(text("pseudo")?, text("password")?).map_err(failed)?;
            opening["token"] = token.ok_or_else(|| refused("bad_login", "wrong pseudo or password"))?.into();
        }
        "resume" => {
            if !server.saves.lock().map_err(|error| failed(error.to_string()))?.resume(text("pseudo")?, text("token")?).map_err(failed)? {
                return Err(refused("bad_login", "the session is over"));
            }
        }
        _ => return Err(refused("bad_login", "log in first")),
    }
    Ok(opening)
}

async fn send(socket: &mut WebSocket, message: Value) -> bool {
    socket.send(Message::Text(message.to_string().into())).await.is_ok()
}

async fn converse(mut socket: WebSocket, server: Shared) {
    let Some(Ok(Message::Text(first))) = socket.recv().await else { return };
    let opening = match server.lock() {
        Ok(server) => welcome(&server, &first),
        Err(error) => {
            eprintln!("the game cannot be reached, the connection is closed: {error}");
            return;
        }
    };
    let opening = match opening {
        Ok(opening) => opening,
        Err(refusal) => {
            // Slows down who tries passwords one after another.
            tokio::time::sleep(Duration::from_secs(1)).await;
            send(&mut socket, refusal).await;
            return;
        }
    };
    if !send(&mut socket, opening).await {
        return;
    }
    while let Some(Ok(message)) = socket.recv().await {
        let Message::Text(command) = message else { continue };
        // The lock is let go before the answer is sent.
        let reply = match server.lock() {
            Ok(mut server) => answer(&mut server.game, &command),
            Err(error) => {
                eprintln!("the game cannot be reached, the connection is closed: {error}");
                return;
            }
        };
        // A client that is gone ends the conversation.
        if !send(&mut socket, reply).await {
            return;
        }
    }
}

/// Takes `name value` out of the arguments.
fn option(arguments: &mut Vec<String>, name: &str) -> Result<Option<String>, String> {
    let Some(at) = arguments.iter().position(|argument| argument == name) else { return Ok(None) };
    if at + 1 >= arguments.len() {
        return Err(USAGE.to_owned());
    }
    Ok(arguments.drain(at..=at + 1).nth(1))
}

#[tokio::main]
async fn main() -> Result<(), String> {
    let mut paths: Vec<String> = std::env::args().skip(1).collect();
    let choices = option(&mut paths, "--choices")?;
    let database = option(&mut paths, "--db")?.ok_or(USAGE)?;
    let [catalogs, city, transactions, month, journals @ ..] = paths.as_slice() else {
        return Err(USAGE.to_owned());
    };
    if journals.is_empty() {
        return Err(format!("no journal given. {USAGE}"));
    }
    // The export is a versioned document; an unknown shape is refused.
    let mut export = read(catalogs)?;
    if export["version"] != 1 {
        return Err(format!("{catalogs} is not a catalog export of version 1: run `pnpm catalog:export`"));
    }
    let catalogs = export["catalogs"].take();
    let month = read(month).map_err(|error| {
        format!("{error}. Record the month first: PREFAB_DAY_OUT=$PWD/tests/parity/reference/prefab-day.json pnpm test tests/parity/prefabSupplyDay")
    })?;
    let month = Month::from_json(&month)?;
    let city = read(city)?;
    let transactions = read(transactions)?;
    let mut journal = Journal::default();
    for path in journals {
        load(&mut journal, path)?;
    }
    if let Some(folder) = std::path::Path::new(&database).parent().filter(|folder| !folder.as_os_str().is_empty()) {
        std::fs::create_dir_all(folder).map_err(|error| format!("cannot create {}: {error}", folder.display()))?;
    }
    let saves: Saves = Arc::new(Mutex::new(Store::open(&database)?));
    // A game's arrivals and deaths are its own: drawn from the clock.
    let seed = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|error| error.to_string())?.as_nanos() as u64;
    let mut game = Game::new(catalogs, city, transactions, journal, month, Box::new(Seeded::new(seed)))?;
    if let Some(path) = choices {
        let recorded = read(&path)?;
        game = game.with_choices(&recorded)?.with_trade(&recorded["trade"])?;
    }
    println!("the Rust server's game is at turn {}; saves are in {database}", game.turn);
    let server = Arc::new(Mutex::new(Server { game, saves: saves.clone() }));
    let app = Router::new().route("/ws", get(socket)).with_state(server).merge(routes(saves));
    let listener = tokio::net::TcpListener::bind(ADDRESS).await.map_err(|error| format!("cannot listen on {ADDRESS}: {error}"))?;
    println!("listening on {ADDRESS}");
    axum::serve(listener, app).await.map_err(|error| error.to_string())
}
