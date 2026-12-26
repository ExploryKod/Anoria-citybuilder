import { describe, expect, test } from '@jest/globals';
import { SettleEmigration } from '../../../src/contexts/accounting/application/services/SettleEmigration.js';
import { entryLegsOf } from '../../../src/contexts/accounting/domain/policies/EntryLegsPolicy.js';

const HOUSE = 'house/particulier';

async function settle({ pop, leavers, cash, savings, bank = 'bank' }) {
  const lines = [];
  await new SettleEmigration({
    requireActiveHamletId: () => 'hamlet',
    listHouses: async () => [{ id: 'house', name: 'Artisans', pop }],
    findBankBuildingId: async () => bank,
    leaveHouse: async () => 0,
    getLegsFold: async () => ({ balanceOf: (account, { accountKey }) => (accountKey === HOUSE ? { 512: cash, 275: savings }[account] ?? 0 : 0) }),
    recordLedgerEntry: async (line) => {
      entryLegsOf(line);
      lines.push(line);
      return { recorded: true };
    },
  }).execute({ time: 12, stage: 'day', leavers });
  return Object.fromEntries(lines.map(({ type, amount }) => [type, amount]));
}

// An empty house showed the accounts of the people who had left it.
describe('the money of those who leave the city', () => {
  test('an empty house keeps nothing: its savings are given back and all of it leaves', async () => {
    expect(await settle({ pop: 0, leavers: [], cash: 1234, savings: 5001 })).toEqual({ withdrawal: 50.01, withdrawal_paid: 50.01, emigration_transfer: 62.35 });
    expect(await settle({ pop: 0, leavers: [], cash: 0, savings: 0 })).toEqual({});
  });

  test('a group takes its share, and those who stay keep the rest', async () => {
    const leavers = [{ houseId: 'house', left: 6, before: 18 }];
    expect(await settle({ pop: 12, leavers, cash: 1000, savings: 0, bank: null })).toEqual({ emigration_transfer: 3.33 });
    expect(await settle({ pop: 12, leavers: [], cash: 1000, savings: 500 })).toEqual({});
  });
});
