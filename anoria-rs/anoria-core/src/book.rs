//! The prices the chain sells at, built on what each stage's goods cost it (`PriceBook.js`, `StandardUnitCostPolicy.js`), the factor of
//! supply and demand at the shelf (`ScarcityPolicy.js`) and the freshness of a unit (`FreshnessPricePolicy.js`). Amounts are in centimes.

use std::collections::BTreeMap;

use crate::money::{scale, to_centimes};
use crate::price::{PriceCatalog, PriceError, Stage};

/// Months averaged to cost a stock, and months kept in the book.
const MONTHS_KEPT: usize = 4;
const MONTHS_PER_YEAR: u32 = 12;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Period {
    pub year: u32,
    pub month_index: u32,
}

impl Period {
    pub fn key(self) -> u32 {
        self.year * MONTHS_PER_YEAR + self.month_index
    }
}

/// What was delivered to a buyer over the window, summed per buyer and good.
#[derive(Debug, Clone)]
pub struct Inflow {
    pub buyer_id: String,
    pub category: String,
    pub stage: Stage,
    pub quantity: f64,
    /// In euros, as summed by the game.
    pub amount: f64,
}

/// What a producer's month costs apart from its inputs, in euros.
#[derive(Debug, Clone, Default)]
pub struct Costing {
    pub wage_by_skill: BTreeMap<String, f64>,
    pub maintenance_by_type: BTreeMap<String, f64>,
    pub employer_contribution_rate: f64,
}

#[derive(Debug)]
struct Month {
    average_costs: BTreeMap<(String, String), i64>,
    hub_cost_by_good: BTreeMap<String, i64>,
    costing: Costing,
    scarcity: BTreeMap<String, f64>,
}

#[derive(Debug, Default)]
pub struct PriceBook {
    months: BTreeMap<u32, Month>,
}

/// The factor on a shelf price given the months the stock is short (below 0) or plentiful.
pub fn scarcity_factor(gap_months: f64, slope_short: f64, slope_glut: f64, floor: f64, cap: f64) -> f64 {
    let share = gap_months / f64::from(MONTHS_PER_YEAR);
    let factor = if share < 0.0 { 1.0 - slope_short * share } else { 1.0 - slope_glut * share };
    factor.max(floor).min(cap)
}

impl PriceBook {
    /// The months whose deliveries cost what is sold in `period`, both ends included.
    pub fn window(catalog: &PriceCatalog, period: Period) -> Result<(u32, u32), PriceError> {
        let key = period.key();
        Ok((key.saturating_sub(catalog.cost_window_months()?), key.saturating_sub(1)))
    }

    pub fn is_ready(&self, period: Period) -> bool {
        self.months.contains_key(&period.key())
    }

    /// Reads a month's costs once, when it opens.
    pub fn open(&mut self, period: Period, inflows: &[Inflow], costing: Costing, scarcity: BTreeMap<String, f64>) {
        let key = period.key();
        if self.months.contains_key(&key) {
            return;
        }
        let mut average_costs = BTreeMap::new();
        let mut hub_totals: BTreeMap<&str, (f64, f64)> = BTreeMap::new();
        for row in inflows.iter().filter(|row| row.quantity > 0.0) {
            average_costs.insert((row.buyer_id.clone(), row.category.clone()), to_centimes(row.amount / row.quantity));
            if row.stage == Stage::Hub {
                let total = hub_totals.entry(&row.category).or_default();
                total.0 += row.quantity;
                total.1 += row.amount;
            }
        }
        let hub_cost_by_good =
            hub_totals.into_iter().map(|(category, (quantity, amount))| (category.to_owned(), to_centimes(amount / quantity))).collect();
        self.months.insert(key, Month { average_costs, hub_cost_by_good, costing, scarcity });
        // Only the latest months are kept, but never the one just opened.
        let extra = self.months.len().saturating_sub(MONTHS_KEPT);
        let dropped: Vec<u32> = self.months.keys().take(extra).copied().filter(|month| *month != key).collect();
        for month in dropped {
            self.months.remove(&month);
        }
    }

    fn month(&self, period: Period) -> Result<&Month, PriceError> {
        self.months
            .get(&period.key())
            .ok_or_else(|| PriceError::new(format!("the month {} of year {} was not opened", period.month_index, period.year)))
    }

