//! What the player has chosen for the hamlet, and what a month makes of it: a tax is levied only while a founder collects it, the
//! policy rate is the one set only while the central bank works (`policyRateStatusOf`), a bank thin on capital lends no more
//! (`capitalStatusOf`), and the world's prices move on (`WorldMarket.js`).

use std::collections::BTreeMap;

use serde_json::Value;

use crate::employment::{FreeRule, StaffingRule, free_time_plan, staffing_plan};
use crate::founders::{founders_in_office, taxes_levied};
use crate::journal::{Journal, Line};
use crate::people::skill_level;
use crate::price::{PriceCatalog, PriceError};
use crate::rules::{Random, advance_world_market, draw_climate_year};
use crate::world::World;

#[derive(Debug, Clone)]
pub struct Choices {
    /// The VAT set on each good, in percent.
    vat_rates: BTreeMap<String, f64>,
    /// The duty set on each imported good.
    import_duty: BTreeMap<String, f64>,
    /// The duty set on each exported good.
    export_duty: BTreeMap<String, f64>,
    corporate_tax_rate: f64,
    policy_rate: f64,
    reserve_ratio: f64,
    default_policy_rate: f64,
    default_reserve_ratio: f64,
    /// How the player shares the founders out over their posts.
    pub founder_plan: Vec<StaffingRule>,
    pub free_time: Vec<FreeRule>,
    /// The month the world market stands at, counted from the first, and each traded good's price index then.
    world_month: i64,
    world_indices: BTreeMap<String, f64>,
    /// The world's harvest of the year: the market's crops follow it.
    world_harvest: f64,
    /// The year of the world's climate, and its phase.
    world_year: i64,
    world_phase: String,
    /// The last year the city's climate was drawn for, and its phase.
    climate_year: i64,
    climate_phase: String,
    /// The harvest factor of the last year drawn here; none while the climate is the one given.
    climate_factor: Option<f64>,
}

/// The values in force in a month.
#[derive(Debug, Clone, PartialEq)]
pub struct InForce {
    /// The share of each tax that is levied, in percent.
    pub tax_collection: BTreeMap<String, f64>,
    /// The founders the hamlet pays: those who hold a public office.
    pub paid_founders: i64,
    pub vat_rates: BTreeMap<String, f64>,
    pub import_duty: BTreeMap<String, f64>,
    pub export_duty: BTreeMap<String, f64>,
    pub corporate_tax_rate: f64,
    pub policy_rate: f64,
    pub reserve_ratio: f64,
    pub refinancing_available: bool,
    pub lending_frozen: bool,
    pub deposit_rate: f64,
}

impl Choices {
    pub fn from_json(recorded: &Value) -> Result<Self, String> {
        let missing = |name: &str| format!("the player's choices give no {name}");
        let figure = |value: &Value, name: &str| value.as_f64().ok_or_else(|| missing(name));
        let table = |value: &Value, name: &str| -> Result<BTreeMap<String, f64>, String> {
            let entries = value.as_object().ok_or_else(|| missing(name))?;
            entries.iter().map(|(key, value)| Ok((key.clone(), figure(value, name)?))).collect()
        };
        let one = |name: &str| figure(&recorded[name], name);
        let market = &recorded["worldMarket"];
        let year = |name: &str| recorded[name]["year"].as_i64().ok_or_else(|| missing(name));
        let phase = |name: &str| recorded[name]["phase"].as_str().map(str::to_owned).ok_or_else(|| missing(name));
        Ok(Self {
            world_year: year("worldClimate")?,
            world_phase: phase("worldClimate")?,
            climate_year: year("climate")?,
            climate_phase: phase("climate")?,
            climate_factor: None,
            vat_rates: table(&recorded["vatRates"], "vatRates")?,
            import_duty: table(&recorded["importDuty"], "importDuty")?,
            export_duty: table(&recorded["exportDuty"], "exportDuty")?,
            corporate_tax_rate: one("corporateTaxRate")?,
            policy_rate: one("policyRate")?,
            reserve_ratio: one("reserveRatio")?,
            default_policy_rate: one("defaultPolicyRate")?,
            default_reserve_ratio: one("defaultReserveRatio")?,
            founder_plan: staffing_plan(&recorded["founderPlan"]).map_err(|error| format!("the founders' plan: {error}"))?,
            free_time: free_time_plan(&recorded["freeTime"])?,
            world_month: market["monthKey"].as_i64().ok_or_else(|| missing("worldMarket.monthKey"))?,
            world_indices: table(&market["indices"], "worldMarket.indices")?,
            world_harvest: one("worldHarvest")?,
        })
    }

    /// What has been drawn and the game keeps: the world market and the climates (`gameSettings`).
    pub fn drawn(&self) -> Value {
        serde_json::json!({
            "worldMarket": { "monthKey": self.world_month, "indices": self.world_indices },
            "climate": { "year": self.climate_year, "phase": self.climate_phase, "harvestFactor": self.climate_factor },
            "worldClimate": { "year": self.world_year, "phase": self.world_phase, "harvestFactor": self.world_harvest },
        })
    }

    /// The city's harvest factor of a year whose climate was not drawn yet: the years are drawn in order (`YearClimate.js`). None for
    /// a year already drawn.
    pub fn new_climate(&mut self, catalog: &PriceCatalog, year: i64, random: &mut Random) -> Result<Option<f64>, PriceError> {
        let mut factor = None;
        while self.climate_year < year {
            let drawn = draw_climate_year(catalog, &self.climate_phase, random)?;
            self.climate_phase = drawn.phase;
            self.climate_year += 1;
            factor = Some(drawn.harvest_factor);
            self.climate_factor = factor;
        }
        Ok(factor)
    }

