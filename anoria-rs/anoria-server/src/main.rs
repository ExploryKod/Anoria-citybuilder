//! The server: keeps the account and its saved games in SQLite (`api.rs`, `store.rs`), and plays the days of the game each player opens on a
//! WebSocket (`protocol.rs`). `cargo run -p anoria-server -- <catalogs.json> --db <saves.db>` from `anoria-rs/`.

use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use anoria_server::api::{Saves, routes};
use anoria_server::files::read;
use anoria_server::protocol::{VERSION, answer, open, refused, snapshot};
use anoria_server::store::Store;
use axum::Router;
use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::header::ORIGIN;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use serde_json::{Value, json};

const ADDRESS: &str = "127.0.0.1:3000";
const USAGE: &str = "usage: cargo run -p anoria-server -- <catalogs.json> --db <saves.db>";
/// A long game's journal and deliveries come in one message.
const MAX_MESSAGE: usize = 256 * 1024 * 1024;

struct Server {
    catalogs: Value,
    saves: Saves,
}

type Shared = Arc<Server>;

/// A browser says which page opens the socket: only one served by this machine is let in. A program that is no browser says nothing.
fn from_this_machine(headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(ORIGIN) else { return true };
    let host = origin.to_str().ok().and_then(|origin| origin.split_once("://")).map(|(_, address)| address.split(':').next());
    matches!(host, Some(Some("localhost" | "127.0.0.1")))
}

/// The game's messages over a WebSocket: one answer for each command received, once the player is known.
async fn socket(upgrade: WebSocketUpgrade, headers: HeaderMap, State(server): State<Shared>) -> Response {
    if !from_this_machine(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    upgrade.max_message_size(MAX_MESSAGE).max_frame_size(MAX_MESSAGE).on_upgrade(move |socket| converse(socket, server))
}

/// The first message: `{"type":"login","pseudo","password"}` or `{"type":"resume","pseudo","token"}`. The answer is `ready`, with the
/// session's token when the password was given.
fn welcome(server: &Server, message: &str) -> Result<Value, Value> {
    let command: Value = serde_json::from_str(message).map_err(|error| refused("malformed", error.to_string()))?;
    if command["version"].as_u64() != Some(VERSION) {
        return Err(refused("unknown_version", format!("this server speaks version {VERSION}")));
    }
    let text = |name: &str| command[name].as_str().ok_or_else(|| refused("malformed", format!("no {name}")));
    let failed = |error: String| refused("save_failed", error);
    let mut ready = json!({ "version": VERSION, "type": "ready" });
    match text("type")? {
        "login" => {
            let token = server.saves.lock().map_err(|error| failed(error.to_string()))?.login(text("pseudo")?, text("password")?).map_err(failed)?;
            ready["token"] = token.ok_or_else(|| refused("bad_login", "wrong pseudo or password"))?.into();
        }
        "resume" => {
            if !server.saves.lock().map_err(|error| failed(error.to_string()))?.resume(text("pseudo")?, text("token")?).map_err(failed)? {
                return Err(refused("bad_login", "the session is over"));
            }
        }
        _ => return Err(refused("bad_login", "log in first")),
    }
    Ok(ready)
}

async fn send(socket: &mut WebSocket, message: Value) -> bool {
    socket.send(Message::Text(message.to_string().into())).await.is_ok()
}

async fn receive(socket: &mut WebSocket) -> Option<String> {
    while let Some(Ok(message)) = socket.recv().await {
        if let Message::Text(text) = message {
            return Some(text.to_string());
        }
    }
    None
}

async fn converse(mut socket: WebSocket, server: Shared) {
    let Some(first) = receive(&mut socket).await else { return };
    match welcome(&server, &first) {
        Ok(ready) => {
            if !send(&mut socket, ready).await {
                return;
            }
        }
        Err(refusal) => {
            // Slows down who tries passwords one after another.
            tokio::time::sleep(Duration::from_secs(1)).await;
            send(&mut socket, refusal).await;
            return;
        }
    }
    // A game's arrivals and deaths are its own: drawn from the clock.
    let seed = match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(since) => since.as_nanos() as u64,
        Err(error) => {
            eprintln!("the clock is before 1970, the connection is closed: {error}");
            return;
        }
    };
    let Some(opening) = receive(&mut socket).await else { return };
    let mut game = match open(&server.catalogs, &opening, seed) {
        Ok(game) => game,
        Err(refusal) => {
            eprintln!("a game was not opened: {}", refusal["detail"]);
            send(&mut socket, refusal).await;
            return;
        }
    };
    if !send(&mut socket, snapshot(&game)).await {
        return;
    }
    while let Some(command) = receive(&mut socket).await {
        // The game again, after the player changed it: it replaces the one held. Commands are short, a game is not.
        let reopens = command.len() > 1024 || command.contains("\"open\"");
        let reply = if reopens {
            match open(&server.catalogs, &command, seed) {
                Ok(opened) => {
                    game = opened;
                    snapshot(&game)
                }
                Err(refusal) => refusal,
            }
        } else {
            answer(&mut game, &command)
        };
        // A client that is gone ends the conversation.
        if !send(&mut socket, reply).await {
            return;
        }
    }
}

#[tokio::main]
async fn main() -> Result<(), String> {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let [catalogs, flag, database] = arguments.as_slice() else { return Err(USAGE.to_owned()) };
    if flag != "--db" {
        return Err(USAGE.to_owned());
    }
    // The export is a versioned document; an unknown shape is refused.
    let mut export = read(catalogs).map_err(|error| format!("{error}. Export the catalogs first: pnpm catalog:export"))?;
    if export["version"] != 1 {
        return Err(format!("{catalogs} is not a catalog export of version 1: run `pnpm catalog:export`"));
    }
    if let Some(folder) = std::path::Path::new(database).parent().filter(|folder| !folder.as_os_str().is_empty()) {
        std::fs::create_dir_all(folder).map_err(|error| format!("cannot create {}: {error}", folder.display()))?;
    }
    let saves: Saves = Arc::new(Mutex::new(Store::open(database)?));
    let server = Arc::new(Server { catalogs: export["catalogs"].take(), saves: saves.clone() });
    let app = Router::new().route("/ws", get(socket)).with_state(server).merge(routes(saves));
    let listener = tokio::net::TcpListener::bind(ADDRESS).await.map_err(|error| format!("cannot listen on {ADDRESS}: {error}"))?;
    println!("listening on {ADDRESS}; saves are in {database}");
    axum::serve(listener, app).await.map_err(|error| error.to_string())
}
