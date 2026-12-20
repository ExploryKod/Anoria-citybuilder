//! The server: holds a game in memory, answers what each account holds in cash, what stands and what each seller charges, and plays a day when
//! asked. Nothing is saved: a restart starts again from the files.
//! `cargo run -- <catalogs.json> <city.json> <transactions.json> <month.json> <journal.json>...` from `anoria-rs/`, `month.json` being the
//! game's recording of the month's conditions, the journal files the whole journal, oldest first.

use std::sync::{Arc, Mutex};

use anoria_core::city_prices::city_prices;
use anoria_core::fold::Span;
use anoria_core::game::{Game, Month};
use anoria_core::import::line_from_json;
use anoria_core::journal::Journal;
use anoria_core::ledger::{cash_of, state_cash};
use anoria_core::world::World;
use axum::Router;
use axum::extract::State;
use axum::http::header::CONTENT_TYPE;
use axum::http::{HeaderName, StatusCode};
use axum::response::{Html, Redirect};
use axum::routing::{get, post};
use serde_json::{Map, Value, json};

const ADDRESS: &str = "127.0.0.1:3000";
const USAGE: &str = "usage: cargo run -- <catalogs.json> <city.json> <transactions.json> <month.json> <journal.json>...";

struct Server {
    game: Game,
    /// What the pages of the city's starting turn are built from.
    catalogs: Value,
    city: Value,
    transactions: Value,
    /// The deliveries of the last day played.
    last_day: Vec<Value>,
}

