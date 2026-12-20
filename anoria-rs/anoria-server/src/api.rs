//! The account and its saved games over HTTP, for the home page and the game's menu. Every request but the login carries
//! `Authorization: Bearer <pseudo>:<token>`: a header another site's page cannot send here.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::header::AUTHORIZATION;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{Value, json};

use crate::store::{Store, name_of};

pub type Saves = Arc<Mutex<Store>>;
type Answer = Result<Json<Value>, (StatusCode, String)>;

/// A saved game is its whole journal: large, and no larger than this.
const LARGEST_SAVE: usize = 64 * 1024 * 1024;

fn broken(error: impl ToString) -> (StatusCode, String) {
    (StatusCode::INTERNAL_SERVER_ERROR, error.to_string())
}

fn refused(status: StatusCode, message: &str) -> (StatusCode, String) {
    (status, message.to_owned())
}

/// Runs `work` for the account the request's session names.
fn signed<T>(saves: &Saves, headers: &HeaderMap, work: impl FnOnce(&Store, &str) -> Result<T, (StatusCode, String)>) -> Result<T, (StatusCode, String)> {
    let session = headers
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .and_then(|value| value.rsplit_once(':'));
    let store = saves.lock().map_err(broken)?;
    match session {
        Some((pseudo, token)) if store.resume(pseudo, token).map_err(broken)? => work(&store, pseudo),
        _ => Err(refused(StatusCode::UNAUTHORIZED, "no open session")),
    }
}

fn text<'a>(body: &'a Value, name: &str) -> Result<&'a str, (StatusCode, String)> {
    body[name].as_str().ok_or_else(|| (StatusCode::BAD_REQUEST, format!("no {name}")))
}

/// A saved game's turn and content, as a request gives them.
fn content(body: &Value) -> Result<(i64, String), (StatusCode, String)> {
    let turn = body["turn"].as_i64().ok_or_else(|| refused(StatusCode::BAD_REQUEST, "no turn"))?;
    if !body["data"].is_object() {
        return Err(refused(StatusCode::BAD_REQUEST, "no data"));
    }
    Ok((turn, body["data"].to_string()))
}

fn name<'a>(body: &'a Value) -> Result<&'a str, (StatusCode, String)> {
    name_of(text(body, "name")?).ok_or_else(|| refused(StatusCode::BAD_REQUEST, "a name of 1 to 60 characters is needed"))
}

fn found(found: bool) -> Answer {
    if found { Ok(Json(json!({}))) } else { Err(refused(StatusCode::NOT_FOUND, "no such saved game")) }
}

async fn login(State(saves): State<Saves>, Json(body): Json<Value>) -> Answer {
    let (pseudo, password) = (text(&body, "pseudo")?, text(&body, "password")?);
    let token = saves.lock().map_err(broken)?.login(pseudo, password).map_err(broken)?;
    match token {
        Some(token) => Ok(Json(json!({ "pseudo": pseudo, "token": token }))),
        None => {
            // Slows down who tries passwords one after another.
            tokio::time::sleep(Duration::from_secs(1)).await;
            Err(refused(StatusCode::UNAUTHORIZED, "wrong pseudo or password"))
        }
    }
}

async fn whoami(State(saves): State<Saves>, headers: HeaderMap) -> Answer {
    signed(&saves, &headers, |_, pseudo| Ok(Json(json!({ "pseudo": pseudo }))))
}

async fn list(State(saves): State<Saves>, headers: HeaderMap) -> Answer {
    signed(&saves, &headers, |store, pseudo| Ok(Json(json!({ "saves": store.list(pseudo).map_err(broken)? }))))
}

async fn profiles(State(saves): State<Saves>, headers: HeaderMap) -> Answer {
    signed(&saves, &headers, |store, pseudo| Ok(Json(json!({ "profiles": store.profiles(pseudo).map_err(broken)? }))))
}

async fn add_profile(State(saves): State<Saves>, headers: HeaderMap, Json(body): Json<Value>) -> Answer {
    signed(&saves, &headers, |store, pseudo| match store.add_profile(pseudo, name(&body)?).map_err(broken)? {
        true => Ok(Json(json!({}))),
        false => Err(refused(StatusCode::CONFLICT, "a profile of that name exists")),
    })
}

async fn delete_profile(State(saves): State<Saves>, headers: HeaderMap, Path(profile): Path<String>) -> Answer {
    signed(&saves, &headers, |store, pseudo| match store.delete_profile(pseudo, &profile).map_err(broken)? {
        true => Ok(Json(json!({}))),
        false => Err(refused(StatusCode::NOT_FOUND, "no such profile")),
    })
}

async fn create(State(saves): State<Saves>, headers: HeaderMap, Json(body): Json<Value>) -> Answer {
    signed(&saves, &headers, |store, pseudo| {
        let (turn, data) = content(&body)?;
        Ok(Json(json!({ "id": store.create(pseudo, name(&body)?, turn, &data).map_err(broken)? })))
    })
}

async fn read(State(saves): State<Saves>, headers: HeaderMap, Path(id): Path<String>) -> Answer {
    signed(&saves, &headers, |store, pseudo| {
        let data = store.read(pseudo, &id).map_err(broken)?.ok_or_else(|| refused(StatusCode::NOT_FOUND, "no such saved game"))?;
        Ok(Json(json!({ "data": serde_json::from_str::<Value>(&data).map_err(broken)? })))
    })
}

async fn overwrite(State(saves): State<Saves>, headers: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Answer {
    signed(&saves, &headers, |store, pseudo| {
        let (turn, data) = content(&body)?;
        found(store.overwrite(pseudo, &id, turn, &data).map_err(broken)?)
    })
}

async fn rename(State(saves): State<Saves>, headers: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Answer {
    signed(&saves, &headers, |store, pseudo| found(store.rename(pseudo, &id, name(&body)?).map_err(broken)?))
}

async fn delete(State(saves): State<Saves>, headers: HeaderMap, Path(id): Path<String>) -> Answer {
    signed(&saves, &headers, |store, pseudo| found(store.delete(pseudo, &id).map_err(broken)?))
}

pub fn routes(saves: Saves) -> Router {
    Router::new()
        .route("/api/session", post(login).get(whoami))
        .route("/api/profiles", get(profiles).post(add_profile))
        .route("/api/profiles/{name}", axum::routing::delete(delete_profile))
        .route("/api/saves", get(list).post(create))
        .route("/api/saves/{id}", get(read).put(overwrite).patch(rename).delete(delete))
        .layer(DefaultBodyLimit::max(LARGEST_SAVE))
        .with_state(saves)
}
