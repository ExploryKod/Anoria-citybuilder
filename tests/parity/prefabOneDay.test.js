import { describe, test, expect } from '@jest/globals';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import db from '../../src/core/persistence/dexie/db.js';
import { accountKeyOf } from '../../src/contexts/accounting/domain/policies/AccountKeyPolicy.js';
import { isEcriture } from '../../src/contexts/accounting/domain/policies/EntryLegsPolicy.js';
import { LegsFold } from '../../src/contexts/accounting/domain/policies/LegsFold.js';
import { startPrefabBench } from '../helpers/prefabBench.js';

/**
 * The reference bench (docs/perf.language.plan.md, P1): the starter prefab is played by the REAL simulation, headless, over BENCH_DAYS days. It is slow (about 25 s a day), so it
 * runs only when asked: with BENCH_DAYS or BENCH_REPLAY set. Without either, the suite skips it.
 *
 *   - BENCH_OUT=<file>: writes the reference the Rust core has to reproduce: the journal lines the days wrote and the tape of the randomness.
 *   - BENCH_REPLAY=<file>: plays the same days again from the tape of a reference and checks the journal is the same. It runs in its own process (the contexts are singletons
 *     of a process, a game starts once in it). Without this agreement the tape could not stand for the game's randomness.
 */
/** What the JS fold reads from the reference's lines, account by account: the figures the Rust fold must find too (`anoria-rs/anoria-core/tests/reference.rs`). */
function balancesOf(lines) {
  const fold = new LegsFold();
  const scopes = new Map();
  for (const line of lines) {
    fold.add(line);
    if (!isEcriture(line.type)) continue;
    const scope = { hamletId: line.hamletId, accountKey: accountKeyOf(line) };
    scopes.set(JSON.stringify(scope), scope);
  }
  return [...scopes.values()].map((scope) => ({
    ...scope,
    totals: Object.fromEntries([...fold.totalsOf(scope)].map(([account, { debit, credit }]) => [account, [debit, credit]])),
    flows: Object.fromEntries(fold.yearsOf(scope).map((year) => [
      year,
      Object.fromEntries([...fold.cashFlowsOf({ ...scope, year })].map(([account, flow]) => [account, [flow.in, flow.out]])),
    ])),
  }));
}

const replayFile = process.env.BENCH_REPLAY;
const asked = Boolean(process.env.BENCH_DAYS || replayFile);

(asked ? describe : describe.skip)('the reference bench: the prefab runs headless', () => {
  (replayFile ? test.skip : test)('the prefab plays days and the journal grows', async () => {
    const bench = await startPrefabBench('anoria-tour-107');
    try {
      const before = await db.journal.count();
      const days = Number(process.env.BENCH_DAYS);
      const started = Date.now();
      for (let day = 1; day <= days; day += 1) {
        try {
          await bench.playDay(bench.prefab.turn + day);
        } catch (error) {
          const left = bench.gone().map((g) => `${g.what} ${g.instanceId} after turn ${g.afterTurn} [announced: ${g.announced.join(', ') || 'nothing'}]`).join('; ');
          throw new Error(`[bench] day ${day} (turn ${bench.prefab.turn + day}) stopped: ${error instanceof Error ? error.message : error}. Buildings gone: ${left || 'none'}`, { cause: error });
        }
        // A day the game logged an error on is no reference: stop there, with the day and the error, not forty minutes later.
        if (bench.errors().length > 0) throw new Error(`[bench] day ${day} (turn ${bench.prefab.turn + day}) logged an error: ${bench.errors()[0]}`);
      }
      const after = await db.journal.count();
      const lines = await bench.journalWritten();
      const tape = bench.tape();
      console.info(`[bench] ${days} days from turn ${bench.prefab.turn}: journal ${before} → ${after} lines, ${tape.length} draws, ${Date.now() - started} ms`);
      expect(lines.length).toBe(after - before);
      if (process.env.BENCH_OUT) {
        mkdirSync(dirname(process.env.BENCH_OUT), { recursive: true });
        writeFileSync(process.env.BENCH_OUT, JSON.stringify({ prefab: bench.prefab.id, fromTurn: bench.prefab.turn, days, lines, tape, balances: balancesOf(lines) }));
      }
    } finally {
      bench.stop();
    }
  }, 14400000);

  (replayFile ? test : test.skip)('a reference replays, from its tape, to the same journal', async () => {
    const reference = JSON.parse(readFileSync(replayFile, 'utf8'));
    const bench = await startPrefabBench(reference.prefab, { replay: reference.tape });
    try {
      expect(bench.prefab.turn).toBe(reference.fromTurn);
      for (let day = 1; day <= reference.days; day += 1) {
        await bench.playDay(reference.fromTurn + day);
        if (bench.errors().length > 0) throw new Error(`[bench] day ${day} logged an error: ${bench.errors()[0]}`);
      }
      // Through JSON as the reference was written (a key with no value is not written).
      expect(JSON.parse(JSON.stringify(await bench.journalWritten()))).toEqual(reference.lines);
      expect(bench.tape().length).toBe(reference.tape.length);
    } finally {
      bench.stop();
    }
  }, 14400000);
});
