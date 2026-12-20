//! Reads the game's city export (the buildings and their citizens) into the core's world, as the game's repository hands the buildings to the
//! supply (`#toSnapshot`): the sick do not count among the workers, and the stock ceiling is the catalog's.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::city_row::building_of;
use crate::price::PriceCatalog;
use crate::world::World;

pub fn world_from_export(export: &Value, catalog: &PriceCatalog) -> Result<World, String> {
    let citizens = export["citizens"].as_array().ok_or("the city export carries no `citizens`")?;
    let mut residents: BTreeMap<&str, i64> = BTreeMap::new();
    for citizen in citizens {
        *residents.entry(citizen["houseId"].as_str().ok_or_else(|| format!("a citizen without a house: {citizen}"))?).or_default() += 1;
    }
    let mut world = World::default();
    for building in export["buildings"].as_array().ok_or("the city export carries no `buildings`")? {
        let id = building["instanceId"].as_str().ok_or_else(|| format!("a building without `instanceId`: {building}"))?;
        let house = building["kind"] == "house";
        if house && !building["level"].as_i64().is_some_and(|level| level >= 1) {
            return Err(format!("the house {id} has no valid level"));
        }
        // The export's names, as the game's repositories give them to the simulation.
        let mut row = building.clone();
        let employees = &building["employees"];
        row["id"] = id.into();
        row["roadCount"] = building["roads"].clone();
        if let Some(workers) = employees["worker"].as_i64() {
            let absent: i64 = employees["absentSources"].as_object().into_iter().flatten().filter_map(|(_, sick)| sick.as_i64()).sum();
            row["worker"] = (workers - absent.min(workers)).into();
        }
        let kind = building["type"].as_str().ok_or_else(|| format!("a building without `type`: {building}"))?;
        let ceiling = catalog.max_stock(kind).map_err(|error| format!("{error:?}"))?;
        // Without a finite ceiling in the catalog, a building has none.
        row["maxStock"] = ceiling.filter(|ceiling| ceiling.is_finite() && *ceiling > 0.0).map(|ceiling| ceiling as i64).into();
        row["workerNeed"] = employees["worker_need"].clone();
        row["workerSources"] = employees["workerSources"].clone();
        if house {
            row["pop"] = residents.remove(id).unwrap_or(0).into();
        }
        let (id, building) = building_of(&row);
        world.buildings.insert(id, building);
    }
    if let Some(house) = residents.keys().next() {
        return Err(format!("citizens live in {house}, which is no house of the city"));
    }
    Ok(world)
}
