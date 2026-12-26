//! The construction sites of the hamlet (`SiteWorkPolicy.js`, `WorkConstructionSites.js`, `SiteMaterials.js`, `RecordSiteCosts.js`): each day those who build for nothing and
//! the builders of the construction companies (`depots.rs`) fetch the goods a site lacks and build. The game orders the sites and puts the finished buildings on the map; the day of work is played here.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::depots::{CrewFacts, SiteDemand};
use crate::entry::Leg;
use crate::founders::amateur_builders;
use crate::harvest::is_operational;
use crate::ledger::{Date, Request};
use crate::employment::StaffingRule;
use crate::price::{PriceCatalog, PriceError};
use crate::serving::{self, Market};
use crate::world::{Building, World, amount_of, distance, take};

/// The works in progress, in the city's books, and its money at the central bank.
const WORK_IN_PROGRESS: &str = "231";
const TREASURY: &str = "515";
const PERSONAL_ACCOUNT: &str = "particulier";

/// Goods brought to a site on its last day, and where they came from, for the map to show.
#[derive(Debug, Clone, PartialEq)]
pub struct Trip {
    pub good: String,
    pub units: i64,
    pub x: i64,
    pub y: i64,
    /// The company that brought them; none for those who build for nothing.
    pub by: Option<String>,
}

impl Trip {
    fn from_json(row: &Value) -> Option<Self> {
        Some(Self {
            good: row["good"].as_str()?.to_owned(),
            units: row["units"].as_i64()?,
            x: row["x"].as_i64()?,
            y: row["y"].as_i64()?,
            by: row["by"].as_str().map(str::to_owned),
        })
    }

    fn to_json(&self) -> Value {
        json!({ "good": self.good, "units": self.units, "x": self.x, "y": self.y, "by": self.by })
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Site {
    pub id: String,
    pub kind: String,
    pub x: i64,
    pub y: i64,
    /// The tiles of its footprint.
    pub tiles: i64,
    /// The tent whose place it takes.
    pub replaces: Option<String>,
    /// The account that pays the works, its building then its kind; none for the city.
    pub payer: Option<(String, String)>,
    /// The city's share of the works somebody else pays, in percent.
    pub subsidy_percent: i64,
    /// What a construction company asks for all of it, in centimes.
    pub quote: i64,
    /// Its box: 1 is served first.
    /// Whether the player lets a construction company work on it (and bill it).
    pub with_company: bool,
    pub priority: i64,
    pub ordered_turn: i64,
    /// The last day played on it: a day is never worked twice.
    pub worked_turn: i64,
    pub goods: BTreeMap<String, i64>,
    pub work_done: i64,
    /// The points given to a unit that is not brought yet.
    pub effort: i64,
    /// The points the companies gave it, which the city was billed for.
    pub company_work: i64,
    /// Those who worked on the last day, and how many of them each company sent.
    pub builders: i64,
    pub crews: BTreeMap<String, i64>,
    pub trips: Vec<Trip>,
    /// Why it did not move on the last day played.
    pub waiting: Option<String>,
}

impl Site {
    pub fn from_json(row: &Value) -> Result<Self, String> {
        let missing = |name: &str| format!("a construction site gives no {name}: {row}");
        let whole = |name: &str| row[name].as_i64().ok_or_else(|| missing(name));
        let text = |name: &str| row[name].as_str().map(str::to_owned).ok_or_else(|| missing(name));
        let units = |name: &str| -> Result<BTreeMap<String, i64>, String> {
            let table = row[name].as_object().ok_or_else(|| missing(name))?;
            table.iter().map(|(key, units)| Ok((key.clone(), units.as_i64().ok_or_else(|| missing(name))?))).collect()
        };
        let payer = match &row["payer"] {
            Value::Null if row.get("payer").is_some() => None,
            payer => Some((
                payer["buildingId"].as_str().ok_or_else(|| missing("payer"))?.to_owned(),
                payer["accountKind"].as_str().ok_or_else(|| missing("payer"))?.to_owned(),
            )),
        };
        if row.get("replaces").is_none() {
            return Err(missing("replaces"));
        }
        Ok(Self {
            replaces: row["replaces"].as_str().map(str::to_owned),
            payer,
            subsidy_percent: whole("subsidyPercent")?,
            id: text("id")?,
            kind: text("type")?,
            x: whole("x")?,
            y: whole("y")?,
            tiles: whole("width")? * whole("height")?,
            with_company: row["withCompany"].as_bool().ok_or_else(|| missing("withCompany"))?,
            priority: whole("priority")?,
            ordered_turn: whole("orderedTurn")?,
            worked_turn: whole("workedTurn")?,
            quote: (row["quote"].as_f64().ok_or_else(|| missing("quote"))? * 100.0).round() as i64,
            goods: units("goods")?,
            company_work: whole("companyWork")?,
            crews: units("crews")?,
            trips: row["trips"].as_array().and_then(|trips| trips.iter().map(Trip::from_json).collect()).ok_or_else(|| missing("trips"))?,
            work_done: whole("workDone")?,
            effort: whole("effort")?,
            builders: whole("builders")?,
            waiting: row["waiting"].as_str().map(str::to_owned),
        })
    }

    /// The fields a day of work moves, as the game stores them.
    pub fn progress(&self) -> Value {
        json!({
            "goods": self.goods, "workDone": self.work_done, "effort": self.effort, "companyWork": self.company_work, "builders": self.builders, "crews": self.crews,
            "trips": self.trips.iter().map(Trip::to_json).collect::<Vec<_>>(), "waiting": self.waiting, "workedTurn": self.worked_turn,
        })
    }
}

fn wrong(what: impl std::fmt::Display) -> PriceError {
    PriceError::new(format!("[sites] {what}"))
}

/// The figures of `ConstructionSiteCatalog.js`.
struct Figures<'a> {
    daily_work: i64,
    haul: i64,
    range: i64,
    catalog: &'a PriceCatalog,
}

/// What a site asks for in all (`siteNeedsOf`).
struct Needs<'a> {
    /// A builder must hold one of them.
    skills: Vec<&'a str>,
    max_builders: i64,
    work: i64,
    goods: BTreeMap<&'a str, i64>,
}

