//! What the accounting's pure computing costs in Rust, to compare with `scripts/perf/measureAccounting.mjs` on the same reference
//! (docs/perf.language.plan.md §9): `cargo run --release --example measure` (from `anoria-rs/`).

#[path = "../tests/common/mod.rs"]
mod common;

use std::hint::black_box;
use std::time::Instant;

use anoria_core::fold::LegsFold;
use common::*;

const RUNS: u32 = 200;

fn time(mut run: impl FnMut()) -> f64 {
    run(); // warm up
    let started = Instant::now();
    for _ in 0..RUNS {
        run();
    }
    started.elapsed().as_secs_f64() * 1000.0 / f64::from(RUNS)
}

fn main() {
    let reference = read(&format!("{ROOT}/tests/parity/reference/anoria-tour-107-30d.json"));
    let lines: Vec<_> = list(&reference["lines"]).iter().map(line_of).collect();
    let scopes = list(&reference["balances"]);

    let mut fold = LegsFold::default();
    let folding = time(|| {
        fold = LegsFold::default();
        for entry in lines.iter().filter_map(|line| line.entry()) {
            fold.add(black_box(entry));
        }
    });
    let reading = time(|| {
        for scope in scopes {
            black_box(fold.totals_of(optional_text(scope, "accountKey"), Some(text(scope, "hamletId")), None));
        }
    });

    println!("Rust: {} lines folded in {folding:.3} ms, {} accounts read in {reading:.3} ms", lines.len(), scopes.len());
}