type Shared = Arc<Mutex<Server>>;
type Failure = (StatusCode, String);
type JsonBody = ([(HeaderName, &'static str); 1], String);

fn read(path: &str) -> Result<Value, String> {
    let file = std::fs::read(path).map_err(|error| format!("cannot read {path}: {error}"))?;
    serde_json::from_slice(&file).map_err(|error| format!("{path} is no JSON: {error}"))
}

fn failed(message: impl ToString) -> Failure {
    (StatusCode::INTERNAL_SERVER_ERROR, message.to_string())
}

fn json_body(value: Value) -> JsonBody {
    ([(CONTENT_TYPE, "application/json")], value.to_string())
}

/// The hamlets the journal writes about.
fn hamlets_of(journal: &Journal) -> Vec<&str> {
    let mut hamlets: Vec<&str> = journal.lines().iter().map(|line| line.hamlet_id()).collect();
    hamlets.sort_unstable();
    hamlets.dedup();
    hamlets
}

/// What stands in the city, and the money each house has.
fn buildings_of(world: &World, journal: &Journal) -> Value {
    let hamlets = hamlets_of(journal);
    let buildings: Map<String, Value> = world
        .buildings
        .iter()
        .map(|(id, building)| {
            let stocks: Map<String, Value> =
                building.stocks.iter().filter(|(_, units)| **units != 0).map(|(good, units)| (good.clone(), json!(units))).collect();
            let mut seen = json!({ "type": building.kind, "x": building.x, "y": building.y, "stocks": stocks });
            if building.level > 0 {
                let account = format!("{id}/particulier");
                seen["level"] = building.level.into();
                seen["residents"] = building.inhabitants.into();
                seen["funds"] = hamlets.iter().map(|hamlet| cash_of(journal, hamlet, &account)).sum::<i64>().into();
            }
            if let Some(need) = building.worker_need.filter(|need| *need > 0) {
                seen["workers"] = json!(building.workers);
                seen["workerNeed"] = need.into();
            }
            (id.clone(), seen)
        })
        .collect();
    json!({ "unit": "centimes", "count": buildings.len(), "buildings": buildings })
}

/// The cash of each hamlet's State and accounts, in centimes.
fn treasury_of(journal: &Journal) -> Value {
    let hamlets: Map<String, Value> = hamlets_of(journal)
        .into_iter()
        .map(|hamlet| {
            let accounts: Map<String, Value> = journal
                .fold()
                .totals_by_account(hamlet, Span::All)
                .keys()
                .flatten()
                .map(|account| ((*account).to_owned(), json!(cash_of(journal, hamlet, account))))
                .collect();
            (hamlet.to_owned(), json!({ "state": state_cash(journal, hamlet), "accounts": accounts }))
        })
        .collect();
    json!({ "unit": "centimes", "lines": journal.lines().len(), "hamlets": hamlets })
}

/// What each seller charges at the city's starting turn, before tax, in centimes.
fn prices_of(server: &Server) -> Result<Value, String> {
    let figure = |name: &str| server.city["config"][name].as_i64().ok_or_else(|| format!("the city export gives no {name}"));
    let world = &server.game.world;
    let prices: Vec<Value> = city_prices(&server.catalogs, world, &server.transactions, figure("turn")?, figure("daysPerMonth")?)?
        .into_iter()
        .map(|price| {
            let seller = world.buildings.get(&price.building_id).map(|building| building.kind.as_str());
            json!({ "stage": price.stage, "buildingId": price.building_id, "type": seller, "category": price.category, "price": price.price })
        })
        .collect();
    Ok(json!({ "unit": "centimes", "count": prices.len(), "prices": prices }))
}

fn escaped(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// The home page: the turn, a button that plays the next day, and what the last one delivered.
fn home_of(server: &Server) -> String {
    let building = |id: &Value| {
        let kind = id.as_str().and_then(|id| server.game.world.buildings.get(id)).map(|building| building.kind.as_str());
        let name = kind.and_then(|kind| server.catalogs["buildings"]["buildingCatalog"][kind]["displayName"].as_str());
        escaped(name.unwrap_or("…"))
    };
    let good = |key: &Value| {
        let label = key.as_str().and_then(|key| server.catalogs["resourceCategories"]["RESOURCE_CATEGORY_PRESENTATION"][key]["label"].as_str());
        escaped(label.unwrap_or("…"))
    };
    // One line per seller, buyer and good.
    let mut moved: std::collections::BTreeMap<(String, String, String), i64> = Default::default();
    for row in &server.last_day {
        *moved.entry((building(&row["fromId"]), building(&row["toId"]), good(&row["foodType"]))).or_default() += row["quantity"].as_i64().unwrap_or(0);
    }
    let deliveries: String = moved.iter().map(|((from, to, good), units)| format!("<li>{good} × {units} : {from} → {to}</li>")).collect();
    format!(
        "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
         <title>Anoria</title><style>body{{font:16px system-ui;margin:16px;max-width:40em}}button{{font:inherit;min-height:44px;padding:0 20px}}\
         a{{display:inline-block;padding:10px 12px 10px 0}}</style><h1>Tour {turn}</h1>\
         <form method=\"post\" action=\"/jour\"><button>Jouer un jour</button></form>\
         <p><a href=\"/tresorerie\">Trésorerie</a><a href=\"/batiments\">Bâtiments</a><a href=\"/prix\">Prix au départ</a></p>\
         <h2>Livraisons du dernier jour joué</h2><ul>{deliveries}</ul></html>",
        turn = server.game.turn,
    )
}

/// Adds a file's lines: a journal export of the game (`entries`) or a reference of the days played (`lines`).
fn load(journal: &mut Journal, path: &str) -> Result<(), String> {
    let export = read(path)?;
    let lines = export["entries"].as_array().or_else(|| export["lines"].as_array()).ok_or_else(|| format!("no `entries` nor `lines` in {path}"))?;
    for line in lines {
        if !journal.record(line_from_json(line)?) {
            return Err(format!("a business key written twice, in {path}: {line}"));
        }
    }
    Ok(())
}

async fn home(State(server): State<Shared>) -> Result<Html<String>, Failure> {
    Ok(Html(home_of(&*server.lock().map_err(failed)?)))
}

async fn play(State(server): State<Shared>) -> Result<Redirect, Failure> {
    let mut server = server.lock().map_err(failed)?;
    let rows = server.game.play_day().map_err(|message| (StatusCode::CONFLICT, message))?;
    server.last_day = rows;
    Ok(Redirect::to("/"))
}

async fn treasury(State(server): State<Shared>) -> Result<JsonBody, Failure> {
    Ok(json_body(treasury_of(&server.lock().map_err(failed)?.game.journal)))
}

async fn buildings(State(server): State<Shared>) -> Result<JsonBody, Failure> {
    let server = server.lock().map_err(failed)?;
    Ok(json_body(buildings_of(&server.game.world, &server.game.journal)))
}

async fn prices(State(server): State<Shared>) -> Result<JsonBody, Failure> {
    Ok(json_body(prices_of(&*server.lock().map_err(failed)?).map_err(failed)?))
}

#[tokio::main]
async fn main() -> Result<(), String> {
    let paths: Vec<String> = std::env::args().skip(1).collect();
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
    let game = Game::new(catalogs.clone(), city.clone(), transactions.clone(), journal, month)?;
    let server = Arc::new(Mutex::new(Server { game, catalogs, city, transactions, last_day: Vec::new() }));
    let app = Router::new()
        .route("/", get(home))
        .route("/jour", post(play))
        .route("/tresorerie", get(treasury))
        .route("/batiments", get(buildings))
        .route("/prix", get(prices))
        .with_state(server);
    let listener = tokio::net::TcpListener::bind(ADDRESS).await.map_err(|error| format!("cannot listen on {ADDRESS}: {error}"))?;
    println!("http://{ADDRESS}/");
    axum::serve(listener, app).await.map_err(|error| error.to_string())
}
