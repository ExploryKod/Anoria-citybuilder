//! The price chain (`ValueChainCatalog.js`) and what an import costs and sells for (`ImportPricePolicy.js`), read from the catalog export
//! (`catalogs/anoria-catalogs.json`). A figure the catalog does not give is refused, naming it. Amounts are in centimes.

use std::collections::BTreeMap;
use std::fmt;

use serde_json::Value;

use crate::money::{scale, to_centimes};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PriceError(String);

impl PriceError {
    pub(crate) fn new(message: String) -> Self {
        Self(message)
    }
}

/// The workers a workplace needs and the skill it asks of them.
#[derive(Debug, Clone, Copy)]
pub struct Workforce<'c> {
    pub workers: f64,
    pub skill: &'c str,
}

/// What a producer makes in a month at full staffing, and what it draws for it.
#[derive(Debug)]
pub struct Output<'c> {
    pub units: f64,
    pub inputs: Vec<(&'c str, f64)>,
}

impl fmt::Display for PriceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[price] {}", self.0)
    }
}

impl std::error::Error for PriceError {}

fn missing(what: impl fmt::Display) -> PriceError {
    PriceError(format!("the catalog does not give {what}"))
}

/// The stages a good goes through, in the order they sell it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stage {
    Producer,
    Hub,
    Distributor,
}

const STAGES: [(Stage, &str); 3] = [(Stage::Producer, "producer"), (Stage::Hub, "hub"), (Stage::Distributor, "distributor")];

impl Stage {
    /// The catalogs' name of the stage.
    pub fn name(self) -> &'static str {
        STAGES[self as usize].1
    }
}

#[derive(Debug)]
struct Partner {
    price_level: f64,
    distance: f64,
    base_freight: f64,
}

#[derive(Debug)]
pub struct PriceCatalog {
    /// The goods and services as the export declares them.
    goods: serde_json::Map<String, Value>,
    margins: [f64; 3],
    merchant_margin: f64,
    /// Size from which a discount on freight applies, smallest first.
    volume_tiers: Vec<(f64, f64)>,
    partners: BTreeMap<String, Partner>,
    /// The building types, and the figures of the goods' catalog, as the export declares them.
    buildings: serde_json::Map<String, Value>,
    resources: Value,
    cost_window: Value,
    land_uses: Value,
    social_categories: Value,
    health: Value,
    departure_causes: Value,
    /// The whole export: the figures of the rules read by name.
    export: Value,
}

/// What one delivery of an import costs the merchants and what they sell it for, step by step: the sale is the sum of the rounded parts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Delivery {
    pub foreign: i64,
    pub transport: i64,
    pub customs_value: i64,
    pub duty: i64,
    pub cost: i64,
    pub margin: i64,
    pub sale: i64,
}

fn number(value: &Value, what: impl fmt::Display) -> Result<f64, PriceError> {
    value.as_f64().ok_or_else(|| missing(what))
}

fn text<'a>(value: &'a Value, what: impl fmt::Display) -> Result<&'a str, PriceError> {
    value.as_str().ok_or_else(|| missing(what))
}

