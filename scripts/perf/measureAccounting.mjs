/**
 * What the accounting's pure computing costs in JavaScript, to compare with `anoria-rs/anoria-core/examples/measure.rs` on the same reference
 * (docs/perf.language.plan.md §9): the journal folded into its totals, then the balances of every account read back. A few seconds, no day is played.
 * `node scripts/perf/measureAccounting.mjs tests/parity/reference/anoria-tour-107-30d.json`
 */
import { readFileSync } from 'node:fs';
import { LegsFold } from '../../src/contexts/accounting/domain/policies/LegsFold.js';

const RUNS = 200;

const file = process.argv[2];
if (!file) throw new Error('[measure] name the reference to measure');
const { lines, balances } = JSON.parse(readFileSync(file, 'utf8'));

function time(run) {
  run(); // warm up
  const started = performance.now();
  for (let index = 0; index < RUNS; index += 1) run();
  return (performance.now() - started) / RUNS;
}

let fold;
const folding = time(() => {
  fold = new LegsFold();
  for (const line of lines) fold.add(line);
});
const reading = time(() => {
  for (const { hamletId, accountKey } of balances) fold.totalsOf({ hamletId, accountKey });
});

console.log(`JS: ${lines.length} lines folded in ${folding.toFixed(3)} ms, ${balances.length} accounts read in ${reading.toFixed(3)} ms`);