impl<'a> Figures<'a> {
    fn of(catalog: &'a PriceCatalog) -> Result<Self, PriceError> {
        let whole = |name: &str| catalog.figure("constructionSites", name)?.as_i64().ok_or_else(|| wrong(format!("{name} is no whole number")));
        Ok(Self {
            daily_work: whole("BUILDER_DAILY_WORK")?,
            haul: whole("HAUL_WORK_PER_UNIT")?,
            range: whole("SITE_GATHERING_RANGE")?,
            catalog,
        })
    }

    /// The kind of a site: the one that takes the place of a tent builds a real house.
    fn kind_of(&self, site: &Site) -> Result<&'a str, PriceError> {
        if site.replaces.is_some() {
            return self.catalog.figure("constructionSites", "HOUSE_SITE_KIND")?.as_str().ok_or_else(|| wrong("HOUSE_SITE_KIND is no name"));
        }
        let by_type = &self.catalog.figure("constructionSites", "SITE_KIND_BY_TYPE")?[&site.kind];
        let kind = if by_type.is_null() {
            let category = self.catalog.definition(&site.kind)?["construction"]["category"].as_str().unwrap_or_default();
            &self.catalog.figure("constructionSites", "SITE_KIND_BY_CATEGORY")?[category]
        } else {
            by_type
        };
        kind.as_str().ok_or_else(|| wrong(format!("\"{}\" is built without a site", site.kind)))
    }

    fn needs(&self, site: &Site) -> Result<Needs<'a>, PriceError> {
        let kind = self.kind_of(site)?;
        let facts = &self.catalog.figure("constructionSites", "SITE_KINDS")?[kind];
        let whole = |name: &str| facts[name].as_i64().ok_or_else(|| wrong(format!("the kind of site \"{kind}\" gives no {name}")));
        let mut goods: BTreeMap<&str, i64> = BTreeMap::new();
        for (table, times) in [("goods", 1), ("goodsPerTile", site.tiles)] {
            for (good, units) in facts[table].as_object().ok_or_else(|| wrong(format!("the kind of site \"{kind}\" gives no {table}")))? {
                *goods.entry(good).or_default() += times * units.as_i64().ok_or_else(|| wrong(format!("\"{good}\" is asked for in no whole number")))?;
            }
        }
        let mut skills = skills_of(facts).ok_or_else(|| wrong(format!("the kind of site \"{kind}\" names no skills")))?;
        if !site.with_company {
            // Kept from the companies: only those who build for nothing.
            let first = self.first_houses_skill()?;
            skills.retain(|skill| *skill == first);
            if skills.is_empty() {
                return Err(wrong(format!("the site {} (\"{}\") is kept from the companies, and nobody else can build it", site.id, site.kind)));
            }
        }
        Ok(Needs {
            skills,
            max_builders: whole("maxBuilders")?,
            work: whole("work")? + whole("workPerTile")? * site.tiles,
            goods,
        })
    }

    /// The trade of those who build for nothing.
    fn first_houses_skill(&self) -> Result<&'a str, PriceError> {
        self.catalog.figure("socialCategories", "FIRST_HOUSES_SKILL")?.as_str().ok_or_else(|| wrong("FIRST_HOUSES_SKILL is no name"))
    }

    fn value_of(&self, good: &str) -> Result<i64, PriceError> {
        let value = self.catalog.figure("constructionSites", "SITE_GOOD_VALUES")?[good].as_f64();
        value.map(|euros| (euros * 100.0).round() as i64).ok_or_else(|| wrong(format!("the catalog gives no value to \"{good}\"")))
    }
}

