//! The posts of a workplace through the year (`openPosts.js`): `workerNeed` is the most it can take; one that declares `permanentPosts` opens the
//! others in the month of its harvest, or as the hamlet grows.

use serde_json::Value;

use crate::price::{PriceCatalog, PriceError};

fn whole(value: &Value, kind: &str, what: &str) -> Result<i64, PriceError> {
    value.as_i64().ok_or_else(|| PriceError::new(format!("\"{kind}\" gives no {what}")))
}

/// The producer entry of a harvest that is worked for over a month.
pub fn harvest_entry<'c>(catalog: &'c PriceCatalog, kind: &str) -> Result<Option<&'c Value>, PriceError> {
    Ok(catalog.roles(kind)?.iter().find(|entry| entry["role"] == "producer" && entry["gatheredOverMonth"] == true))
}

/// The posts open now, before the player closes any. `month` is the calendar's id.
pub fn posts_now(catalog: &PriceCatalog, kind: &str, month: &str, inhabitants: i64) -> Result<i64, PriceError> {
    let employment = &catalog.definition(kind)?["employment"];
    let most = whole(&employment["workerNeed"], kind, "workerNeed")?;
    if employment["permanentPosts"].is_null() {
        return Ok(most);
    }
    let permanent = whole(&employment["permanentPosts"], kind, "permanentPosts")?;
    if !employment["inhabitantsPerPost"].is_null() {
        return Ok(most.min(permanent.max(inhabitants / whole(&employment["inhabitantsPerPost"], kind, "inhabitantsPerPost")?)));
    }
    let harvest = harvest_entry(catalog, kind)?.ok_or_else(|| PriceError::new(format!("\"{kind}\" declares permanent posts and nothing opens the others")))?;
    Ok(if harvest["schedule"]["values"][0] == month { most } else { permanent })
}
