import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { RecordLedgerEntry } from '../../src/contexts/accounting/application/commands/journal/RecordLedgerEntry.js';
import { RecordCitizenTaxIncome } from '../../src/contexts/accounting/application/services/RecordCitizenTaxIncome.js';
import { CollectCitizenTaxes } from '../../src/contexts/accounting/application/services/game/CollectCitizenTaxes.js';
import { entryLegsOf } from '../../src/contexts/accounting/domain/policies/EntryLegsPolicy.js';
import { listResidentialTypes } from '../../src/shared/building-identity/index.js';

/**
 * Drawn years of citizen taxes collected by the JS, for the Rust core to collect again (`anoria-rs/anoria-core/tests/citizen_tax.rs`).
 * TAX_OUT=<file> writes them.
 */
const file = process.env.TAX_OUT;

function seeded(seed) {
  let state = seed;
  return (count) => {
    state = (state * 48271) % 2147483647;
    return state % count;
  };
}

(file ? describe : describe.skip)('the citizen tax', () => {
  test('writes what drawn months collect', async () => {
    const below = seeded(13);
    const types = listResidentialTypes();
    const lines = [];
    const keys = new Set();
    const getTimeInfo = (turn) => ({ year: Math.floor(turn / 360), monthIndex: Math.floor(turn / 30) % 12, month: `mois ${Math.floor(turn / 30) % 12}` });
    const port = {
      hasBusinessKey: async (key) => keys.has(key),
      appendEntry: async (row) => {
        if (row.businessKey && keys.has(row.businessKey)) return { skipped: true };
        if (row.businessKey) keys.add(row.businessKey);
        lines.push({ ...row, legs: entryLegsOf(row).legs });
        return { skipped: false };
      },
    };
    const record = new RecordLedgerEntry(port, { getTimeInfo }, async () => 0, () => 'h1');
    const recordLedgerEntry = { execute: (params) => record.execute(params) };

    const steps = [];
    // Twice a month for thirty years: a collector may arrive within November.
    for (let turn = 30; turn < 30 * 360; turn += 15) {
      const houses = Array.from({ length: below(6) }, (_, index) => ({ id: `house-${index}`, type: types[below(types.length)], level: 1 + below(3), pop: below(9) }));
      const perCapita = [0, 0.4, 7, 12.5, 40][below(5)];
      const hasCollector = below(4) !== 0;
      const result = await new CollectCitizenTaxes({
        getTreasurySnapshot: {
          execute: async () => ({ turn, lastTaxYear: lines.findLast((line) => line.type === 'citizen_tax')?.taxYear ?? null }),
        },
        recordCitizenTaxIncome: new RecordCitizenTaxIncome(recordLedgerEntry, () => 'h1'),
        recordLedgerEntry,
        houseReadPort: { listHouses: async () => houses },
        getCitizenTaxPerCapita: () => perCapita,
        getTimeInfo,
        hasTaxCollector: async () => hasCollector,
        requireActiveHamletId: () => 'h1',
      }).execute({ time: turn });
      steps.push({ turn, ...getTimeInfo(turn), perCapita, hasCollector, houses, uncollected: result.citizenTaxUncollectedYear != null, lineCount: lines.length });
    }
    expect(lines.filter((line) => line.type === 'citizen_tax').length).toBeGreaterThan(10);
    expect(steps.some((step) => step.uncollected)).toBe(true);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ steps, lines }));
  });
});
