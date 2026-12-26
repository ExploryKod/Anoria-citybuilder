//! Parity with the JS months of a town (docs/perf.language.plan.md, P3): growth, tiers, health, workers and departures give the same
//! houses, citizens and labour market. On demand: `TOWN_OUT=$PWD/tests/parity/reference/town.json pnpm test tests/parity/town`,
//! `pnpm catalog:export`, then `cargo test -- --ignored`.

mod common;

use std::collections::{BTreeMap, VecDeque};

use anoria_core::chance::{Chance, Seeded};
use anoria_core::depots::SiteDemand;
use anoria_core::employment::{SkillMarket, distribute_workers, free_time_plan, staffing_plan};
use anoria_core::health::{Month, evolve_health};
use anoria_core::housing::{Evolution, Leaver, LevelChange, Unmet, evolve_houses, run_daily_departures, run_monthly_departures, watch_wealthy};
use anoria_core::immigration::{ExplorersDay, Journey, send_explorers, welcome_groups};
use anoria_core::people::{Citizen, Citizens};
use anoria_core::price::{PriceCatalog, PriceError};
use anoria_core::world::{Building, World};
use common::world::{building_of, map_of};
use common::*;
use serde_json::Value;

/// Regression: a game opened again (each month, each change of the player's) gave its arrivals the identity of the previous ones, which emptied their houses.
#[test]
#[ignore = "needs the catalogs"]
fn a_game_opened_again_never_draws_the_same_people() {
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");
    let mut chance = Seeded::new(1);
    let mut arrival = || chance.branch().newcomer(&catalog, "house", 1).expect("somebody").id;
    assert_ne!(arrival(), arrival());
}

fn exact(value: &Value) -> f64 {
    value.as_str().expect("a figure as text").parse().expect("a figure")
}

fn citizen_of(value: &Value) -> Citizen {
    Citizen {
        id: text(value, "id").to_owned(),
        arrival_turn: whole(&value["arrivalTurn"]),
        convergence: exact(&value["convergence"]),
        sensitivity: exact(&value["sensitivity"]),
        workplace_id: optional_text(value, "workplaceId").map(str::to_owned),
        health: exact(&value["health"]),
        mental_health: exact(&value["mentalHealth"]),
        severe_months: whole(&value["severeMonths"]),
        invalid: value["invalid"].as_bool().expect("invalid or not"),
    }
}

fn residents_of(value: &Value) -> Citizens {
    object(value).iter().map(|(house, people)| (house.clone(), list(people).iter().map(citizen_of).collect())).collect()
}

fn buildings_of(rows: &Value) -> BTreeMap<String, Building> {
    list(rows).iter().map(building_of).collect()
}

/// By the ids of their houses, the order the core judges them in.
fn leavers_of(value: &Value) -> Vec<Leaver> {
    let mut leavers: Vec<Leaver> =
        list(value).iter().map(|one| Leaver { house_id: text(one, "houseId").to_owned(), left: whole(&one["left"]), before: whole(&one["before"]) }).collect();
    leavers.sort_by(|a, b| a.house_id.cmp(&b.house_id));
    leavers
}

fn change_of(value: &Value) -> LevelChange {
    LevelChange {
        house_id: text(value, "houseId").to_owned(),
        previous_level: whole(&value["previousLevel"]),
        target_level: whole(&value["targetLevel"]),
        previous_pop: whole(&value["previousPop"]),
        target_pop: whole(&value["targetPop"]),
        unmet: list(&value["unmet"])
            .iter()
            .map(|unmet| Unmet {
                kind: text(unmet, "kind").to_owned(),
                category: optional_text(unmet, "category").map(str::to_owned),
                current: whole(&unmet["current"]),
                target: whole(&unmet["target"]),
            })
            .collect(),
    }
}

/// The residents the JS drew this month, given to each house in the order it drew them.
struct Arrivals(BTreeMap<String, VecDeque<Citizen>>);

