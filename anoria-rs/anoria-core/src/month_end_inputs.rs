//! What the month computes from after the producers' charges (`createAccountingContext.js`: `getRentalHouses`, `quoteRent`,
//! `quotePremisesRent`, `constructionsOf`, `listStockAccounts`, `listSpoilage`), read from the city's rows, its journal, its deliveries
//! and the catalog. What a good was worth or would have sold for is the price book's: it is given.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::housing::TENT_LEVEL;
use crate::journal::{Journal, newest_first};
use crate::money::to_centimes;
use crate::month_closing::{Building as Construction, Holdings, Nature as StockNature, StockAccount};
use crate::mortgages::not_the_companys;
use crate::people::{rental_value, skill_level};
use crate::price::PriceCatalog;
use crate::producer::{Nature, Owner};
use crate::producer_inputs::Workplace;
use crate::rents::{Premises, Rentals, Tenant};
use crate::world::World;

const MONTHS_PER_YEAR: u32 = 12;
/// The words a construction line starts its description with, followed by the building's type (`MonthClosingPolicy.js`).
const CONSTRUCTION_MARKER: &str = "Building: ";

fn text<'a>(row: &'a Value, field: &str) -> Result<&'a str, String> {
    row[field].as_str().ok_or_else(|| format!("a row without `{field}`: {row}"))
}

/// The share of a house its business works in, with that business; none for a house with no business.
fn business_of(category: &Value) -> Result<Option<(&str, &str, f64)>, String> {
    let declared = category["enterprises"].as_array().ok_or("a social category declares no enterprise")?;
    let Some(business) = declared.iter().find(|enterprise| enterprise["activity"] == "recipes") else { return Ok(None) };
    let (id, label) = (text(business, "id")?, text(business, "label")?);
    let share = business["premisesShare"].as_f64().filter(|share| (0.0..1.0).contains(share));
    Ok(Some((id, label, share.ok_or_else(|| format!("the business \"{id}\" declares no premisesShare"))?)))
}

/// The houses the owner asks a rent of, its own apart: a share of their rental value, by which its costs are shared among them too (`rentQuoteOf`): none when no inhabited house holds
/// the owner skill. `cap_rate`: the rent control's ceiling of a year's rent, a fraction of the rental value, when it is on. `others`: the houses the company does not hold.
pub fn rentals(
    catalog: &PriceCatalog,
    rows: &[Value],
    world: &World,
    owner: Option<&Owner>,
    subsidy_rate: f64,
    cap_rate: Option<f64>,
    others: &BTreeSet<String>,
) -> Result<Option<Rentals>, String> {
    let figure = |module: &str, name: &str| catalog.figure(module, name).map_err(|error| format!("{error:?}"));
    let owner_skill = figure("socialCategories", "OWNER_SKILL")?.as_str().ok_or("the owner skill is no name")?;
    let upkeeps = figure("derived", "maintenanceByType")?;
    let upkeep_of = |kind: &str| upkeeps[kind].as_f64().ok_or_else(|| format!("the catalog gives no upkeep for \"{kind}\""));

    // Every house the owner holds, vacant ones included, in the order of their ids. A tent stands on the city's land: it is nobody's house.
    let mut houses = Vec::new();
    for row in rows {
        if row["kind"] == "nature" {
            continue;
        }
        let kind = text(row, "type")?;
        if let Some(category) = catalog.category_of(kind).map_err(|error| format!("{error:?}"))? {
            let id = text(row, "instanceId")?;
            let building = world.buildings.get(id).ok_or_else(|| format!("the house {id} is not in the world"))?;
            if building.level > TENT_LEVEL && !others.contains(id) {
                houses.push((id, kind, building, business_of(category)?));
            }
        }
    }
    houses.sort_by_key(|house| house.0);

    let mut found = None;
    for (id, kind, building, _) in houses.iter().filter(|house| house.2.inhabitants >= 1) {
        if skill_level(catalog, building, owner_skill).map_err(|error| format!("{error:?}"))? >= 1 {
            found = Some((*id, *kind));
            break;
        }
    }
    let Some((owner_id, owner_kind)) = found else { return Ok(None) };
    let owner = owner.ok_or("an inhabited house holds the owner skill and no owner is derived")?;
    let name_of = |kind: &str| -> Result<String, String> {
        let definition = catalog.definition(kind).map_err(|error| format!("{error:?}"))?;
        Ok(text(definition, "displayName")?.to_owned())
    };

    let mut upkeep = 0.0;
    for (_, kind, _, business) in &houses {
        upkeep += upkeep_of(kind)? * (1.0 - business.map_or(0.0, |business| business.2));
    }
    let tenants: Vec<_> = houses.iter().filter(|house| house.2.inhabitants >= 1 && house.0 != owner_id).collect();
    let to_cover = upkeep * (1.0 - subsidy_rate);
    let value_of = |kind: &str, level: i64| rental_value(catalog, kind, level).map_err(|error| format!("{error:?}"));
    let mut total_value = 0;
    for (_, kind, building, _) in &tenants {
        total_value += value_of(kind, building.level)?;
    }
    let rent_of = |value: i64| {
        let value = value as f64;
        let break_even = (to_cover * (1.0 + owner.rent_margin) * value / total_value as f64 * 100.0 - 1e-9).ceil().max(0.0);
        let uncapped = break_even + (value * owner.rent_yield * 100.0 / f64::from(MONTHS_PER_YEAR)).round();
        let cap = cap_rate.map(|rate| (value * rate / f64::from(MONTHS_PER_YEAR) * 100.0 + 1e-9).floor());
        cap.map_or(uncapped, |cap| cap.min(uncapped)) as i64
    };

    let tenants = tenants
        .into_iter()
        .map(|(id, kind, building, business)| {
            let premises = business
                .map(|(business, label, share)| {
                    let due = (upkeep_of(kind)? * share * (1.0 - subsidy_rate) * (1.0 + owner.rent_margin) * 100.0 - 1e-9).ceil();
                    Ok::<_, String>(Premises { account_kind: format!("entreprise:{business}"), label: label.to_owned(), rent: due.max(0.0) as i64 })
                })
                .transpose()?;
            Ok(Tenant { id: (*id).to_owned(), name: name_of(kind)?, rent: rent_of(value_of(kind, building.level)?), premises, lived_in_since: building.lived_in_since })
        })
        .collect::<Result<Vec<_>, String>>()?;
    Ok(Some(Rentals {
        owner_id: owner_id.to_owned(),
        owner_name: name_of(owner_kind)?,
        owner_account: owner.business_account.clone(),
        tenants,
    }))
}

