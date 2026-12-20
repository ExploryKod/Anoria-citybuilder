import { describe, test, expect } from '@jest/globals';
import { readFileSync, writeFileSync } from 'node:fs';
import db from '../../src/core/persistence/dexie/db.js';
import { SessionJournalStore } from '../../src/contexts/accounting/infrastructure/session/SessionJournalStore.js';

/**
 * What the JS purge makes of a reference's lines, for the Rust purge to find again (`anoria-rs/anoria-core/tests/reference.rs`):
 * PURGE_REFERENCE=<reference.json> writes <reference>.purged.json, the closings of every year before the latest one. A few seconds: no day is played.
 */
const file = process.env.PURGE_REFERENCE;

(file ? describe : describe.skip)('the purge of a reference', () => {
  test('writes the closings of its past years', async () => {
    const { lines } = JSON.parse(readFileSync(file, 'utf8'));
    await db.journal.clear();
    await db.journal.bulkAdd(lines.map((line) => ({ ...line })));
    // A closing counts the months of its lines: the reference's own stamps say which month each turn is.
    const months = new Map(lines.map((line) => [line.turn, line.month - 1]));
    const store = new SessionJournalStore({ gameTimePort: { getTimeInfo: (turn) => ({ monthIndex: months.get(turn) }) } });

    const { closed } = await store.cleanupOldJournalYears(0);
    expect(closed).toBeGreaterThan(0);

    const closings = (await db.journal.toArray()).filter((line) => line.type === 'year_closing');
    writeFileSync(file.replace(/\.json$/, '.purged.json'), JSON.stringify({ closings }));
  }, 300000);
});
