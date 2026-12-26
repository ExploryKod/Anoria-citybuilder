//! The month's and the year's rules around the city: wages (`WageRatePolicy.js`, `AdjustWageRates.js`), climate
//! (`ClimatePolicy.js`), world prices (`WorldMarket.js`) and the wear of buildings (`SolidityPolicy.js`, `WearBuildings.js`).
//! The draws are the rest of the game's to give.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::employment::SkillMarket;
use crate::money::round_half_up;
use crate::price::{PriceCatalog, PriceError};

fn error(message: String) -> PriceError {
    PriceError::new(message)
}

fn number(value: &Value) -> Result<f64, PriceError> {
    value.as_f64().ok_or_else(|| error(format!("the catalog gives no number but {value}")))
}

/// A source of draws in [0, 1).
pub type Random<'r> = dyn FnMut() -> Result<f64, PriceError> + 'r;

/// Why a wage moved.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Signal {
    Shortage,
    Slack,
    Balanced,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WageMove {
    pub skill: String,
    pub level: i64,
    /// Monthly gross, in centimes.
    pub amount: i64,
    pub signal: Signal,
}

/// The wages the month's labour market moves. `current` holds the wages the market has already moved, by (skill, level), and whether
/// that was this very month; `floor` is the minimum wage, in centimes, when the hamlet has one.
pub fn settle_wages(
    catalog: &PriceCatalog,
    market: &[SkillMarket],
    current: &BTreeMap<(String, i64), (i64, bool)>,
    floor: Option<i64>,
) -> Result<Vec<WageMove>, PriceError> {
    let adjustment = catalog.figure("labourMarket", "WAGE_ADJUSTMENT")?;
    let max_step = number(&adjustment["maxMonthlyStep"])?;
    let gain = number(&adjustment["pressureGain"])?;
    let mut moves = Vec::new();
    for row in market {
        if row.jobs <= 0 {
            continue;
        }
        let known = current.get(&(row.skill.clone(), row.level));
        if known.is_some_and(|&(_, read_this_month)| read_this_month) {
            continue;
        }
        let wage = match known {
            Some(&(amount, _)) => amount,
            None => {
                if row.level != 1 {
                    return Err(error(format!("the skill \"{}\" is asked at level {}: a skill has one level", row.skill, row.level)));
                }
                let listed = &catalog.figure("labourMarket", "START_WAGE_BY_SKILL")?[&row.skill];
                let start = if listed.is_null() { catalog.figure("labourMarket", "START_WAGE_BASE")? } else { listed };
                round_half_up(number(start)? * 100.0)
            }
        };
        let (signal, pressure) = if row.vacancies > 0 {
            (Signal::Shortage, (row.vacancies as f64 / row.jobs as f64).min(1.0))
        } else if row.idle > 0 {
            (Signal::Slack, -(row.idle as f64 / row.jobs as f64).min(1.0))
        } else {
            (Signal::Balanced, 0.0)
        };
        let step = (pressure * gain).clamp(-max_step, max_step);
        let moved = round_half_up(wage as f64 / 100.0 * (1.0 + step) * 100.0);
        let amount = floor.map_or(moved, |floor| floor.max(moved));
        if amount != wage {
            moves.push(WageMove { skill: row.skill.clone(), level: row.level, amount, signal });
        }
    }
    Ok(moves)
}

/// The January revaluation of an indexed minimum wage (`RevalueMinimumWage.js`): `ratio` times what a citizen's month costs, in centimes.
/// `None` when it stays: the cost of living is unknown (a good nobody sells), or it gives the same wage.
pub fn revalued_minimum_wage(current: i64, cost_of_living: Option<f64>, ratio: f64) -> Result<Option<i64>, PriceError> {
    let Some(cost) = cost_of_living else {
        return Ok(None);
    };
    if cost <= 0.0 || ratio <= 0.0 {
        return Err(error(format!("the minimum wage is indexed on a cost of living and a ratio above zero, got {cost} and {ratio}")));
    }
    let wage = round_half_up(cost * ratio * 100.0);
    Ok((wage != current).then_some(wage))
}

#[derive(Debug, Clone, PartialEq)]
pub struct ClimateYear {
    pub phase: String,
    pub harvest_factor: f64,
}

fn thousandth(value: f64) -> f64 {
    round_half_up(value * 1000.0) as f64 / 1000.0
}

