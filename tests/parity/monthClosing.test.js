import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { newestFirst } from '../helpers/journalOrder.js';
import { CloseMonthAccounts } from '../../src/contexts/accounting/application/services/CloseMonthAccounts.js';
import { accountKeyOf } from '../../src/contexts/accounting/domain/policies/AccountKeyPolicy.js';
import { entryLegsOf } from '../../src/contexts/accounting/domain/policies/EntryLegsPolicy.js';
import { buildYearClosingLine, isFoldedIntoClosing } from '../../src/contexts/accounting/domain/policies/YearClosingPolicy.js';

/**
 * The closings of a few months, played by the JS service, for the Rust one to play again (`anoria-rs/anoria-core/tests/month_closing.rs`):
 * stocks that grow and shrink, buildings that come and go, their depreciation, and a purge in the middle.
 * MONTH_CLOSING_OUT=<file> writes it.
 */
const file = process.env.MONTH_CLOSING_OUT;

const HAMLET = 'hamlet';
const timeOf = (turn) => ({ year: Math.floor(turn / 12) + 1, monthIndex: turn % 12, month: `m${turn % 12}` });
const stampOf = (turn) => ({ year: timeOf(turn).year, month: timeOf(turn).monthIndex + 1 });

function lineOf({ type, amount, turn, ...rest }) {
  const booked = entryLegsOf({ type, amount, accountBuildingId: rest.accountBuildingId ?? null });
  return { type, amount, turn, ...stampOf(turn), hamletId: HAMLET, accountKind: null, ...rest, ...booked };
}

/** Each step closes the month before its turn. `purge`: the years before the current one are closed first. */
function steps() {
  const stock = (merchant, maker) => [
    { buildingId: 'market', accountKind: null, nature: 'merchandise', live: merchant },
    { buildingId: 'house', accountKind: 'entreprise:shop', nature: 'production', live: maker },
  ];
  const built = (buildingId, category, cost, turn, held = true) => ({ buildingId, category, cost, builtKey: timeOf(turn).year * 12 + timeOf(turn).monthIndex, held });
  const farm = built('farm', 'farms', 1000.01, 9);
  const home = built('home', 'houses', 333.33, 9);
  const mill = built('mill', 'industry', 2500, 10);
  return [
    { turn: 10, stocks: stock(120.5, 40), constructions: [farm, home] },
    { turn: 11, stocks: stock(80.25, 55.55), constructions: [farm, home, mill] },
    { turn: 12, stocks: stock(80.25, 0), constructions: [farm, { ...home, held: false }, mill] },
    { turn: 13, purge: true, stocks: stock(95, 12.34), constructions: [farm, mill] },
    { turn: 14, stocks: stock(0, 12.34), constructions: [{ ...farm, held: false }, mill] },
  ];
}

(file ? describe : describe.skip)('the month closings of a scenario', () => {
  test('writes what each step records', async () => {
    let journal = [];
    const played = [];
    for (const step of steps()) {
      if (step.purge) {
        const folded = journal.filter((line) => line.year < timeOf(step.turn).year && isFoldedIntoClosing(line));
        const groups = new Map();
        for (const line of folded) {
          const key = `${line.year}:${accountKeyOf(line)}`;
          groups.set(key, [...(groups.get(key) ?? []), line]);
        }
        const closings = [...groups.values()].map((lines) => buildYearClosingLine({
          year: lines[0].year, hamletId: HAMLET, accountBuildingId: lines[0].accountBuildingId, accountKind: lines[0].accountKind, lines,
          getTimeInfo: timeOf,
        }));
        journal = [...journal.filter((line) => !folded.includes(line)), ...closings];
      }
      // What the month's settlement leaves for the closing to read: contributions received by the city.
      const received = lineOf({ type: 'social_contribution', amount: 100.01, turn: step.turn, accountBuildingId: null, businessKey: `received:${step.turn}` });
      journal.push(received);
      const written = [];
      const service = new CloseMonthAccounts({
        getTimeInfo: timeOf,
        listStockAccounts: async () => step.stocks,
        valueStock: async (buildingId) => step.stocks.filter((stock) => stock.buildingId === buildingId).map((stock) => ({ value: stock.live })),
        getOwnerHoldings: async () => ({ ownerId: 'sci', businessAccount: 'entreprise:rent', constructions: step.constructions }),
        getJournalEntries: async () => newestFirst(journal),
        recordLedgerEntry: async (line) => {
          if (journal.some((kept) => kept.businessKey === line.businessKey)) return { recorded: false, reason: 'duplicate_business_key' };
          const booked = lineOf(line);
          journal.push(booked);
          written.push(booked);
          return { recorded: true };
        },
      });
      await service.execute({ time: step.turn, deliveredTime: step.turn - 1 });
      // A second run of the same month writes nothing.
      const count = journal.length;
      await service.execute({ time: step.turn, deliveredTime: step.turn - 1 });
      expect(journal.length).toBe(count);
      played.push({ ...step, stamp: stampOf(step.turn), delivered: timeOf(step.turn - 1), received, written });
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ hamletId: HAMLET, steps: played }));
  });
});