impl PriceCatalog {
    /// `catalogs` is the `catalogs` object of the export.
    pub fn from_export(catalogs: &Value) -> Result<Self, PriceError> {
        let trade = &catalogs["trade"];
        let goods = catalogs["resourceCategories"]["RESOURCE_CATEGORY_PRESENTATION"]
            .as_object()
            .ok_or_else(|| missing("the goods"))?
            .clone();
        let mut margins = [0.0; 3];
        for (margin, (_, name)) in margins.iter_mut().zip(STAGES) {
            *margin = number(&catalogs["valueChain"]["MARGIN_BY_STAGE"][name], format_args!("the margin of a {name}"))?;
        }
        let mut volume_tiers = Vec::new();
        for tier in trade["TRADE_IMPORT"]["volumeTiers"].as_array().ok_or_else(|| missing("the volume tiers"))? {
            volume_tiers.push((number(&tier["from"], "a volume tier's size")?, number(&tier["discount"], "a volume tier's discount")?));
        }
        volume_tiers.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut partners = BTreeMap::new();
        for city in trade["TRADE_CATALOG"].as_array().ok_or_else(|| missing("the trade partners"))? {
            let id = text(&city["cityId"], "a partner's id")?;
            let development = text(&city["development"], format_args!("the development class of {id}"))?;
            let mode = text(&city["transport"]["mode"], format_args!("how {id} ships"))?;
            let partner = Partner {
                price_level: number(&trade["DEVELOPMENT_CLASSES"][development]["priceLevel"], format_args!("the price level of \"{development}\""))?,
                distance: number(&city["transport"]["distanceMultiplier"], format_args!("how far {id} is"))?,
                base_freight: number(&trade["TRADE_IMPORT"]["transportModes"][mode]["basePrice"], format_args!("the freight by \"{mode}\""))?,
            };
            partners.insert(id.to_owned(), partner);
        }
        Ok(Self {
            goods,
            margins,
            merchant_margin: number(&trade["TRADE_IMPORT"]["merchantMargin"], "the merchants' margin")?,
            volume_tiers,
            partners,
            buildings: catalogs["buildings"]["buildingCatalog"].as_object().ok_or_else(|| missing("the buildings"))?.clone(),
            resources: catalogs["resourceCategories"].clone(),
            cost_window: catalogs["valueChain"]["COST_WINDOW_MONTHS"].clone(),
            land_uses: catalogs["landUses"]["LAND_USES"].clone(),
            social_categories: catalogs["socialCategories"]["SOCIAL_CATEGORY"].clone(),
            health: catalogs["healthFactors"].clone(),
            departure_causes: catalogs["departureCauses"]["DEPARTURE_CAUSES"].clone(),
            export: catalogs.clone(),
        })
    }

    /// A figure a catalog module declares, refused when it does not.
    pub fn figure(&self, module: &str, name: &str) -> Result<&Value, PriceError> {
        let found = &self.export[module][name];
        if found.is_null() { Err(missing(format_args!("{module}.{name}"))) } else { Ok(found) }
    }

    /// The social category of a house type; `None` for a building that is no house.
    pub fn category_of(&self, building_type: &str) -> Result<Option<&Value>, PriceError> {
        let Some(group) = self.definition(building_type)?["residentialGroup"].as_str() else { return Ok(None) };
        let category = &self.social_categories[group];
        if category.is_null() { Err(missing(format_args!("the social category \"{group}\""))) } else { Ok(Some(category)) }
    }

    pub fn health_figure(&self, name: &str) -> Result<f64, PriceError> {
        number(&self.health[name], format_args!("the health figure {name}"))
    }

    pub fn health_factors(&self, name: &str) -> Result<&[Value], PriceError> {
        self.health[name].as_array().map(Vec::as_slice).ok_or_else(|| missing(format_args!("the health factors {name}")))
    }

    /// Every cause of departure, by its id.
    pub fn departure_causes(&self) -> Result<&serde_json::Map<String, Value>, PriceError> {
        self.departure_causes.as_object().ok_or_else(|| missing(format_args!("the causes of departure")))
    }

    pub fn land_use(&self, use_id: &str) -> Result<&Value, PriceError> {
        let found = &self.land_uses[use_id];
        if found.is_null() { Err(missing(format_args!("the land use \"{use_id}\""))) } else { Ok(found) }
    }

    pub fn cost_window_months(&self) -> Result<u32, PriceError> {
        self.cost_window.as_u64().and_then(|months| u32::try_from(months).ok()).ok_or_else(|| missing("the cost window"))
    }

    /// The good an import deal waits for; `None` for a good that is no such deal.
    pub fn import_good_of(&self, category: &str) -> Option<&str> {
        self.resources["RESOURCE_CATEGORY_PRESENTATION"][category]["importGood"].as_str()
    }

    pub fn is_service(&self, category: &str) -> Result<bool, PriceError> {
        // A category the catalog does not know is no service: it is refused where its figures are read.
        Ok(self.goods.get(category).is_some_and(|good| good["kind"].as_str() == Some("service")))
    }