    /// The cost of one unit a producer makes, `None` when its type declares no workforce.
    fn standard_cost(catalog: &PriceCatalog, month: &Month, building_type: &str, category: &str) -> Result<Option<i64>, PriceError> {
        let Some(workforce) = catalog.workforce(building_type)? else {
            return Ok(None);
        };
        let output = catalog.monthly_output(building_type, category)?;
        let wage = month
            .costing
            .wage_by_skill
            .get(workforce.skill)
            .ok_or_else(|| PriceError::new(format!("no wage for the skill \"{}\"", workforce.skill)))?;
        let maintenance = month
            .costing
            .maintenance_by_type
            .get(building_type)
            .ok_or_else(|| PriceError::new(format!("no upkeep for \"{building_type}\"")))?;
        let labour = workforce.workers * wage * (1.0 + month.costing.employer_contribution_rate);
        let mut inputs = 0.0;
        for (input, amount) in output.inputs {
            // Where the producer buys it: what the warehouses paid plus their margin, the reference chain before any delivery.
            let price = match month.hub_cost_by_good.get(input) {
                Some(paid) => catalog.price_from_cost(Stage::Hub, *paid)?,
                None => catalog.unit_price_at_stage(Stage::Hub, input)?,
            };
            inputs += amount * (price as f64 / 100.0);
        }
        Ok(Some(to_centimes((labour + maintenance + inputs) / output.units)))
    }

    /// What a unit in a building's stock cost it, without margin.
    pub fn stock_unit_cost(
        &self,
        catalog: &PriceCatalog,
        building_id: &str,
        building_type: &str,
        category: &str,
        period: Period,
    ) -> Result<i64, PriceError> {
        let month = self.month(period)?;
        let stage = catalog.stage_of(building_type)?;
        if stage == Stage::Producer || catalog.makes(building_type, category)? {
            let cost = if catalog.base_value(category)? > 0 { Self::standard_cost(catalog, month, building_type, category)? } else { None };
            return cost.map_or_else(|| catalog.unit_price_at_stage(Stage::Producer, category), Ok);
        }
        match month.average_costs.get(&(building_id.to_owned(), category.to_owned())) {
            Some(cost) => Ok(*cost),
            None => catalog.opening_unit_cost(stage, category),
        }
    }

    /// The unit price before tax a building sells a good or a service at.
    pub fn selling_price(
        &self,
        catalog: &PriceCatalog,
        building_id: &str,
        building_type: &str,
        category: &str,
        period: Period,
    ) -> Result<i64, PriceError> {
        let month = self.month(period)?;
        let stage = catalog.stage_of(building_type)?;
        let makes = catalog.makes(building_type, category)?;
        let service = catalog.is_service(category)?;
        if service && !makes {
            return catalog.unit_price_at_stage(stage, category);
        }
        // The price less the risk of the stock going bad unsold.
        let with_risk = |price: i64| -> Result<i64, PriceError> {
            if service {
                return Ok(price);
            }
            Ok(scale(price, &[1.0 - catalog.unsold_risk_discount(building_type, category)?]))
        };
        if stage == Stage::Producer || makes {
            if let Some(market) = catalog.market_price(category)? {
                return Ok(market);
            }
            let cost = if catalog.base_value(category)? > 0 { Self::standard_cost(catalog, month, building_type, category)? } else { None };
            return match cost {
                Some(cost) => with_risk(catalog.price_from_cost(Stage::Producer, cost)?),
                None => catalog.unit_price_at_stage(stage, category),
            };
        }
        let cost = match month.average_costs.get(&(building_id.to_owned(), category.to_owned())) {
            Some(cost) => *cost,
            None => catalog.opening_unit_cost(stage, category)?,
        };
        let price = with_risk(catalog.price_from_cost(stage, cost)?)?;
        // At the shelf the price follows supply and demand, once: the stages before do not.
        if stage != Stage::Distributor {
            return Ok(price);
        }
        match month.scarcity.get(category) {
            Some(factor) if *factor > 0.0 => Ok(scale(price, &[*factor])),
            _ => Err(PriceError::new(format!("the scarcity of \"{category}\" was not given"))),
        }
    }

    /// The price of the n-th unit (0 is the oldest) a seller hands out, by its freshness. `ages` are in step with the stock.
    pub fn fresh_unit_price(
        catalog: &PriceCatalog,
        base: i64,
        building_type: &str,
        category: &str,
        ages: &[(u32, i64)],
        nth: i64,
        turn: u32,
        days_per_month: u32,
    ) -> Result<i64, PriceError> {
        if catalog.is_service(category)? {
            return Ok(base);
        }
        let months = catalog.shelf_life_months_at(building_type, category)?;
        if months.is_infinite() {
            return Ok(base);
        }
        let life_turns = months * f64::from(days_per_month);
        let mut before = 0;
        for (born, amount) in ages {
            if nth < before + amount {
                let (full_above, floor) = catalog.freshness_curve(category)?;
                let remaining = life_turns - (f64::from(turn) - f64::from(*born));
                let share = (remaining / life_turns).max(0.0).min(1.0);
                let factor = if share >= full_above { 1.0 } else { floor + (1.0 - floor) * (share / full_above) };
                return Ok(scale(base, &[factor]));
            }
            before += amount;
        }
        Err(PriceError::new(format!("the stock holds {before} units, there is no unit number {nth} to price")))
    }
}
