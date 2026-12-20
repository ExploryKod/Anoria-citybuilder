//! What a client is shown of a game, in centimes.

use anoria_core::journal::Journal;
use anoria_core::ledger::cash_of;
use anoria_core::world::World;
use serde_json::{Map, Value, json};

/// The hamlets the journal writes about.
pub fn hamlets_of(journal: &Journal) -> Vec<&str> {
    let mut hamlets: Vec<&str> = journal.lines().iter().map(|line| line.hamlet_id()).collect();
    hamlets.sort_unstable();
    hamlets.dedup();
    hamlets
}

/// Each building standing, by its id, with the money each house has.
pub fn buildings_of(world: &World, journal: &Journal) -> Map<String, Value> {
    let hamlets = hamlets_of(journal);
    world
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
        .collect()
}