/// The building a site can take with the goods it holds.
fn work_allowed(needs: &Needs, goods: &BTreeMap<String, i64>) -> i64 {
    let wanted: i64 = needs.goods.values().sum();
    if wanted == 0 { needs.work } else { needs.work * goods.values().sum::<i64>() / wanted }
}

/// The units a site still waits for, in the order they are fetched.
fn missing<'a>(needs: &Needs<'a>, site: &Site) -> Vec<(&'a str, i64)> {
    needs.goods.iter().map(|(good, wanted)| (*good, wanted - site.goods.get(*good).copied().unwrap_or(0))).filter(|(_, units)| *units > 0).collect()
}

/// A construction company at work: one of its organisers is there.
struct Depot {
    id: String,
    facts: CrewFacts,
    organisers: i64,
    /// Those of its builders not sent anywhere yet, by trade.
    builders: BTreeMap<String, i64>,
}

/// What a day on the sites is played under.
pub struct SiteDay<'a, M: Market> {
    pub market: &'a M,
    /// What a hub sells a unit of a good at, in centimes.
    pub price: &'a dyn Fn(&World, &str, &str) -> Result<i64, PriceError>,
    pub founder_plan: &'a [StaffingRule],
    pub date: Date,
    /// The city's money, in centimes.
    pub cash: i64,
    /// What each household that borrowed has still to draw of its loan, in centimes.
    pub loans: &'a BTreeMap<String, i64>,
    /// What an account that has a house built holds, in centimes: its building, its kind.
    pub payer_cash: &'a dyn Fn(&str, &str) -> i64,
    /// What a company holds before its day on the sites, in centimes.
    pub company_cash: &'a dyn Fn(&str) -> i64,
}

enum Draw {
    Piece(String, i64),
    Hub { id: String, units: i64, price: i64 },
}

impl Draw {
    fn units(&self) -> i64 {
        match self {
            Self::Piece(_, units) | Self::Hub { units, .. } => *units,
        }
    }
}

/// The construction companies that work today, in the order of their ids: an organiser is there. Only the builders who are not sick can be sent.
fn depots_at_work(catalog: &PriceCatalog, world: &World) -> Result<Vec<Depot>, PriceError> {
    let mut depots = Vec::new();
    for (id, building) in &world.buildings {
        let Some(staff) = &building.depot else { continue };
        let facts = CrewFacts::of(catalog, &building.kind)?.ok_or_else(|| wrong(format!("{id} has crews and is no construction company")))?;
        let mut depot = Depot { id: id.clone(), facts, organisers: 0, builders: BTreeMap::new() };
        for crew in &staff.crews {
            if crew.organiser {
                depot.organisers += crew.present();
            } else {
                *depot.builders.entry(crew.skill.clone()).or_default() += crew.present();
            }
        }
        if depot.organisers > 0 {
            depots.push(depot);
        }
    }
    Ok(depots)
}

struct Materials<'a, 'd, M: Market> {
    figures: &'a Figures<'a>,
    world: &'a mut World,
    day: &'a SiteDay<'d, M>,
}