/// The units each building threw away in a month, and what they would have sold for. `price_of` gives a building's price of a good, in euros.
pub fn spoilage(
    deliveries: &[Value],
    year: u32,
    month_index: u8,
    mut price_of: impl FnMut(&str, &str) -> Result<f64, String>,
) -> Result<Vec<(String, u32, i64)>, String> {
    let mut lost: Vec<(&str, Vec<(&str, f64)>)> = Vec::new();
    for row in deliveries {
        if row["year"] != year || row["month"] != month_index || row["transactionType"] != "game_event" || row["event"] != "goods_spoiled" {
            continue;
        }
        let (building, good) = (text(row, "fromId")?, text(&row["details"], "good")?);
        let quantity = row["quantity"].as_f64().ok_or_else(|| format!("a delivery without `quantity`: {row}"))?;
        let at = lost.iter().position(|(id, _)| *id == building).unwrap_or_else(|| {
            lost.push((building, Vec::new()));
            lost.len() - 1
        });
        match lost[at].1.iter_mut().find(|(what, _)| *what == good) {
            Some(entry) => entry.1 += quantity,
            None => lost[at].1.push((good, quantity)),
        }
    }
    lost.into_iter()
        .map(|(building, goods)| {
            let (mut units, mut revenue) = (0.0, 0.0);
            for (good, quantity) in goods {
                units += quantity;
                revenue += quantity * price_of(building, good)?;
            }
            if units < 0.0 || units.fract() != 0.0 {
                return Err(format!("{building} lost {units} units: not a count"));
            }
            Ok((building.to_owned(), units as u32, to_centimes(revenue)))
        })
        .collect()
}