/// The climate of the year after one in `previous`.
pub fn draw_climate_year(catalog: &PriceCatalog, previous: &str, random: &mut Random) -> Result<ClimateYear, PriceError> {
    let phases = catalog.figure("climate", "CLIMATE_PHASES")?;
    let next = &phases[previous]["next"];
    if next.is_null() {
        return Err(error(format!("\"{previous}\" is not a phase of the climate")));
    }
    let order = catalog.figure("climate", "CLIMATE_DRAW_ORDER")?;
    let pick = random()?;
    let mut sum = 0.0;
    let mut phase = None;
    for candidate in order.as_array().into_iter().flatten().filter_map(Value::as_str) {
        sum += number(&next[candidate])?;
        phase = Some(candidate);
        if pick < sum {
            break;
        }
    }
    let phase = phase.ok_or_else(|| error("the climate has no phases".to_owned()))?;
    let center = number(&phases[phase]["center"])?;
    let swing = (random()? * 2.0 - 1.0) * number(&phases[phase]["spread"])?;
    Ok(ClimateYear { phase: phase.to_owned(), harvest_factor: thousandth(center + swing) })
}

/// The factor on a crop's yield in a year: the year's swing, as much as the crop feels it.
pub fn crop_harvest_factor(catalog: &PriceCatalog, category: &str, year_factor: f64) -> Result<f64, PriceError> {
    let goods = catalog.figure("resourceCategories", "RESOURCE_CATEGORY_PRESENTATION")?;
    let sensitivity =
        goods[category]["climateSensitivity"].as_f64().ok_or_else(|| error(format!("\"{category}\" is not a crop")))?;
    Ok(1.0 + sensitivity * (year_factor - 1.0))
}

/// One month of the world price of each traded good, in the order given (three draws each). `indices` holds where each stands.
pub fn advance_world_market(
    catalog: &PriceCatalog,
    goods: &[String],
    indices: &mut BTreeMap<String, f64>,
    world_harvest: f64,
    random: &mut Random,
) -> Result<(), PriceError> {
    let market = catalog.figure("trade", "WORLD_MARKET")?;
    let [reversion, volatility, floor, cap, coupling] =
        ["reversion", "volatility", "floor", "cap", "cropCoupling"].map(|name| number(&market[name]));
    let (reversion, volatility, floor, cap, coupling) = (reversion?, volatility?, floor?, cap?, coupling?);
    let presentation = catalog.figure("resourceCategories", "RESOURCE_CATEGORY_PRESENTATION")?;
    for good in goods {
        let index = *indices.get(good).ok_or_else(|| error(format!("\"{good}\" has no stored world price index")))?;
        let crop = presentation[good]["climateSensitivity"].is_number();
        let target = if crop { world_harvest.powf(-coupling) } else { 1.0 };
        let shock = (random()? + random()? + random()? - 1.5) * (2.0 / 1.5);
        let next = (index.ln() + reversion * (target.ln() - index.ln()) + volatility * shock).exp();
        indices.insert(good.clone(), thousandth(next).clamp(floor, cap));
    }
    Ok(())
}

/// What the rest of the game does when a building falls.
pub trait Ruins {
    /// How many people are in it now.
    fn people_inside(&mut self, id: &str) -> Result<usize, PriceError>;
    /// Demolishes it, with those of its people who are hit (their positions among those inside); a refused demolition kills nobody.
    fn demolish(&mut self, id: &str, dead: &[usize]) -> Result<(), PriceError>;
}

/// A building with a solidity bar.
#[derive(Debug, Clone, PartialEq)]
pub struct Standing {
    pub id: String,
    pub kind: String,
    pub solidity: f64,
}

/// A month's wear of the buildings that have a solidity, in the order given: those whose upkeep was not paid lose what their type
/// declares, the others are repaired a little, and a worn one may collapse.
pub fn wear_buildings(
    catalog: &PriceCatalog,
    buildings: &mut [Standing],
    neglected: &[String],
    ruins: &mut impl Ruins,
    random: &mut Random,
) -> Result<(), PriceError> {
    let figure = |name: &str| catalog.figure("solidity", name).and_then(number);
    let (repair, risk_below, full) = (figure("MONTHLY_REPAIR")?, figure("RISK_BELOW")?, figure("SOLIDITY_MAX")?);
    let wears = catalog.figure("derived", "monthlyWearByType")?;
    let (max_chance, casualty_share) = (figure("MAX_MONTHLY_COLLAPSE_CHANCE")?, figure("CASUALTY_SHARE")?);
    for Standing { id, kind, solidity } in buildings {
        if neglected.contains(id) {
            *solidity = (*solidity - number(&wears[kind.as_str()])?).max(0.0);
        } else {
            *solidity = (*solidity + repair).min(full);
        }
        let chance = if *solidity >= risk_below { 0.0 } else { max_chance * (1.0 - *solidity / risk_below) };
        // A draw for every building, sound or not.
        if random()? >= chance {
            continue;
        }
        let mut dead = Vec::new();
        for person in 0..ruins.people_inside(id)? {
            if random()? < casualty_share {
                dead.push(person);
            }
        }
        ruins.demolish(id, &dead)?;
    }
    Ok(())
}