impl<M: Market> Materials<'_, '_, M> {
    fn nearest(&self, (x, y): (i64, i64), keep: impl Fn(&Building) -> Result<bool, PriceError>) -> Result<Vec<String>, PriceError> {
        let here = Building { x, y, ..Building::default() };
        let mut found = Vec::new();
        for (id, building) in &self.world.buildings {
            if keep(building)? {
                found.push((distance(&here, building), building.y, building.x, id.clone()));
            }
        }
        found.sort();
        Ok(found.into_iter().map(|(.., id)| id).collect())
    }

    /// The trees and rocks around a place.
    fn plan_on_map(&self, (x, y): (i64, i64), good: &str, wanted: i64) -> Result<Vec<Draw>, PriceError> {
        let catalog = self.figures.catalog;
        let here = Building { x, y, ..Building::default() };
        let mut draws = Vec::new();
        let mut left = wanted;
        let pieces = self.nearest((x, y), |piece| {
            Ok(!piece.planted && amount_of(&piece.stocks, good) > 0 && distance(&here, piece) <= self.figures.range && catalog.holds_deposit(&piece.kind, good)?)
        })?;
        for id in pieces {
            if left == 0 {
                break;
            }
            let units = left.min(amount_of(&self.world.buildings[&id].stocks, good));
            draws.push(Draw::Piece(id, units));
            left -= units;
        }
        Ok(draws)
    }

    /// The trees and rocks around the site first, then the warehouses, with the money there is.
    fn plan(&self, site: &Site, good: &str, wanted: i64, purse: &mut i64) -> Result<Vec<Draw>, PriceError> {
        let catalog = self.figures.catalog;
        let mut draws = self.plan_on_map((site.x, site.y), good, wanted)?;
        let mut left = wanted - draws.iter().map(Draw::units).sum::<i64>();
        if left == 0 {
            return Ok(draws);
        }
        for id in self.nearest((site.x, site.y), |hub| Ok(catalog.has_role(&hub.kind, "hub", good)? && is_operational(catalog, hub)?))? {
            if left == 0 {
                break;
            }
            let held = left.min(serving::available_to(catalog, self.world, self.day.market, &id, good, &site.id, i64::from(self.day.date.turn))?);
            if held <= 0 {
                continue;
            }
            let price = (self.day.price)(self.world, &id, good)?;
            let units = if price > 0 { held.min((*purse / price).max(0)) } else { held };
            if units == 0 {
                continue;
            }
            *purse -= units * price;
            draws.push(Draw::Hub { id, units, price });
            left -= units;
        }
        Ok(draws)
    }

