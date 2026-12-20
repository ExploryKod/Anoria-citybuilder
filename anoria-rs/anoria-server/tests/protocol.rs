//! The protocol on the starter city. On demand, like the core's parity tests: `pnpm catalog:export` and the recorded month first, then
//! `cargo test -- --ignored`.

use anoria_core::chance::Seeded;
use anoria_core::game::{Game, Month};
use anoria_core::journal::Journal;
use anoria_server::files::{load, read};
use anoria_server::protocol::{answer, snapshot};

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");
const PREFAB: &str = "src/shared/prefabs/anoria-tour-107";
const ADVANCE: &str = r#"{"version":1,"type":"advance"}"#;

fn game() -> Game {
    let file = |path: String| read(&format!("{ROOT}/{path}")).expect("a file of the game");
    let prefab = |name: &str| format!("{PREFAB}/{name}-2026-10-25-132501.json");
    let mut journal = Journal::default();
    for name in ["journal", "flux-prives"] {
        load(&mut journal, &format!("{ROOT}/{}", prefab(name))).expect("the journal");
    }
    let month = Month::from_json(&file("tests/parity/reference/prefab-day.json".to_owned())).expect("the month");
    let catalogs = file("catalogs/anoria-catalogs.json".to_owned())["catalogs"].take();
    Game::new(catalogs, file(prefab("city")), file(prefab("transactions")), journal, month, Box::new(Seeded::new(1))).expect("a game")
}

#[test]
#[ignore = "needs the generated month and the catalogs"]
fn a_command_is_answered_by_a_diff_or_a_refusal() {
    let mut game = game();
    let start = game.turn;
    let opening = snapshot(&game);
    assert_eq!(opening["buildings"].as_object().expect("every building").len(), game.world.buildings.len());
    for (message, reason) in [
        ("advance", "malformed"),
        (r#"{"version":2,"type":"advance"}"#, "unknown_version"),
        (r#"{"version":1,"type":"demolish"}"#, "unknown_command"),
    ] {
        assert_eq!(answer(&mut game, message)["reason"], reason, "{message}");
    }
    assert_eq!(game.turn, start);

    let day = answer(&mut game, ADVANCE);
    assert_eq!(day["type"], "day", "{day}");
    assert_eq!(day["turn"], start + 1);
    let changed = day["buildings"].as_object().expect("the changed buildings").len();
    assert!(changed > 0 && changed < game.world.buildings.len(), "only what changed, not {changed} buildings");

    // The next month is not played yet: refused, and the game stays where it was.
    let mut last = day;
    while last["type"] == "day" {
        last = answer(&mut game, ADVANCE);
    }
    assert_eq!(last["reason"], "day_refused");
    assert_eq!(last["version"], 1);
}

/// With the hamlet's choices recorded, the server settles the starting month on the next one's first day, then opens the following
/// month by itself, across the year's end.
#[test]
#[ignore = "needs the generated months and the catalogs"]
fn the_server_opens_its_months_past_the_years_end() {
    let recorded = read(&format!("{ROOT}/tests/parity/reference/prefab-month.json")).expect("the month's opening");
    let mut game = game().with_choices(&recorded).expect("the choices").with_trade(&recorded["trade"]).expect("the trade");
    let opening_turn = recorded["turn"].as_i64().expect("a turn");
    while game.turn + 1 < opening_turn {
        game.play_day().expect("a day of the starting month");
    }
    let before = game.journal.lines().len();
    game.play_day().expect("the month is settled");
    let written = &game.journal.lines()[before..];
    for kind in ["citizen_tax_paid", "household_wage", "deposit", "od_stock", "od_depreciation"] {
        assert!(written.iter().any(|line| line.kind.starts_with(kind)), "no {kind} line among {}", written.len());
    }
    println!("{} lines written by turn {opening_turn}", written.len());
    let days = recorded["daysPerMonth"].as_i64().expect("days");
    while game.turn + 1 < opening_turn + days {
        game.play_day().expect("a day of the recorded month");
    }
    // December opens without any recording: November is settled.
    let before = game.journal.lines().len();
    game.play_day().expect("a month the server opens by itself");
    let written = &game.journal.lines()[before..];
    println!("{} lines written by turn {}", written.len(), game.turn);
    for kind in ["household_wage", "producer_wage", "od_depreciation"] {
        assert!(written.iter().any(|line| line.kind.starts_with(kind)), "no {kind} line among {}", written.len());
    }
    // The citizen tax is once a year: November already charged it.
    assert!(!written.iter().any(|line| line.kind.starts_with("citizen_tax")));
    while game.turn + 1 < opening_turn + 2 * days {
        game.play_day().expect("a day of December");
    }
    // January opens: December is settled across the year's end.
    game.play_day().expect("the year's end");
}
