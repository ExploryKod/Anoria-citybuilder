import { describe, test, expect } from '@jest/globals';
import { MortgageBook } from '../../../src/contexts/accounting/application/services/MortgageBook.js';
import { instalmentOf, mortgageMissedMonths, mortgagesOf } from '../../../src/contexts/accounting/domain/policies/MortgagePolicy.js';
import { entryLegsOf } from '../../../src/contexts/accounting/domain/policies/EntryLegsPolicy.js';
import { isOperationDiverse } from '../../../src/shared/accounting-catalog/PcgJournalCatalog.js';
import { houseOwnerKind, houseTitlesOf } from '../../../src/contexts/accounting/domain/policies/HouseTitlePolicy.js';

const DAYS = 5;
/** A household that borrowed 100 € in a year at 6 %, whose house stands since turn 5, on a journal that refuses a key already written. */
async function lent({ months = 12 } = {}) {
  const lines = [];
  const purse = { cents: 10_000 };
  const recordLedgerEntry = async (line) => {
    if (lines.some(({ businessKey }) => businessKey === line.businessKey)) return { recorded: false, reason: 'duplicate_business_key' };
    if (!line.type.startsWith('info_')) entryLegsOf(line);
    lines.unshift(line);
    if (line.accountBuildingId === 'house' && !isOperationDiverse(line.type) && !line.type.startsWith('info_')) purse.cents -= Math.round(line.amount * 100);
    return { recorded: true };
  };
  const book = new MortgageBook({
    requireActiveHamletId: () => 'h', getDaysPerMonth: () => DAYS, nameOf: async () => 'Artisans', fundsOf: async () => purse.cents, getJournalEntries: async () => lines, recordLedgerEntry,
    getTimeInfo: (turn) => ({ year: Math.floor(turn / (12 * DAYS)), monthIndex: Math.floor(turn / DAYS) % 12 }),
  });
  await book.sign({ turn: 1, houseId: 'house', principal: 10_000, rate: 0.06, months });
  await recordLedgerEntry({ turn: 2, type: 'mortgage_received', amount: 100, accountBuildingId: 'house', accountKind: 'particulier', description: 'x', businessKey: 'draw' });
  await book.start({ turn: 5, houseId: 'house' });
  const settle = (month) => book.settleMonth({ time: (month + 1) * DAYS, deliveredTime: (month + 1) * DAYS - 1 });
  return { book, lines, purse, settle, loan: () => mortgagesOf(lines).get('house') };
}

describe('the loans of the city for a house', () => {
  test('the instalments repay the whole loan in the months agreed, and the last one closes it', async () => {
    const { purse, settle, loan } = await lent();
    expect(loan().instalment).toBe(instalmentOf({ principal: 10_000, rate: 0.06, months: 12 }));
    purse.cents = 1_000_000;
    for (let month = 1; month <= 11; month += 1) await settle(month);
    expect(loan().owed).toBeGreaterThan(0);
    await settle(12);
    expect(loan()).toBeUndefined();
  });

  test('an instalment that cannot be paid whole is missed and nothing is paid; the ones put off are not missed', async () => {
    const { book, lines, purse, settle, loan } = await lent();
    purse.cents = loan().instalment - 1;
    await settle(1);
    await settle(2);
    expect([loan().owed, mortgageMissedMonths(lines).get('house')]).toEqual([10_000, 2]);
    await book.defer({ turn: 3 * DAYS, houseId: 'house' });
    for (const month of [3, 4, 5]) await settle(month);
    expect(mortgageMissedMonths(lines).size).toBe(0);
    await settle(6);
    expect(mortgageMissedMonths(lines).get('house')).toBe(1);
  });

  test('a household that leaves pays what it can: the city loses the rest, the loan is closed and the house is its own', async () => {
    const { book, lines } = await lent();
    await book.giveTitle({ turn: 5, houseId: 'house', owner: { buildingId: 'house', accountKind: 'particulier' } });
    const owner = () => houseOwnerKind({ titles: houseTitlesOf(lines), houseId: 'house', companyKey: null });
    expect(owner()).toBe('household');
    expect(await book.foreclose({ turn: 30, houseId: 'house', funds: 4_000 })).toBe(4_000);
    await book.giveTitle({ turn: 30, houseId: 'house', owner: null });
    expect(lines.filter(({ type }) => type.startsWith('od_mortgage')).map(({ amount }) => amount)).toEqual([60, 60]);
    expect([owner(), mortgagesOf(lines).size]).toEqual(['city', 0]);
  });
});
