//! The files a game is loaded from.

use anoria_core::import::line_from_json;
use anoria_core::journal::Journal;
use serde_json::Value;

pub fn read(path: &str) -> Result<Value, String> {
    let file = std::fs::read(path).map_err(|error| format!("cannot read {path}: {error}"))?;
    serde_json::from_slice(&file).map_err(|error| format!("{path} is no JSON: {error}"))
}

/// Adds a file's lines: a journal export of the game (`entries`) or a reference of the days played (`lines`).
pub fn load(journal: &mut Journal, path: &str) -> Result<(), String> {
    let export = read(path)?;
    let lines = export["entries"].as_array().or_else(|| export["lines"].as_array()).ok_or_else(|| format!("no `entries` nor `lines` in {path}"))?;
    for line in lines {
        if !journal.record(line_from_json(line)?) {
            return Err(format!("a business key written twice, in {path}: {line}"));
        }
    }
    Ok(())
}