    fn available<'g>(&self, site: &Site, missing: &[(&'g str, i64)], cash: i64) -> Result<BTreeMap<&'g str, i64>, PriceError> {
        let mut purse = cash;
        let mut found = BTreeMap::new();
        for (good, units) in missing {
            found.insert(*good, self.plan(site, good, *units, &mut purse)?.iter().map(Draw::units).sum());
        }
        Ok(found)
    }

    /// Takes units of a good off a piece of the map, which leaves with the last of what does not grow back.
    fn gather(&mut self, id: &str, good: &str, units: i64) -> Result<(), PriceError> {
        let grows_back = self.figures.catalog.figure("wildFoods", "WILD_FOODS")?;
        let piece = self.world.buildings.get_mut(id).expect("a piece planned from the world");
        *piece.stocks.entry(good.to_owned()).or_default() -= units;
        // A felled tree takes its game with it.
        if piece.stocks.iter().all(|(kind, held)| *held <= 0 || !grows_back[kind].is_null()) {
            self.world.buildings.remove(id);
        }
        Ok(())
    }

    /// What the organisers bring from the map around the yard, the good it has the least of first. It costs nothing.
    fn fill_yard(&mut self, depot: &Depot) -> Result<(), PriceError> {
        let yard = &self.world.buildings[&depot.id];
        let place = (yard.x, yard.y);
        let mut goods: Vec<(i64, &String, i64)> = depot.facts.yard_goods.iter().map(|(good, most)| (amount_of(&yard.stocks, good), good, *most)).collect();
        goods.sort();
        let mut left = depot.organisers * depot.facts.units_per_organiser;
        for (held, good, most) in goods {
            let wanted = left.min(most - held);
            if wanted <= 0 {
                continue;
            }
            for draw in self.plan_on_map(place, good, wanted)? {
                let Draw::Piece(id, units) = draw else { continue };
                self.gather(&id, good, units)?;
                self.move_yard(&depot.id, good, units);
                left -= units;
            }
        }
        Ok(())
    }

    fn move_yard(&mut self, depot: &str, good: &str, units: i64) {
        *self.world.buildings.get_mut(depot).expect("a company of the world").stocks.entry(good.to_owned()).or_default() += units;
    }

    /// `buyer`: the company that pays, none for the city. Returns where the goods were taken.
    fn take(&mut self, site: &Site, good: &str, units: i64, buyer: Option<&str>, cash: &mut i64, lines: &mut Vec<Request>) -> Result<Vec<Trip>, PriceError> {
        let draws = self.plan(site, good, units, &mut cash.clone())?;
        if draws.iter().map(Draw::units).sum::<i64>() != units {
            return Err(wrong(format!("{units} of \"{good}\" were planned for the site {} and are no longer there", site.id)));
        }
        let turn = self.day.date.turn;
        let mut gathered = 0;
        let mut trips = Vec::new();
        for draw in draws {
            let (Draw::Piece(from, _) | Draw::Hub { id: from, .. }) = &draw;
            let place = &self.world.buildings[from];
            trips.push(Trip { good: good.to_owned(), units: draw.units(), x: place.x, y: place.y, by: buyer.map(str::to_owned) });
            match draw {
                Draw::Piece(id, units) => {
                    gathered += units;
                    self.gather(&id, good, units)?;
                }
                Draw::Hub { id, units, price } => {
                    serving::take(self.figures.catalog, self.world, self.day.market, &id, good, &site.id, units, i64::from(turn))?;
                    let hub = self.world.buildings.get_mut(&id).expect("a hub planned from the world");
                    let (categories, total_key) = self.figures.catalog.role_shape(&hub.kind, "hub", good)?;
                    take(&mut hub.stocks, good, units, &categories, total_key);
                    let amount = units * price;
                    if amount == 0 {
                        continue;
                    }
                    *cash -= amount;
                    let mut key = format!("site:{turn}:{}:{good}:{id}", site.id);
                    if let Some(depot) = buyer {
                        key = format!("{key}:{depot}");
                        lines.push(Request {
                            kind: "producer_purchase".to_owned(),
                            amount,
                            description: format!("Matériaux de chantier ({units} unités)"),
                            resource: Some(good.to_owned()),
                            building_instance_id: Some(depot.to_owned()),
                            account_building_id: Some(depot.to_owned()),
                            counterparty: Some(id.clone()),
                            transaction_id: Some(key.clone()),
                            business_key: Some(key.clone()),
                            ..Request::default()
                        });
                    } else {
                        lines.push(Request { counterparty: Some(id.clone()), ..spent(site, amount, good, &key) });
                    }
                    lines.push(Request {
                        kind: "producer_revenue".to_owned(),
                        amount,
                        description: format!("Vente à un chantier ({units} unités)"),
                        building_instance_id: Some(id.clone()),
                        account_building_id: Some(id),
                        transaction_id: Some(key.clone()),
                        business_key: Some(format!("{key}:producer_revenue")),
                        ..Request::default()
                    });
                }
            }
        }
        // What a company takes from the map costs it nothing: its bill is the city's cost.
        let amount = gathered * self.figures.value_of(good)?;
        if amount > 0 && buyer.is_none() {
            lines.push(Request {
                kind: "od_site_materials".to_owned(),
                amount,
                description: described(site),
                building_instance_id: Some(site.id.clone()),
                resource: Some(good.to_owned()),
                business_key: Some(format!("site:{turn}:{}:{good}:map", site.id)),
                ..Request::default()
            });
        }
        Ok(trips)
    }
}

fn skills_of(kind: &serde_json::Value) -> Option<Vec<&str>> {
    kind["skills"].as_array()?.iter().map(serde_json::Value::as_str).collect()
}

fn described(site: &Site) -> String {
    format!("Building: {}", site.kind)
}