    /// Whether a category is a good with a price of its own (`getGoodCategories`): no service, no deal.
    pub fn is_good(&self, category: &str) -> bool {
        self.goods.get(category).is_some_and(|good| {
            !matches!(good["kind"].as_str(), Some("service" | "importDeal")) && good["standsFor"].is_null() && good["baseValue"].is_number()
        })
    }

    pub fn building_types(&self) -> impl Iterator<Item = &str> {
        self.buildings.keys().map(String::as_str)
    }

    pub fn definition(&self, building_type: &str) -> Result<&Value, PriceError> {
        self.buildings.get(building_type).ok_or_else(|| missing(format_args!("the building \"{building_type}\"")))
    }

    pub fn roles(&self, building_type: &str) -> Result<&[Value], PriceError> {
        Ok(self.definition(building_type)?["resourceRoles"].as_array().map_or(&[], Vec::as_slice))
    }

    /// The entry a caller means (`findRoleEntry`): the only one of that role, else the first that covers the good and consumes in that mode.
    pub fn role_entry(
        &self,
        building_type: &str,
        role: &str,
        category: Option<&str>,
        consumption: Option<&str>,
    ) -> Result<Option<&Value>, PriceError> {
        let mut entries = self.roles(building_type)?.iter().filter(|entry| entry["role"] == role);
        let Some(first) = entries.next() else { return Ok(None) };
        if entries.next().is_none() {
            return Ok(Some(first));
        }
        Ok(self.roles(building_type)?.iter().filter(|entry| entry["role"] == role).find(|entry| {
            category.is_none_or(|category| Self::covers(entry, category))
                && consumption.is_none_or(|mode| entry["consumption"].as_str().unwrap_or("quantity") == mode)
        }))
    }

    pub fn has_role(&self, building_type: &str, role: &str, category: &str) -> Result<bool, PriceError> {
        Ok(self.roles(building_type)?.iter().any(|entry| entry["role"] == role && Self::covers(entry, category)))
    }

    /// The most a building holds, from the first role that declares a ceiling.
    pub fn max_stock(&self, building_type: &str) -> Result<Option<f64>, PriceError> {
        Ok(self.roles(building_type)?.iter().filter_map(|role| role["maxStock"].as_f64()).find(|ceiling| *ceiling > 0.0))
    }

    /// Whether a building type is, or carries, a deposit of a resource.
    pub fn holds_deposit(&self, building_type: &str, resource: &str) -> Result<bool, PriceError> {
        let definition = self.definition(building_type)?;
        Ok(definition["naturalResource"] == resource
            || definition["deposits"].as_array().is_some_and(|kinds| kinds.iter().any(|kind| kind == resource)))
    }

    /// The categories filed under one aggregate, over the whole catalog.
    pub fn categories_of_total(&self, total_key: &str) -> Vec<&str> {
        let mut categories: Vec<&str> = Vec::new();
        let roles = self.buildings.values().filter_map(|building| building["resourceRoles"].as_array()).flatten();
        for role in roles.filter(|role| role["totalKey"] == total_key) {
            for category in role["categories"].as_array().into_iter().flatten().filter_map(Value::as_str) {
                if !categories.contains(&category) {
                    categories.push(category);
                }
            }
        }
        categories
    }

    /// The aggregate a good is filed under, where it is stored first, else where it is used; the good itself when none. Two aggregates
    /// for one good in the same kind of place would depend on the catalog's order: refused.
    fn total_key_of<'c>(&'c self, category: &'c str) -> Result<&'c str, PriceError> {
        for storing in [true, false] {
            let mut keys = self
                .buildings
                .values()
                .filter_map(|building| building["resourceRoles"].as_array())
                .flatten()
                .filter(|role| matches!(role["role"].as_str(), Some("producer" | "collector" | "hub")) == storing)
                .filter(|role| Self::covers(role, category))
                .filter_map(|role| role["totalKey"].as_str());
            if let Some(first) = keys.next() {
                if let Some(other) = keys.find(|key| *key != first) {
                    return Err(PriceError(format!("\"{category}\" is filed under both \"{first}\" and \"{other}\"")));
                }
                return Ok(first);
            }
        }
        Ok(category)
    }