    /// The world's price indices in a month: drawn month after month from where the market stands, never redrawn. A month of a new
    /// year draws the world's climate of that year first, from `climate`.
    pub fn world_prices(
        &mut self,
        catalog: &PriceCatalog,
        month: i64,
        random: &mut Random,
        climate: &mut Random,
    ) -> Result<BTreeMap<String, f64>, PriceError> {
        if month < self.world_month {
            return Err(PriceError::new(format!("month {month} is past: the world market stands at {}", self.world_month)));
        }
        let listed = catalog.figure("derived", "tradedGoods")?.as_array().into_iter().flatten();
        let goods: Vec<String> = listed.filter_map(Value::as_str).map(str::to_owned).collect();
        while self.world_month < month {
            while self.world_year < (self.world_month + 1) / 12 {
                let drawn = draw_climate_year(catalog, &self.world_phase, climate)?;
                self.world_phase = drawn.phase;
                self.world_harvest = drawn.harvest_factor;
                self.world_year += 1;
            }
            advance_world_market(catalog, &goods, &mut self.world_indices, self.world_harvest, random)?;
            self.world_month += 1;
        }
        Ok(self.world_indices.clone())
    }

    /// The values in force on the city as it stands, its books as written so far.
    pub fn in_force(&self, catalog: &PriceCatalog, world: &World, journal: &Journal) -> Result<InForce, PriceError> {
        let skills = catalog.figure("socialCategories", "TAX_COLLECTION_SKILLS")?;
        let skills = skills.as_object().ok_or_else(|| PriceError::new("the tax collection skills are no table".to_owned()))?;
        let levied_percent = taxes_levied(catalog, world, &self.founder_plan)? as f64;
        let mut tax_collection = BTreeMap::new();
        for (tax, skill) in skills {
            let skill = skill.as_str().ok_or_else(|| PriceError::new(format!("no skill collects the {tax} tax")))?;
            let mut held = false;
            for building in world.buildings.values() {
                held |= building.inhabitants >= 1 && skill_level(catalog, building, skill)? >= 1;
            }
            tax_collection.insert(tax.clone(), if held { levied_percent } else { 0.0 });
        }
        let collected = |tax: &str| {
            tax_collection.get(tax).copied().ok_or_else(|| PriceError::new(format!("no skill collects the {tax} tax")))
        };
        let levied = |rates: &BTreeMap<String, f64>, percent: f64| {
            rates.iter().map(|(good, &rate)| (good.clone(), rate * percent / 100.0)).collect()
        };
        let refinancing_available = central_bank_works(catalog, world)?;
        let policy_rate = if refinancing_available { self.policy_rate } else { self.default_policy_rate };
        let spread = catalog
            .figure("bank", "SAVINGS_RATE_SPREAD")?
            .as_f64()
            .ok_or_else(|| PriceError::new("the savings spread is no figure".to_owned()))?;
        Ok(InForce {
            vat_rates: levied(&self.vat_rates, collected("vat")?),
            import_duty: levied(&self.import_duty, collected("customs")?),
            export_duty: levied(&self.export_duty, collected("customs")?),
            corporate_tax_rate: self.corporate_tax_rate * collected("corporate")? / 100.0,
            policy_rate,
            reserve_ratio: if refinancing_available { self.reserve_ratio } else { self.default_reserve_ratio },
            refinancing_available,
            lending_frozen: lending_frozen(catalog, world, journal)?,
            tax_collection,
            paid_founders: founders_in_office(catalog, world, &self.founder_plan)?,
            deposit_rate: (policy_rate - spread).max(0.0),
        })
    }
}

fn central_bank_works(catalog: &PriceCatalog, world: &World) -> Result<bool, PriceError> {
    let skill = catalog.figure("bank", "CENTRAL_BANK_SKILL")?;
    let definitions = catalog.figure("buildings", "buildingCatalog")?;
    Ok(world.buildings.values().any(|building| {
        let employment = &definitions[&building.kind]["employment"];
        &employment["requiredSkill"] == skill
            && employment["workerNeed"].as_i64().is_some_and(|posts| building.appointed_from.values().sum::<i64>() >= posts)
    }))
}

/// Whether the bank's equity is too thin against its loans for it to lend (nothing below, or under the least ratio).
fn lending_frozen(catalog: &PriceCatalog, world: &World, journal: &Journal) -> Result<bool, PriceError> {
    let Some((bank, _)) = world.buildings.iter().find(|(_, building)| building.kind == "Bank") else { return Ok(false) };
    let least = catalog
        .figure("bank", "MIN_CAPITAL_RATIO")?
        .as_f64()
        .ok_or_else(|| PriceError::new("the least capital ratio is no figure".to_owned()))?;
    let (mut equity, mut loans) = (0, 0);
    let books = journal.lines().iter().filter(|line| line.account_key() == Some(bank.as_str())).filter_map(Line::entry);
    for leg in books.flat_map(|entry| entry.legs()) {
        // Capital, the result carried and of the year, and what was distributed out of it.
        if matches!(leg.account.as_str(), "101" | "12" | "457") || leg.account.starts_with(['6', '7']) {
            equity += leg.credit - leg.debit;
        } else if leg.account == "274" {
            loans += leg.debit - leg.credit;
        }
    }
    Ok(equity < 0 || (loans > 0 && (equity as f64 / loans as f64) < least))
}
