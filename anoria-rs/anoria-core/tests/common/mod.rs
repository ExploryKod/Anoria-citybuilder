//! Reading what the JS parity tests write: journal lines and the catalog export.

// Each test file uses its own part of these.
#![allow(dead_code, unused_imports)]

pub mod world;

use std::collections::BTreeMap;

use anoria_core::entry::{Leg, account_key};
use anoria_core::import::line_from_json;
use anoria_core::journal::Line;
use serde_json::Value;

pub const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");

pub fn read(path: &str) -> Value {
    let file = std::fs::read(path).unwrap_or_else(|error| panic!("nothing at {path}: {error}"));
    serde_json::from_slice(&file).expect("JSON")
}

/// The `catalogs` of the export (`pnpm catalog:export`).
pub fn catalogs() -> Value {
    read(&format!("{ROOT}/catalogs/anoria-catalogs.json"))["catalogs"].take()
}

pub fn text<'a>(value: &'a Value, field: &str) -> &'a str {
    value[field].as_str().unwrap_or_else(|| panic!("`{field}` is no text in {value}"))
}

pub fn optional_text<'a>(value: &'a Value, field: &str) -> Option<&'a str> {
    match &value[field] {
        Value::Null => None,
        _ => Some(text(value, field)),
    }
}

pub fn whole(value: &Value) -> i64 {
    value.as_i64().unwrap_or_else(|| panic!("not a whole number: {value}"))
}

pub fn count(value: &Value) -> u32 {
    u32::try_from(whole(value)).unwrap_or_else(|_| panic!("not a count: {value}"))
}

/// The JS keeps amounts in euros.
pub fn centimes(value: &Value) -> i64 {
    let euros = value.as_f64().unwrap_or_else(|| panic!("not an amount: {value}"));
    (euros * 100.0).round() as i64
}

pub fn object(value: &Value) -> &serde_json::Map<String, Value> {
    value.as_object().unwrap_or_else(|| panic!("not an object: {value}"))
}

pub fn list(value: &Value) -> &[Value] {
    value.as_array().unwrap_or_else(|| panic!("not a list: {value}"))
}

pub fn pairs(value: &Value) -> BTreeMap<&str, (i64, i64)> {
    object(value).iter().map(|(key, pair)| (key.as_str(), (whole(&pair[0]), whole(&pair[1])))).collect()
}

pub fn legs_of(legs: &[Value]) -> Vec<Leg> {
    legs.iter()
        .map(|leg| Leg { account: text(leg, "account").to_owned(), debit: whole(&leg["debit"]), credit: whole(&leg["credit"]) })
        .collect()
}

pub fn account_of(line: &Value) -> Option<String> {
    account_key(optional_text(line, "accountBuildingId"), optional_text(line, "accountKind")).expect("account")
}

/// A line that is no à-nouveaux.
pub fn line_of(line: &Value) -> Line {
    line_from_json(line).unwrap_or_else(|error| panic!("{error}"))
}
