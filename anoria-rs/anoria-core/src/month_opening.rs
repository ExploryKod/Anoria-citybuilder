//! The first accounts of a new month, in the order of `ProcessTurnBudget.js`, their inputs read from the city and the catalog: the citizen
//! tax, the savings' yearly interest, the State's arrears. The founding capital of a new company comes between the first two and is not
//! here: the companies' needs are not derived yet. The producers' charges and what follows them are not here either.

use std::collections::BTreeMap;

use crate::arrears::{ArrearsCatalog, settle_state_arrears};
use crate::citizen_tax::{Collection, Levy, Taxpayer, collect_citizen_taxes};
use crate::journal::Journal;
use crate::ledger::{Chart, Date};
use crate::people::skill_level;
use crate::price::PriceCatalog;
use crate::savings::settle_deposit_interest;
use crate::world::World;

/// What the month needs that neither the city nor the catalog holds.
pub struct Opening<'a> {
    pub hamlet_id: &'a str,
    /// The turn that opens the month, and the last one of the month it settles.
    pub date: Date,
    pub delivered: Date,
    pub month_name: &'a str,
    /// The player's citizen tax, in euros a head.
    pub citizen_tax_per_capita: f64,
    /// What the savings pay a year.
    pub deposit_rate: f64,
}

pub fn open_month(journal: &mut Journal, chart: &Chart, catalog: &PriceCatalog, arrears: &ArrearsCatalog, world: &World, opening: &Opening) -> Result<bool, String> {
    let failed = |error: &dyn std::fmt::Debug| format!("{error:?}");
    let figure = |name: &str, key: &str| catalog.figure(name, key).map_err(|error| failed(&error));
    let collection_skill = figure("socialCategories", "TAX_COLLECTION_SKILLS")?["citizen"].as_str().ok_or("no skill collects the citizen tax")?;
    let residents_owe = figure("citizenStatuses", "CITIZEN_STATUS_PROFILES")?["worker"]["accounting"]["paysCitizenTax"]
        .as_bool()
        .ok_or("the catalog does not say whether a worker pays the citizen tax")?;
    let definitions = figure("buildings", "buildingCatalog")?;

    let mut houses = Vec::new();
    let mut has_collector = false;
    let mut standing = BTreeMap::new();
    for (id, building) in &world.buildings {
        let name = definitions[&building.kind]["displayName"].as_str().ok_or_else(|| format!("\"{}\" has no catalog name", building.kind))?;
        standing.insert(id.clone(), name.to_owned());
        if catalog.category_of(&building.kind).map_err(|error| failed(&error))?.is_none() {
            continue;
        }
        has_collector |= building.inhabitants >= 1 && skill_level(catalog, building, collection_skill).map_err(|error| failed(&error))? >= 1;
        houses.push(Taxpayer {
            id: id.clone(),
            level: u32::try_from(building.level).map_err(|_| format!("the house {id} has no valid level"))?,
            residents: building.inhabitants,
        });
    }

    let levy = Levy { per_capita: opening.citizen_tax_per_capita, residents_owe, has_collector };
    let collection = collect_citizen_taxes(journal, chart, opening.hamlet_id, opening.date, &levy, &houses).map_err(|error| failed(&error))?;
    settle_deposit_interest(journal, chart, opening.hamlet_id, opening.delivered, opening.deposit_rate, &standing).map_err(|error| failed(&error))?;
    settle_state_arrears(journal, chart, arrears, opening.hamlet_id, opening.date, opening.month_name, &standing).map_err(|error| failed(&error))?;
    Ok(matches!(collection, Collection::NoCollector))
}