    /// The categories and the aggregate a stock write about a good uses (`stockShapeFor`).
    pub fn stock_shape<'c>(&'c self, category: &'c str, declared: Option<&'c str>) -> Result<(Vec<&'c str>, &'c str), PriceError> {
        let total_key = match declared {
            Some(key) => key,
            None => self.total_key_of(category)?,
        };
        let filed = self.categories_of_total(total_key);
        Ok((if filed.is_empty() { vec![category] } else { filed }, total_key))
    }

    /// The categories and the aggregate of a building's own role for a good.
    pub fn role_shape<'c>(
        &'c self,
        building_type: &str,
        role: &str,
        category: &'c str,
    ) -> Result<(Vec<&'c str>, &'c str), PriceError> {
        let entries: Vec<&Value> = self.roles(building_type)?.iter().filter(|entry| entry["role"] == role).collect();
        let entry = match entries.as_slice() {
            [only] => Some(*only),
            many => many.iter().copied().find(|entry| Self::covers(entry, category)),
        };
        let categories: Vec<&str> =
            entry.and_then(|entry| entry["categories"].as_array()).into_iter().flatten().filter_map(Value::as_str).collect();
        let total_key = match entry.and_then(|entry| entry["totalKey"].as_str()) {
            Some(key) => key,
            None if categories.len() == 1 => categories[0],
            None => return Err(PriceError(format!("\"{building_type}\" role \"{role}\" declares no totalKey"))),
        };
        Ok((categories, total_key))
    }

    fn covers(role: &Value, category: &str) -> bool {
        role["categories"].as_array().is_some_and(|categories| categories.iter().any(|kept| kept == category))
    }

    fn producer_role(&self, building_type: &str, category: &str) -> Result<Option<&Value>, PriceError> {
        Ok(self.roles(building_type)?.iter().find(|role| role["role"] == "producer" && Self::covers(role, category)))
    }

    pub fn makes(&self, building_type: &str, category: &str) -> Result<bool, PriceError> {
        Ok(self.producer_role(building_type, category)?.is_some())
    }

    /// The stage a building type sells at: its first role in the chain's order.
    pub fn stage_of(&self, building_type: &str) -> Result<Stage, PriceError> {
        let roles = self.roles(building_type)?;
        STAGES
            .iter()
            .find(|(_, name)| roles.iter().any(|role| role["role"] == *name))
            .map(|(stage, _)| *stage)
            .ok_or_else(|| PriceError(format!("\"{building_type}\" sells no good")))
    }

    /// What a stock is worth before any delivery: what the stage before sells at.
    pub fn opening_unit_cost(&self, stage: Stage, category: &str) -> Result<i64, PriceError> {
        match stage {
            Stage::Hub => self.unit_price_at_stage(Stage::Producer, category),
            Stage::Distributor => self.unit_price_at_stage(Stage::Hub, category),
            Stage::Producer => Err(PriceError(format!("a producer holds no stock of \"{category}\" bought from another stage"))),
        }
    }

    /// `None` for a workplace that declares no workforce.
    pub fn workforce(&self, building_type: &str) -> Result<Option<Workforce<'_>>, PriceError> {
        let building = self.buildings.get(building_type).ok_or_else(|| missing(format_args!("the building \"{building_type}\"")))?;
        let employment = &building["employment"];
        if employment["workerNeed"].as_f64().unwrap_or(0.0) == 0.0 {
            return Ok(None);
        }
        // The posts a month is costed on: a field's average over the year, the first ones of a workplace that grows.
        let workers = Some(number(&self.export["derived"]["costedPosts"][building_type], format_args!("the costed posts of \"{building_type}\""))?);
        let skill = employment["requiredSkill"].as_str();
        Ok(workers.zip(skill).map(|(workers, skill)| Workforce { workers, skill }))
    }

    pub fn monthly_output(&self, building_type: &str, category: &str) -> Result<Output<'_>, PriceError> {
        let role = self
            .producer_role(building_type, category)?
            .ok_or_else(|| PriceError(format!("\"{building_type}\" has no producer role for \"{category}\"")))?;
        let cycle = role["cycle"].as_array();
        let mut inputs = Vec::new();
        let input_of = |input: &Value| -> Result<(String, f64), PriceError> {
            Ok((text(&input["category"], "an input's good")?.to_owned(), number(&input["amount"], "an input's amount")?))
        };
        let units = if let Some(steps) = cycle {
            let first = steps.first().ok_or_else(|| missing(format_args!("a step in the cycle of \"{building_type}\"")))?;
            // A step that names no interval comes every month, one with no factor changes nothing: what the catalog's cycle means.
            let interval = first["when"]["interval"].as_f64().unwrap_or(1.0);
            let start = first["amount"].as_f64().unwrap_or(0.0);
            steps[1..].iter().fold(start, |value, step| value * step["factor"].as_f64().unwrap_or(1.0)) / interval
        } else {
            let amount = number(&role["amount"], format_args!("what \"{building_type}\" makes"))?;
            match role["schedule"]["unit"].as_str() {
                Some("season" | "month") => amount / 12.0,
                _ => amount,
            }
        };
        if let Some(steps) = cycle {
            let interval = steps[0]["when"]["interval"].as_f64().unwrap_or(1.0);
            for input in steps.iter().filter_map(|step| step["inputs"].as_array()).flatten() {
                let (name, amount) = input_of(input)?;
                inputs.push((name, amount / interval));
            }
        }
        for input in role["inputs"].as_array().into_iter().flatten() {
            let (name, amount) = input_of(input)?;
            // One only some months ask for is spread over the year.
            let share = input["when"]["values"].as_array().map_or(1.0, |months| months.len() as f64 / 12.0);
            inputs.push((name, amount * share));
        }
        if !(units > 0.0) {
            return Err(PriceError(format!("\"{building_type}\" makes no unit of \"{category}\" a month")));
        }
        let inputs = inputs
            .into_iter()
            .map(|(name, amount)| {
                let (known, _) = self.goods.get_key_value(&name).ok_or_else(|| missing(format_args!("\"{name}\"")))?;
                Ok((known.as_str(), amount))
            })
            .collect::<Result<_, PriceError>>()?;
        Ok(Output { units, inputs })
    }

    /// The life of a good where the building keeps it, in months: infinite for a good that never goes bad.
    pub fn shelf_life_months_at(&self, building_type: &str, category: &str) -> Result<f64, PriceError> {
        let hub = self.roles(building_type)?.iter().find(|role| role["role"] == "hub" && Self::covers(role, category));
        let factor = hub.and_then(|role| role["shelfLifeFactor"].as_f64()).unwrap_or(1.0);
        let mut good = category;
        while let Some(other) = self.good(good)?["standsFor"].as_str() {
            good = other;
        }
        let months = &self.resources["SHELF_LIFE_MONTHS"][good];
        let months = if months == "Infinity" { f64::INFINITY } else { number(months, format_args!("the shelf life of \"{good}\""))? };
        Ok(months * factor)
    }

    /// The share cut from a seller's price for the risk of its stock going bad unsold.
    pub fn unsold_risk_discount(&self, building_type: &str, category: &str) -> Result<f64, PriceError> {
        let risk = &self.resources["UNSOLD_RISK"];
        let horizon = number(&risk["horizonMonths"], "the horizon of the unsold risk")?;
        let discount = number(&risk["maxDiscount"], "the discount of the unsold risk")?;
        Ok(discount * (1.0 - (self.shelf_life_months_at(building_type, category)? / horizon).min(1.0)))
    }

    /// The share of life above which a unit keeps its full price, and the factor on the day it goes bad.
    pub fn freshness_curve(&self, category: &str) -> Result<(f64, f64), PriceError> {
        let own = &self.resources["FRESHNESS_PRICE_BY_CATEGORY"][category];
        // The catalog's own rule: a good with no curve of its own follows the common one.
        let curve = if own.is_null() { &self.resources["FRESHNESS_PRICE_DEFAULT"] } else { own };
        Ok((
            number(&curve["fullPriceAboveLifeShare"], "the freshness curve")?,
            number(&curve["floor"], "the freshness curve")?,
        ))
    }

    fn good(&self, category: &str) -> Result<&Value, PriceError> {
        self.goods.get(category).ok_or_else(|| missing(format_args!("\"{category}\"")))
    }

    /// The price the market gives a good; `None` for one sold at its cost and a margin.
    pub fn market_price(&self, category: &str) -> Result<Option<i64>, PriceError> {
        Ok(self.good(category)?["marketPrice"].as_f64().map(to_centimes))
    }

    /// The base value, that of the good a deal stands for.
    pub fn base_value(&self, category: &str) -> Result<i64, PriceError> {
        let good = self.good(category)?;
        match good["standsFor"].as_str() {
            Some(other) => self.base_value(other),
            None => Ok(to_centimes(number(&good["baseValue"], format_args!("the base value of \"{category}\""))?)),
        }
    }

    /// The unit price a good has once the stage has sold it: the base value, marked up by every stage up to it. A service is not marked up.
    pub fn unit_price_at_stage(&self, stage: Stage, category: &str) -> Result<i64, PriceError> {
        let base = self.base_value(category)?;
        if self.good(category)?["kind"].as_str() == Some("service") {
            return Ok(base);
        }
        let factors: Vec<f64> = self.margins[..=stage as usize].iter().map(|margin| 1.0 + margin).collect();
        Ok(scale(base, &factors))
    }

    /// What a building sells at, built on what its stock cost it (in centimes): the cost marked up by its own stage's margin.
    pub fn price_from_cost(&self, stage: Stage, unit_cost: i64) -> Result<i64, PriceError> {
        if unit_cost <= 0 {
            return Err(PriceError(format!("a unit of cost {unit_cost} cannot be priced")));
        }
        Ok(scale(unit_cost, &[1.0 + self.margins[stage as usize]]))
    }

    /// `multiplier` is the city's premium on the good, `reference_price` the world's price of the good (centimes).
    pub fn import_delivery(
        &self,
        city_id: &str,
        good: &str,
        multiplier: f64,
        quantity: f64,
        duty_rate: f64,
        world_index: f64,
        reference_price: i64,
    ) -> Result<Delivery, PriceError> {
        let above_zero = |value: f64, what: &str| {
            if value > 0.0 { Ok(()) } else { Err(PriceError(format!("{what} of {good} from {city_id} must be above 0, got {value}"))) }
        };
        above_zero(world_index, "the world price index")?;
        above_zero(quantity, "the quantity")?;
        above_zero(multiplier, "the premium")?;
        above_zero(reference_price as f64, "the reference price")?;
        if !(duty_rate.is_finite() && duty_rate >= 0.0) {
            return Err(PriceError(format!("the import duty of {good} must be a rate >= 0, got {duty_rate}")));
        }
        let partner = self.partners.get(city_id).ok_or_else(|| missing(format_args!("the partner \"{city_id}\"")))?;
        let weight = number(&self.good(good)?["transportWeight"], format_args!("the transport weight of \"{good}\""))?;
        let discount = self.volume_tiers.iter().rev().find(|(from, _)| quantity >= *from).map_or(0.0, |(_, discount)| *discount);
        let freight_per_unit = partner.base_freight * partner.distance * weight * (1.0 - discount);

        let foreign = scale(reference_price, &[partner.price_level, multiplier, quantity, world_index]);
        let transport = to_centimes(quantity * freight_per_unit);
        let customs_value = foreign + transport;
        let duty = scale(customs_value, &[duty_rate]);
        let cost = customs_value + duty;
        let margin = scale(cost, &[self.merchant_margin]);
        Ok(Delivery { foreign, transport, customs_value, duty, cost, margin, sale: cost + margin })
    }
}
