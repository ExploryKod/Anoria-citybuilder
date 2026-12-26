import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { newestFirst } from '../helpers/journalOrder.js';
import { RecordLedgerEntry } from '../../src/contexts/accounting/application/commands/journal/RecordLedgerEntry.js';
import { SettleHouseRents } from '../../src/contexts/accounting/application/services/SettleHouseRents.js';
import { FundNewCompanies } from '../../src/contexts/accounting/application/services/FundNewCompanies.js';
import { entryLegsOf, isEcriture, cashChangeOfLegs } from '../../src/contexts/accounting/domain/policies/EntryLegsPolicy.js';
import { accountKeyOf } from '../../src/contexts/accounting/domain/policies/AccountKeyPolicy.js';
import { houseEnterpriseOf, houseEnterprises } from '../../src/shared/population/workforceQueries.js';

/**
 * Drawn months of lines, rents and new companies, written by the JS services, for the Rust core to write again (`anoria-rs/anoria-core/tests/ledger.rs`).
 * LEDGER_OUT=<file> writes them.
 */
const file = process.env.LEDGER_OUT;

function seeded(seed) {
  let state = seed;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return (state - 1) / 2147483646;
  };
  return { next, below: (count) => Math.floor(next() * count) };
}

const HOUSE_TYPES = ['House-Blue', 'House-Red', 'House-Purple'];

(file ? describe : describe.skip)('the lines of a month', () => {
  test('writes what drawn months book', async () => {
    const draw = seeded(11);
    const lines = [];
    const keys = new Set();
    const getTimeInfo = (turn) => ({ year: Math.floor(turn / 360), monthIndex: Math.floor(turn / 30) % 12, month: `mois ${Math.floor(turn / 30) % 12}` });
    const port = {
      hasBusinessKey: async (key) => keys.has(key),
      appendEntry: async (row) => {
        if (row.businessKey && keys.has(row.businessKey)) return { skipped: true };
        const legs = isEcriture(row.type) ? entryLegsOf(row).legs : null;
        if (row.businessKey) keys.add(row.businessKey);
        lines.push({ ...row, legs });
        return { skipped: false };
      },
    };
    const cashOf = (accountKey) => lines.filter((line) => line.legs && accountKeyOf(line) === accountKey).reduce((sum, line) => sum + cashChangeOfLegs(line.legs), 0);
    const record = new RecordLedgerEntry(port, { getTimeInfo }, async () => cashOf(null), () => 'h1');
    const recordLedgerEntry = (params) => record.execute(params);

    const houses = Array.from({ length: 12 }, (_, index) => ({ id: `house-${index}`, type: HOUSE_TYPES[index % HOUSE_TYPES.length], name: `Maison ${index}` }));
    const owner = { ownerId: 'mayor', ownerType: 'House-Mayor', ownerName: 'Mairie' };
    const ownerAccount = `entreprise:${houseEnterpriseOf(owner.ownerType, 'rental').id}`;
    const businessOf = (type) => houseEnterprises(type).enterprises.find((enterprise) => enterprise.activity === 'recipes') ?? null;

    const months = [];
    let refused = 0;
    for (let month = 0; month < 96; month += 1) {
      const time = (month + 1) * 30;
      const events = [];
      const send = async (params) => {
        const result = await recordLedgerEntry({ turn: time, description: `${params.type} ${month}`, ...params });
        const outcome = result.recorded ? 'written' : result.reason;
        if (outcome === 'treasury_insufficient') refused += 1;
        events.push({ type: params.type, amount: params.amount, accountBuildingId: params.accountBuildingId ?? null, accountKind: params.accountKind ?? null, businessKey: params.businessKey ?? null, description: `${params.type} ${month}`, outcome });
      };
      if (draw.below(3) === 0) await send({ type: 'capital_funds', amount: (1 + draw.below(400000)) / 100 });
      // The State's payments, some beyond its Treasury; the same month's maintenance twice.
      await send({ type: 'maintenance', amount: (1 + draw.below(200000)) / 100 });
      if (draw.below(4) === 0) await send({ type: 'maintenance', amount: 1 });
      for (const house of houses) {
        if (draw.below(3) !== 0) await send({ type: 'household_wage', amount: (1 + draw.below(9000)) / 100, accountBuildingId: house.id, accountKind: 'particulier' });
        const business = businessOf(house.type);
        if (business && draw.below(3) === 0) await send({ type: 'producer_revenue', amount: (1 + draw.below(5000)) / 100, accountBuildingId: house.id, accountKind: `entreprise:${business.id}` });
      }

      const needs = Array.from({ length: draw.below(3) }, () => {
        const index = draw.below(40);
        return { buildingId: `firm-${index}`, accountKind: null, monthlyNeed: draw.below(300000) / 100, months: 1 + draw.below(15), stockValue: draw.below(2) * draw.below(500000) / 100, name: `Atelier ${index}` };
      });
      const loanShare = draw.below(6) / 10;
      const policy = {
        workingCapitalShare: draw.below(11) / 10, loanShare, shareholderShare: draw.below(5) / 10,
        loanInterestRate: draw.below(10) / 100, interestStartsAfterMonths: draw.below(13),
      };
      const founding = await new FundNewCompanies({
        getTimeInfo, requireActiveHamletId: () => 'h1', listFoundingNeeds: async () => needs, getJournalEntries: async () => newestFirst(lines),
        recordLedgerEntry, getCompanyAidPolicy: async () => policy, treasuryHeld: async () => cashOf(null),
      }).execute({ time });

      const rents = Object.fromEntries(houses.map((house) => [house.id, draw.below(10) === 0 ? 0 : (1 + draw.below(6000)) / 100]));
      const premisesRents = Object.fromEntries(HOUSE_TYPES.map((type) => [type, draw.below(8) === 0 ? 0 : (1 + draw.below(4000)) / 100]));
      const tenants = houses.filter(() => draw.below(8) !== 0);
      const housingAidRate = [0, 0.35, 0.5, 1][draw.below(4)];
      await new SettleHouseRents({
        getTimeInfo,
        getRentalHouses: async () => ({ ...owner, tenants }),
        getRentQuote: async () => ({ rents }),
        getHousingAidRate: async () => housingAidRate,
        getPremisesRent: async (rentals, type) => premisesRents[type],
        businessFundsOf: async (houseId, account) => cashOf(`${houseId}/${account}`) / 100,
        getJournalEntries: async () => newestFirst(lines),
        fundsOf: async (houseId) => cashOf(`${houseId}/particulier`) / 100,
        recordLedgerEntry,
      }).execute({ time, deliveredTime: time - 1 });

      months.push({
        time, written: getTimeInfo(time), settled: getTimeInfo(time - 1), events, needs, policy, housingAidRate, waiting: founding.waiting,
        tenants: tenants.map((tenant) => {
          const business = businessOf(tenant.type);
          return { id: tenant.id, name: tenant.name, rent: rents[tenant.id], premises: business ? { accountKind: `entreprise:${business.id}`, label: business.label, rent: premisesRents[tenant.type] } : null };
        }),
        lineCount: lines.length,
      });
    }
    // The drawn months must reach every branch they are meant to compare.
    for (const type of ['housing_aid_received', 'od_state_arrears_housing_aid', 'aid_loan_received', 'shareholder_capital_received', 'rent_paid', 'premises_rent_debt_paid', 'od_receivable_premises_rent']) {
      expect(lines.some((line) => line.type === type)).toBe(true);
    }
    expect(refused).toBeGreaterThan(0);
    expect(months.some((month) => month.waiting > 0)).toBe(true);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ owner: { ...owner, ownerAccount }, months, lines }));
  });
});