/// What the lines of the sites take from the city's Treasury, in centimes.
pub fn treasury_spent(lines: &[Request]) -> i64 {
    let works: i64 = lines.iter().filter(|line| line.account_building_id.is_none()).flat_map(|line| line.legs.iter().flatten()).filter(|leg| leg.account == TREASURY).map(|leg| leg.credit - leg.debit).sum();
    // A loan drawn comes out of what was kept aside for it.
    works + lines.iter().filter(|line| line.kind == "construction_subsidy").map(|line| line.amount).sum::<i64>()
}

/// Money the city puts in a site.
fn spent(site: &Site, amount: i64, resource: &str, key: &str) -> Request {
    Request {
        kind: "construction".to_owned(),
        amount,
        description: described(site),
        building_instance_id: Some(site.replaces.as_ref().unwrap_or(&site.id).clone()),
        resource: Some(resource.to_owned()),
        transaction_id: Some(key.to_owned()),
        business_key: Some(key.to_owned()),
        legs: Some(vec![
            Leg { account: WORK_IN_PROGRESS.to_owned(), debit: amount, credit: 0 },
            Leg { account: TREASURY.to_owned(), debit: 0, credit: amount },
        ]),
        ..Request::default()
    }
}

/// The points a site was given: what was brought and what was built.
fn points_done(figures: &Figures, site: &Site) -> i64 {
    site.work_done + site.goods.values().sum::<i64>() * figures.haul
}

/// What the companies have billed the city for a site so far, in centimes.
fn billed(figures: &Figures, needs: &Needs, site: &Site) -> i64 {
    site.quote * site.company_work / (needs.work + needs.goods.values().sum::<i64>() * figures.haul)
}

/// What the city has given so far for the works somebody else pays, in centimes.
fn subsidised(figures: &Figures, needs: &Needs, site: &Site) -> i64 {
    billed(figures, needs, site) * site.subsidy_percent / 100
}

/// The lines of a day of works somebody else than the city pays: what the city lends a household first, then the works, then the city's share.
fn paid_by_other(site: &Site, (building, account): (&str, &str), depot: &str, own: i64, subsidy: i64, key: &str) -> Vec<Request> {
    let line = |kind: &str, amount: i64, of_payer: bool, counterparty: Option<&str>, transaction: String, business: String| Request {
        kind: kind.to_owned(),
        amount,
        description: described(site),
        building_instance_id: site.replaces.clone(),
        account_building_id: of_payer.then(|| building.to_owned()),
        account_kind: of_payer.then(|| account.to_owned()),
        counterparty: counterparty.map(str::to_owned),
        transaction_id: Some(transaction),
        business_key: Some(business),
        ..Request::default()
    };
    let mut lines = Vec::new();
    if own > 0 {
        if account == PERSONAL_ACCOUNT {
            lines.push(line("mortgage_drawn", own, false, Some(building), format!("{key}:loan"), format!("{key}:mortgage_drawn")));
            lines.push(line("mortgage_received", own, true, None, format!("{key}:loan"), format!("{key}:mortgage_received")));
        }
        lines.push(line("house_works", own, true, Some(depot), key.to_owned(), key.to_owned()));
    }
    if subsidy > 0 {
        lines.push(line("construction_subsidy", subsidy, false, Some(depot), key.to_owned(), format!("{key}:subsidy")));
    }
    lines
}

/// A day of work of a crew: it fetches what is missing first, then builds as far as the goods allow. Returns the units to take of each good.
fn work_day<'a>(figures: &Figures, needs: &Needs<'a>, site: &mut Site, power: i64, found: &BTreeMap<&'a str, i64>) -> Vec<(&'a str, i64)> {
    let mut points = site.effort + power;
    let mut fetchable = false;
    let mut fetched = Vec::new();
    for (good, lacking) in missing(needs, site) {
        let most = lacking.min(found[good]);
        let units = most.min(points / figures.haul);
        if units > 0 {
            fetched.push((good, units));
            *site.goods.entry(good.to_owned()).or_default() += units;
            points -= units * figures.haul;
        }
        fetchable |= units < most;
    }
    let built = points.min((work_allowed(needs, &site.goods) - site.work_done).max(0));
    points -= built;
    site.work_done += built;
    site.effort = if fetchable { points.min(figures.haul - 1) } else { 0 };
    fetched
}

