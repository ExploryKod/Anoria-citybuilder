//! The first accounts of a new month, in the order of `ProcessTurnBudget.js`, their inputs read from the city and the catalog: the housing
//! tax, the savings' yearly interest, the State's arrears. The founding capital of a new company comes between the first two and is not
//! here: the companies' needs are not derived yet. The producers' charges and what follows them are not here either.

use std::collections::BTreeMap;

use crate::arrears::{ArrearsCatalog, settle_state_arrears};
use crate::housing_tax::{Collection, Levy, Taxpayer, collect_housing_tax};
use crate::journal::Journal;
use crate::ledger::{Chart, Date};
use crate::people::rental_value;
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
    /// The player's housing tax, a fraction of a house's rental value.
    pub housing_tax_rate: f64,
    /// The share of it that is levied, in percent: 0 with nobody to collect it.
    pub housing_tax_percent: f64,
    /// What the savings pay a year.
    pub deposit_rate: f64,
}

pub fn open_month(journal: &mut Journal, chart: &Chart, catalog: &PriceCatalog, arrears: &ArrearsCatalog, world: &World, opening: &Opening) -> Result<bool, String> {
    let failed = |error: &dyn std::fmt::Debug| format!("{error:?}");
    let figure = |name: &str, key: &str| catalog.figure(name, key).map_err(|error| failed(&error));
    let residents_owe = figure("citizenStatuses", "CITIZEN_STATUS_PROFILES")?["worker"]["accounting"]["paysHousingTax"]
        .as_bool()
        .ok_or("the catalog does not say whether a worker pays the housing tax")?;
    let definitions = figure("buildings", "buildingCatalog")?;

    let mut houses = Vec::new();
    let mut standing = BTreeMap::new();
    for (id, building) in &world.buildings {
        let name = definitions[&building.kind]["displayName"].as_str().ok_or_else(|| format!("\"{}\" has no catalog name", building.kind))?;
        standing.insert(id.clone(), name.to_owned());
        if catalog.category_of(&building.kind).map_err(|error| failed(&error))?.is_none() {
            continue;
        }
        houses.push(Taxpayer {
            id: id.clone(),
            level: u32::try_from(building.level).map_err(|_| format!("the house {id} has no valid level"))?,
            residents: building.inhabitants,
            rental_value: rental_value(catalog, &building.kind, building.level).map_err(|error| failed(&error))?,
        });
    }

    let levy = Levy {
        rate: opening.housing_tax_rate * opening.housing_tax_percent / 100.0,
        residents_owe,
        has_collector: opening.housing_tax_percent > 0.0,
    };
    let collection = collect_housing_tax(journal, chart, opening.hamlet_id, opening.date, &levy, &houses).map_err(|error| failed(&error))?;
    settle_deposit_interest(journal, chart, opening.hamlet_id, opening.delivered, opening.deposit_rate, &standing).map_err(|error| failed(&error))?;
    settle_state_arrears(journal, chart, arrears, opening.hamlet_id, opening.date, opening.month_name, &standing).map_err(|error| failed(&error))?;
    Ok(matches!(collection, Collection::NoCollector))
}