/// The accounts that carry a stock, each with what it is worth now at cost (`value_of`, centimes, by building).
pub fn stock_accounts(
    catalog: &PriceCatalog,
    rows: &[Value],
    workplaces: &[Workplace],
    mut value_of: impl FnMut(&str) -> Result<i64, String>,
) -> Result<Vec<StockAccount>, String> {
    let natures = catalog.figure("derived", "salesNatureByType").map_err(|error| format!("{error:?}"))?;
    let mut accounts = Vec::new();
    for row in rows.iter().filter(|row| row["kind"] != "nature") {
        let (id, kind) = (text(row, "instanceId")?, text(row, "type")?);
        let nature = match natures.get(kind) {
            Some(Value::Null) => continue,
            Some(nature) if nature == "merchandise" => StockNature::Merchandise,
            Some(Value::String(_)) => StockNature::Production,
            _ => return Err(format!("the catalog gives no sales nature for \"{kind}\"")),
        };
        let workplace = workplaces.iter().find(|workplace| workplace.id == id).ok_or_else(|| format!("{id} is no workplace"))?;
        let account_kind = match workplace.nature {
            Nature::House if row["level"] == TENT_LEVEL => continue,
            Nature::House => match workplace.enterprises.iter().find(|enterprise| enterprise.sells) {
                Some(business) => Some(format!("entreprise:{}", business.id)),
                None => continue,
            },
            Nature::Company => None,
            _ => continue,
        };
        accounts.push(StockAccount { building_id: id.to_owned(), account_kind, nature, live: value_of(id)? });
    }
    Ok(accounts)
}

/// Every building the city paid for but the roads, as its construction lines say, with whether it still stands.
pub fn holdings(catalog: &PriceCatalog, rows: &[Value], journal: &Journal, owner_id: &str, account_kind: &str) -> Result<Holdings, String> {
    let categories = catalog.figure("derived", "maintenanceCategoryByType").map_err(|error| format!("{error:?}"))?;
    let mut standing: BTreeMap<&str, &str> = BTreeMap::new();
    for row in rows.iter().filter(|row| row["kind"] != "nature") {
        standing.insert(text(row, "instanceId")?, text(row, "type")?);
    }
    // Building, type, net cost, the month it was built; in the order the journal first names them.
    let mut built: Vec<(String, Option<String>, i64, Option<u32>)> = Vec::new();
    for line in newest_first(journal.lines()) {
        // A purged year keeps what each building cost: the lines themselves are gone.
        if let crate::journal::Body::Closed(_, digest) = &line.body {
            for (id, kept) in &digest.constructions {
                let at = built.iter().position(|building| &building.0 == id).unwrap_or_else(|| {
                    built.push((id.clone(), standing.get(id.as_str()).map(|kind| (*kind).to_owned()), 0, None));
                    built.len() - 1
                });
                built[at].2 += kept.cost;
                built[at].3 = Some(built[at].3.map_or(kept.built_key, |key| key.max(kept.built_key)));
                if built[at].1.is_none() {
                    built[at].1.clone_from(&kept.building_type);
                }
            }
            continue;
        }
        let sign = match line.kind.as_str() {
            "construction" | "od_site_materials" | "od_house_delivered" => 1,
            // The delivery of a site costs nothing: it says the month its building stood.
            "od_site_delivered" => 0,
            "construction_refund" => -1,
            _ => continue,
        };
        let Some(id) = &line.building_instance_id else { continue };
        let at = built.iter().position(|building| &building.0 == id).unwrap_or_else(|| {
            built.push((id.clone(), standing.get(id.as_str()).map(|kind| (*kind).to_owned()), 0, None));
            built.len() - 1
        });
        built[at].2 += sign * line.amount;
        if sign >= 0 {
            let month = line.month.ok_or_else(|| format!("the construction line of {id} has no month"))?;
            let key = line.year() * MONTHS_PER_YEAR + u32::from(month) - 1;
            built[at].3 = Some(built[at].3.map_or(key, |known| known.max(key)));
            if built[at].1.is_none() {
                built[at].1 = line.description.strip_prefix(CONSTRUCTION_MARKER).map(|kind| kind.trim().to_owned());
            }
        }
    }
    // A house its household owns, or the city, is no more among them.
    let others = not_the_companys(journal);
    let mut buildings = Vec::new();
    for (building_id, kind, cost, built_key) in built {
        let (Some(built_key), true) = (built_key, cost > 0) else { continue };
        let category = match &kind {
            // A family that is null: the building is not among the owner's fixed assets.
            Some(kind) => match categories.get(kind.as_str()) {
                Some(Value::Null) => None,
                Some(Value::String(family)) => Some(family.as_str()),
                _ => return Err(format!("the catalog gives no upkeep family for \"{kind}\"")),
            },
            None => None,
        };
        if category == Some("roads") {
            continue;
        }
        let held = standing.contains_key(building_id.as_str()) && !others.contains(&building_id);
        buildings.push(Construction { category: category.map(str::to_owned), cost, built_key, held, building_id });
    }
    Ok(Holdings { owner_id: owner_id.to_owned(), account_kind: account_kind.to_owned(), buildings })
}