/// Whether builders would have something to do on a site.
fn has_work(needs: &Needs, site: &Site, found: &BTreeMap<&str, i64>) -> bool {
    work_allowed(needs, &site.goods) > site.work_done || found.values().any(|units| *units > 0)
}

/// Why a site did not move, the most telling reason first.
const REASONS: [&str; 3] = ["money", "goods", "builders"];

/// Plays a day on every site not finished yet, and in the yards of the companies; returns the lines to write, in order.
pub fn work_sites<M: Market>(catalog: &PriceCatalog, world: &mut World, sites: &mut [Site], day: &SiteDay<M>) -> Result<Vec<Request>, PriceError> {
    let mut lines = Vec::new();
    let mut depots = depots_at_work(catalog, world)?;
    if sites.is_empty() && depots.is_empty() {
        return Ok(lines);
    }
    let figures = Figures::of(catalog)?;
    let first = figures.first_houses_skill()?;
    let (mut amateurs, amateurs_percent) = amateur_builders(catalog, world, day.founder_plan)?;
    let turn = i64::from(day.date.turn);
    let mut open = Vec::new();
    for (at, site) in sites.iter().enumerate() {
        if site.worked_turn < turn && site.work_done < figures.needs(site)?.work {
            open.push(at);
        }
    }
    open.sort_by(|&a, &b| {
        let (a, b) = (&sites[a], &sites[b]);
        a.priority.cmp(&b.priority).then_with(|| a.ordered_turn.cmp(&b.ordered_turn)).then_with(|| a.id.cmp(&b.id))
    });
    let mut cash = day.cash;
    // What each account that has a house built can still pay with: a household its loan, the property company its money.
    let mut payers: BTreeMap<(String, String), i64> = BTreeMap::new();
    let mut purses: BTreeMap<String, i64> = depots.iter().map(|depot| (depot.id.clone(), (day.company_cash)(&depot.id))).collect();
    let mut materials = Materials { figures: &figures, world, day };
    for depot in &depots {
        materials.fill_yard(depot)?;
    }

    for at in open {
        let site = &mut sites[at];
        let needs = figures.needs(site)?;
        (site.worked_turn, site.builders) = (turn, 0);
        site.crews.clear();
        site.trips.clear();
        let mut reasons = vec!["builders"];

        // Those who work for nothing.
        let coming = if needs.skills.contains(&first) { amateurs.min(needs.max_builders) } else { 0 };
        if coming > 0 {
            let found = materials.available(site, &missing(&needs, site), cash)?;
            if has_work(&needs, site, &found) {
                for (good, units) in work_day(&figures, &needs, site, figures.daily_work * coming * amateurs_percent / 100, &found) {
                    let trips = materials.take(site, good, units, None, &mut cash, &mut lines)?;
                    site.trips.extend(trips);
                }
                amateurs -= coming;
                site.builders = coming;
            } else {
                reasons.push("goods");
            }
        }

        for depot in &mut depots {
            if site.work_done >= needs.work {
                break;
            }
            let mut places = needs.max_builders - site.builders;
            let mut sent = Vec::new();
            for skill in &needs.skills {
                let count = depot.builders.get(*skill).copied().unwrap_or(0).min(places);
                if count > 0 {
                    sent.push((*skill, count));
                    places -= count;
                }
            }
            let coming: i64 = sent.iter().map(|(_, count)| count).sum();
            if coming == 0 {
                continue;
            }
            let mut worked = site.clone();
            let yard = &materials.world.buildings[&depot.id].stocks;
            let from_yard: Vec<(&str, i64)> = missing(&needs, site)
                .into_iter()
                .filter(|(good, _)| depot.facts.yard_goods.contains_key(*good))
                .map(|(good, units)| (good, units.min(amount_of(yard, good))))
                .filter(|(_, units)| *units > 0)
                .collect();
            for (good, units) in &from_yard {
                *worked.goods.entry((*good).to_owned()).or_default() += units;
            }
            let purse = purses.get_mut(&depot.id).expect("read with the companies");
            let found = materials.available(&worked, &missing(&needs, &worked), *purse)?;
            if !has_work(&needs, &worked, &found) {
                reasons.push("goods");
                continue;
            }
            let fetched = work_day(&figures, &needs, &mut worked, figures.daily_work * coming, &found);
            worked.company_work += points_done(&figures, &worked) - points_done(&figures, site);
            let bill = billed(&figures, &needs, &worked) - billed(&figures, &needs, site);
            // A household whose loan is closed is gone: the city pays its works.
            let payer = site.payer.clone().filter(|(building, account)| account != PERSONAL_ACCOUNT || day.loans.contains_key(building));
            let subsidy = if payer.is_some() { subsidised(&figures, &needs, &worked) - subsidised(&figures, &needs, site) } else { 0 };
            let own = payer.as_ref().map(|payer| {
                *payers.entry(payer.clone()).or_insert_with(|| if payer.1 == PERSONAL_ACCOUNT { day.loans[&payer.0] } else { (day.payer_cash)(&payer.0, &payer.1) })
            });
            if own.map_or(cash < bill, |own| cash < subsidy || own < bill - subsidy) {
                // The day cannot be paid: the company sends nobody.
                reasons.push("money");
                continue;
            }
            for (good, units) in from_yard {
                let yard = &materials.world.buildings[&depot.id];
                worked.trips.push(Trip { good: good.to_owned(), units, x: yard.x, y: yard.y, by: Some(depot.id.clone()) });
                materials.move_yard(&depot.id, good, -units);
            }
            for (good, units) in fetched {
                let trips = materials.take(&worked, good, units, Some(&depot.id), purse, &mut lines)?;
                worked.trips.extend(trips);
            }
            if bill > 0 {
                *purse += bill;
                let key = format!("site:{turn}:{}:works:{}", worked.id, depot.id);
                if let Some(payer) = &payer {
                    cash -= subsidy;
                    *payers.get_mut(payer).expect("just read") -= bill - subsidy;
                    lines.extend(paid_by_other(&worked, (&payer.0, &payer.1), &depot.id, bill - subsidy, subsidy, &key));
                } else {
                    cash -= bill;
                    lines.push(Request { counterparty: Some(depot.id.clone()), ..spent(&worked, bill, "works", &key) });
                }
                lines.push(Request {
                    kind: "works_revenue".to_owned(),
                    amount: bill,
                    description: described(&worked),
                    building_instance_id: Some(depot.id.clone()),
                    account_building_id: Some(depot.id.clone()),
                    transaction_id: Some(key.clone()),
                    business_key: Some(format!("{key}:works_revenue")),
                    ..Request::default()
                });
            }
            for (skill, count) in sent {
                *depot.builders.get_mut(skill).expect("just sent") -= count;
            }
            worked.builders += coming;
            worked.crews.insert(depot.id.clone(), coming);
            *site = worked;
        }
        // Nobody came: the goods may be missing too.
        if site.builders == 0 && reasons.len() == 1 {
            let found = materials.available(site, &missing(&needs, site), cash)?;
            let mut supplied = has_work(&needs, site, &found);
            for depot in &depots {
                if supplied || !site.with_company {
                    break;
                }
                let mut loaded = site.clone();
                let yard = &materials.world.buildings[&depot.id].stocks;
                for (good, units) in missing(&needs, site) {
                    if depot.facts.yard_goods.contains_key(good) {
                        *loaded.goods.entry(good.to_owned()).or_default() += units.min(amount_of(yard, good));
                    }
                }
                let found = materials.available(&loaded, &missing(&needs, &loaded), purses[&depot.id])?;
                supplied = has_work(&needs, &loaded, &found);
            }
            if !supplied {
                reasons.push("goods");
            }
        }
        site.waiting = if site.builders > 0 { None } else { REASONS.iter().find(|reason| reasons.contains(reason)).map(|reason| (*reason).to_owned()) };
    }
    Ok(lines)
}

/// What the sites not finished ask for: the companies open their posts from it (`depots.rs`).
pub fn site_demands(catalog: &PriceCatalog, sites: &[Site]) -> Result<Vec<SiteDemand>, PriceError> {
    let figures = Figures::of(catalog)?;
    let mut demands = Vec::new();
    for site in sites {
        let needs = figures.needs(site)?;
        // A site kept from the companies, or that waits for goods nobody can bring, opens no post.
        if site.with_company && site.work_done < needs.work && site.waiting.as_deref() != Some("goods") {
            demands.push(SiteDemand { skills: needs.skills.iter().map(|skill| (*skill).to_owned()).collect(), max_builders: needs.max_builders });
        }
    }
    Ok(demands)
}
