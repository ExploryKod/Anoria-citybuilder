//! The server: keeps the accounts and their saved games in SQLite (`api.rs`, `store.rs`), and plays the days of the game each player opens on a
//! WebSocket (`protocol.rs`). From `anoria-rs/`:
//! - `cargo run -p anoria-server -- <catalogs.json> --db <saves.db> --origin <page address> [--origin ...]` serves;
//! - `cargo run -p anoria-server -- account <pseudo> --db <saves.db>` makes an account (or changes its password), the password read from the input.

use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use anoria_core::chance::Seeded;
use anoria_server::api::{Saves, routes, session_token};
use anoria_server::files::read;
use anoria_server::protocol::{VERSION, answer, open, refused, snapshot};
use anoria_server::store::{DEMO, Limits, Store, limits_of};
use axum::Router;
use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::header::ORIGIN;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use serde_json::{Value, json};
use tokio::sync::Semaphore;

const ADDRESS: &str = "127.0.0.1:3000";
const USAGE: &str = "usage: anoria-server <catalogs.json> --db <saves.db> --origin <page address> [--origin ...]\n       anoria-server account <pseudo> --db <saves.db>";
/// The demonstration games open at once, for everyone together.
const DEMO_GAMES: usize = 3;
/// What a socket with no open session may send: enough to be told to log in.
const MAX_STRANGER_MESSAGE: usize = 4 * 1024;
/// How long a new connection has to say who it is.
const LOGIN_TIMEOUT: Duration = Duration::from_secs(10);

struct Server {
    catalogs: Value,
    saves: Saves,
    /// The pages that may open the socket.
    origins: Vec<String>,
    /// The places left for demonstration games.
    demo_games: Arc<Semaphore>,
}

type Shared = Arc<Server>;

/// A browser says which page opens the socket: only the ones the server was given are let in. A program that is no browser says nothing.
fn allowed(origins: &[String], headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(ORIGIN) else { return true };
    origin.to_str().is_ok_and(|origin| origins.iter().any(|known| known == origin))
}