impl Arrivals {
    fn of(step: &Value) -> Self {
        let mut queues: BTreeMap<String, VecDeque<Citizen>> = BTreeMap::new();
        for value in list(&step["arrivals"]) {
            queues.entry(text(value, "house").to_owned()).or_default().push_back(citizen_of(value));
        }
        Self(queues)
    }

    fn give(&mut self, house: &str) -> Result<Citizen, PriceError> {
        Ok(self.0.get_mut(house).and_then(VecDeque::pop_front).expect("drawn by the JS too"))
    }
}

/// Cities at every level of prestige: the same groups come, wait and fill the houses.
#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn every_level_of_prestige_brings_the_same_groups() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/town.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");
    for (index, city) in list(&scenario["cities"]).iter().enumerate() {
        let mut world = World { buildings: buildings_of(&city["rows"]) };
        let mut citizens = residents_of(&city["citizens"]);
        let somebody = citizens.values().flatten().next().expect("an inhabitant").clone();
        let mut arrive = |_: &str| Ok(somebody.clone());
        welcome_groups(&catalog, &mut world, &mut citizens, whole(&city["turn"]), 1, whole(&city["partners"]), None, &mut arrive).unwrap_or_else(|error| panic!("city {index}: {error}"));
        for (id, theirs) in &buildings_of(&city["expected"]) {
            let mine = &world.buildings[id];
            assert_eq!(
                (mine.inhabitants, &mine.booking, &mine.applicants, &mine.moved_in, mine.lived_in_since, mine.wealthy),
                (theirs.inhabitants, &theirs.booking, &theirs.applicants, &theirs.moved_in, theirs.lived_in_since, theirs.wealthy),
                "city {index}: {id}"
            );
        }
    }
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn the_town_does_what_the_js_does() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/town.json"));
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a complete catalog");
    let mut world = World { buildings: buildings_of(&scenario["start"]) };
    let mut citizens = residents_of(&scenario["citizens"]);
    let founder_plan = staffing_plan(&scenario["founderPlan"]).expect("the founders' plan");

    for step in list(&scenario["steps"]) {
        let month_key = whole(&step["monthKey"]);
        let month_number = whole(&step["monthNumber"]);
        let at = format!("month {month_key}");
        for patch in list(&step["patches"]) {
            let building = world.buildings.get_mut(text(patch, "id")).expect("a building");
            if let Some(roads) = patch["roadCount"].as_i64() {
                building.road_count = roads;
            }
            building.wealthy |= patch["wealthy"] == true;
            building.level = patch["level"].as_i64().unwrap_or(building.level);
            if patch["servedFlags"].is_object() {
                // The records of its needs, read as any row's.
                let mut row = patch.clone();
                for (field, value) in [("type", Value::from("patch")), ("x", 0.into()), ("y", 0.into()), ("roadCount", 0.into())] {
                    row[field] = value;
                }
                row["stocks"] = Value::Object(Default::default());
                let (_, read) = building_of(&row);
                building.meal_table = read.meal_table;
                if patch["repopulationBans"].is_object() {
                    building.repopulation_bans = read.repopulation_bans;
                }
                building.served_flags = read.served_flags;
                building.outcomes = read.outcomes;
            }
        }
        let expected = &step["expected"];
        let mut arrivals = Arrivals::of(step);
        let mut arrive = |house: &str| arrivals.give(house);
        let run = |result: Result<(), PriceError>| result.unwrap_or_else(|error| panic!("{at}: {error}"));

        let impatient = run_daily_departures(&catalog, &mut world, &mut citizens, month_key, &mut arrive);
        assert_eq!(impatient, Ok(leavers_of(&expected["impatient"])), "{at}: those who lost patience");
        run(welcome_groups(&catalog, &mut world, &mut citizens, month_key, month_number, whole(&step["partners"]), None, &mut arrive).map(|_| ()));
        let explorers = ExplorersDay { plan: &founder_plan, turn: month_key, days_per_month: 5, cash: whole(&step["treasury"]) };
        let journeys = send_explorers(&catalog, &mut world, &citizens, &explorers).unwrap_or_else(|error| panic!("{at}: {error}"));
        let by_js: Vec<Journey> =
            list(&expected["journeys"]).iter().map(|one| Journey { house_id: text(one, "houseId").to_owned(), city_id: text(one, "cityId").to_owned() }).collect();
        assert_eq!(journeys, by_js, "{at}: the explorers who leave");

        let evolution = Evolution { month_number, levels_unlocked: false, held_at: None };
        let changes = evolve_houses(&catalog, &mut world, &mut citizens, &evolution, &mut arrive);
        assert_eq!(changes, Ok(list(&expected["changes"]).iter().map(change_of).collect()), "{at}: tiers");

        let mut draws: VecDeque<f64> = list(&step["draws"]).iter().map(exact).collect();
        let month = Month { turn: month_key, month_key, period: month_number, deaths_enabled: true };
        let judged = evolve_health(&catalog, &mut world, &mut citizens, &month, &mut || Ok(draws.pop_front().expect("drawn too")))
            .unwrap_or_else(|error| panic!("{at}: {error}"));
        let by_js = &expected["judged"];
        assert_eq!(
            (judged.judged, judged.deaths, judged.suicides),
            (whole(&by_js["judged"]), whole(&by_js["deaths"]), whole(&by_js["suicides"])),
            "{at}: health"
        );
        run(if draws.is_empty() { Ok(()) } else { panic!("{at}: draws left") });

        let plan = staffing_plan(&step["staffing"]).expect("a staffing plan");
        let free = free_time_plan(&step["freeTime"]).expect("the free activities");
        let demands: Vec<SiteDemand> = list(&step["sites"])
            .iter()
            .map(|site| SiteDemand {
                skills: list(&site["skills"]).iter().map(|skill| skill.as_str().expect("a skill").to_owned()).collect(),
                max_builders: whole(&site["maxBuilders"]),
            })
            .collect();
        let distribution =
            distribute_workers(&catalog, &mut world, &mut citizens, &plan, &free, &demands, text(step, "month"), step["monthOpens"] == true).unwrap_or_else(|error| panic!("{at}: {error}"));
        assert_eq!(distribution.available_workers, whole(&expected["available"]), "{at}: available");
        let market: Vec<SkillMarket> = list(&expected["labourMarket"])
            .iter()
            .map(|row| SkillMarket {
                skill: text(row, "skill").to_owned(),
                level: whole(&row["level"]),
                jobs: whole(&row["jobs"]),
                filled: whole(&row["filled"]),
                vacancies: whole(&row["vacancies"]),
                idle: whole(&row["idle"]),
            })
            .collect();
        assert_eq!(distribution.labour_market, market, "{at}: labour market");

        let fortunes = map_of(&step["fortunes"], whole);
        let disappointed = watch_wealthy(&catalog, &mut world, &citizens, month_key, |id| fortunes[id]).unwrap_or_else(|error| panic!("{at}: {error}"));
        let signals = BTreeMap::from([("disappointed".to_owned(), disappointed), ("rentUnpaid".to_owned(), map_of(&step["signals"], whole)), ("mortgageUnpaid".to_owned(), map_of(&step["mortgages"], whole))]);
        let departed = run_monthly_departures(&catalog, &mut world, &mut citizens, month_key, month_key, &signals, &mut arrive);
        assert_eq!(departed, Ok(leavers_of(&expected["departed"])), "{at}: departures");
        if !list(&expected["departed"]).is_empty() {
            distribute_workers(&catalog, &mut world, &mut citizens, &plan, &free, &demands, text(step, "month"), step["monthOpens"] == true).unwrap_or_else(|error| panic!("{at}: {error}"));
        }

        let rows = buildings_of(&expected["rows"]);
        for (id, building) in &rows {
            assert_eq!(&world.buildings[id], building, "{at}: {id}");
        }
        let residents = residents_of(&expected["citizens"]);
        let mine: Citizens = citizens.iter().filter(|(_, people)| !people.is_empty()).map(|(k, v)| (k.clone(), v.clone())).collect();
        assert_eq!(mine, residents, "{at}: citizens");
    }
}