/// The game's messages over a WebSocket: one answer for each command received, once the player is known.
async fn socket(upgrade: WebSocketUpgrade, headers: HeaderMap, State(server): State<Shared>) -> Response {
    if !allowed(&server.origins, &headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    // Who it is comes with the upgrade, in the session's cookie: a stranger is heard just enough to be refused.
    let known = match session_token(&headers) {
        Some(token) => match server.saves.lock().map_err(|error| error.to_string()).and_then(|store| store.resume(token)) {
            Ok(pseudo) => pseudo,
            Err(error) => {
                eprintln!("a session was not read: {error}");
                return StatusCode::INTERNAL_SERVER_ERROR.into_response();
            }
        },
        None => None,
    };
    // The connection takes somewhat more than the account's limit, so that a game just over it is told why instead of being cut.
    let largest = known.as_deref().map_or(MAX_STRANGER_MESSAGE, |pseudo| limits_of(pseudo).message_bytes / 2 * 3);
    upgrade.max_message_size(largest).max_frame_size(largest).on_upgrade(move |socket| converse(socket, server, known))
}

/// The first message, `{"type":"resume"}`: the answer is `ready` when the socket was opened with an open session.
fn welcome(known: bool, message: &str) -> Result<Value, Value> {
    let command: Value = serde_json::from_str(message).map_err(|error| refused("malformed", error.to_string()))?;
    if command["version"].as_u64() != Some(VERSION) {
        return Err(refused("unknown_version", format!("this server speaks version {VERSION}")));
    }
    if command["type"] != "resume" || !known {
        return Err(refused("bad_login", "log in first"));
    }
    Ok(json!({ "version": VERSION, "type": "ready" }))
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

/// The next game or command of an open session; none when the client is gone, stayed silent too long, or sent more than its account may
/// (which it is told).
async fn heard(socket: &mut WebSocket, limits: &Limits) -> Option<String> {
    let message = match limits.idle {
        Some(idle) => tokio::time::timeout(idle, receive(socket)).await.ok()??,
        None => receive(socket).await?,
    };
    if message.len() > limits.message_bytes {
        let most = limits.message_bytes / (1024 * 1024);
        send(socket, refused("too_large", format!("cette partie dépasse la taille permise à ce compte ({most} Mo)"))).await;
        return None;
    }
    Some(message)
}

async fn converse(mut socket: WebSocket, server: Shared, known: Option<String>) {
    let Ok(Some(first)) = tokio::time::timeout(LOGIN_TIMEOUT, receive(&mut socket)).await else { return };
    match welcome(known.is_some(), &first) {
        Ok(mut ready) => {
            // The game checks its own size against this before sending itself.
            if let Some(pseudo) = &known {
                ready["limits"] = json!({ "messageBytes": limits_of(pseudo).message_bytes });
            }
            if !send(&mut socket, ready).await {
                return;
            }
        }
        Err(refusal) => {
            send(&mut socket, refusal).await;
            return;
        }
    }
    // A stranger was refused just above.
    let Some(pseudo) = known else { return };
    let limits = limits_of(&pseudo);
    // The demonstration games held at once, each in memory: the place is given back when the connection ends.
    let _place = if pseudo == DEMO {
        match server.demo_games.clone().try_acquire_owned() {
            Ok(place) => Some(place),
            Err(_) => {
                send(&mut socket, refused("demo_full", "trop de parties de démonstration ouvertes : réessayez plus tard")).await;
                return;
            }
        }
    } else {
        None
    };
    // A game's arrivals and deaths are its own: drawn from the clock.
    let mut chance = match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(since) => Seeded::new(since.as_nanos() as u64),
        Err(error) => {
            eprintln!("the clock is before 1970, the connection is closed: {error}");
            return;
        }
    };
    let Some(opening) = heard(&mut socket, &limits).await else { return };
    let mut game = match open(&server.catalogs, &opening, &mut chance) {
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
    while let Some(command) = heard(&mut socket, &limits).await {
        // The game again, after the player changed it: it replaces the one held. Commands are short, a game is not.
        let reopens = command.len() > 1024 || command.contains("\"open\"");
        let reply = if reopens {
            match open(&server.catalogs, &command, &mut chance) {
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

/// Makes the account `pseudo`, or changes its password: the password is the first line of the input.
fn account(pseudo: &str, database: &str) -> Result<(), String> {
    let mut password = String::new();
    std::io::stdin().read_line(&mut password).map_err(|error| format!("cannot read the password: {error}"))?;
    Store::open(database)?.set_account(pseudo, password.trim_end_matches(['\r', '\n']))?;
    println!("account {pseudo} is ready");
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), String> {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    if let [command, pseudo, flag, database] = arguments.as_slice()
        && command == "account"
        && flag == "--db"
    {
        return account(pseudo, database);
    }
    let [catalogs, flag, database, rest @ ..] = arguments.as_slice() else { return Err(USAGE.to_owned()) };
    if flag != "--db" || rest.is_empty() || rest.len() % 2 != 0 || rest.chunks(2).any(|pair| pair[0] != "--origin") {
        return Err(USAGE.to_owned());
    }
    let origins = rest.chunks(2).map(|pair| pair[1].clone()).collect();
    // The export is a versioned document; an unknown shape is refused.
    let mut export = read(catalogs).map_err(|error| format!("{error}. Export the catalogs first: pnpm catalog:export"))?;
    if export["version"] != 1 {
        return Err(format!("{catalogs} is not a catalog export of version 1: run `pnpm catalog:export`"));
    }
    if let Some(folder) = std::path::Path::new(database).parent().filter(|folder| !folder.as_os_str().is_empty()) {
        std::fs::create_dir_all(folder).map_err(|error| format!("cannot create {}: {error}", folder.display()))?;
    }
    let saves: Saves = Arc::new(Mutex::new(Store::open(database)?));
    let server = Arc::new(Server { catalogs: export["catalogs"].take(), saves: saves.clone(), origins, demo_games: Arc::new(Semaphore::new(DEMO_GAMES)) });
    let app = Router::new().route("/ws", get(socket)).with_state(server).merge(routes(saves));
    let listener = tokio::net::TcpListener::bind(ADDRESS).await.map_err(|error| format!("cannot listen on {ADDRESS}: {error}"))?;
    println!("listening on {ADDRESS}; saves are in {database}");
    axum::serve(listener, app).await.map_err(|error| error.to_string())
}
