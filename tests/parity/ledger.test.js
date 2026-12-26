import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MortgageBook } from '../../src/contexts/accounting/application/services/MortgageBook.js';
import { HouseSales } from '../../src/contexts/accounting/application/services/HouseSales.js';
import { houseTitlesOf } from '../../src/contexts/accounting/domain/policies/HouseTitlePolicy.js';
import { newestFirst } from '../helpers/journalOrder.js';
import { RecordLedgerEntry } from '../../src/contexts/accounting/application/commands/journal/RecordLedgerEntry.js';
import { SettleHouseRents } from '../../src/contexts/accounting/application/services/SettleHouseRents.js';
import { SettleEmigration } from '../../src/contexts/accounting/application/services/SettleEmigration.js';
import { PayExplorer } from '../../src/contexts/accounting/application/services/PayExplorer.js';
import { getWorldCityById } from '../../src/contexts/geography/domain/catalogs/WorldCityCatalog.js';
import { EXPLORER_DESTINATIONS } from '../../src/shared/population/ImmigrationCatalog.js';
import { getBuildingDefinition } from '../../src/shared/building-catalog/buildingCatalog.js';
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
    const draw = seeded(14);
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
    // What is kept aside to lend, and what of it is lent or lost.
    let fund = 0;
    const lentOut = () => lines.flatMap((line) => (line.legs && accountKeyOf(line) === null ? line.legs : [])).filter(({ account }) => account === '2748' || account === '6542')
      .reduce((sum, leg) => sum + leg.debit - leg.credit, 0);
    const record = new RecordLedgerEntry(port, { getTimeInfo }, async (hamletId, type) => cashOf(null) - (type === 'mortgage_drawn' ? 0 : fund - lentOut()), () => 'h1');
    const recordLedgerEntry = (params) => record.execute(params);

    const houses = Array.from({ length: 12 }, (_, index) => ({ id: `house-${index}`, type: HOUSE_TYPES[index % HOUSE_TYPES.length], name: `Maison ${index}` }));
    const owner = { ownerId: 'mayor', ownerType: 'House-Mayor', ownerName: 'Mairie' };
    const ownerAccount = `entreprise:${houseEnterpriseOf(owner.ownerType, 'rental').id}`;
    const businessOf = (type) => houseEnterprises(type).enterprises.find((enterprise) => enterprise.activity === 'recipes') ?? null;

    const book = new MortgageBook({
      requireActiveHamletId: () => 'h1', getTimeInfo, getDaysPerMonth: () => 30, nameOf: async (id) => getBuildingDefinition(houses.find((house) => house.id === id).type).displayName,
      fundsOf: async (id) => cashOf(`${id}/particulier`), getJournalEntries: async () => newestFirst(lines), recordLedgerEntry,
    });

    const months = [];
    let refused = 0;
    let unpaidJourneys = 0;
    for (let month = 0; month < 96; month += 1) {
      const time = (month + 1) * 30;
      const events = [];
      fund = lentOut() + Math.min(draw.below(90000), Math.max(0, cashOf(null)));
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
        if (draw.below(5) === 0) await send({ type: 'deposit', amount: (1 + draw.below(3000)) / 100, accountBuildingId: house.id, accountKind: 'particulier' });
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
        recordLedgerEntry, getCompanyAidPolicy: async () => policy, treasuryHeld: async () => cashOf(null) - (fund - lentOut()),
      }).execute({ time });

      const rents = Object.fromEntries(houses.map((house) => [house.id, draw.below(10) === 0 ? 0 : (1 + draw.below(6000)) / 100]));
      const premisesRents = Object.fromEntries(HOUSE_TYPES.map((type) => [type, draw.below(8) === 0 ? 0 : (1 + draw.below(4000)) / 100]));
      // Some moved in during the month: they owe nothing yet.
      const tenants = houses.filter(() => draw.below(8) !== 0).map((house) => ({ ...house, livedInSince: draw.below(6) === 0 ? time - 30 + draw.below(30) : 0 }));
      const housingAidRate = [0, 0.35, 0.5, 1][draw.below(4)];
      await new SettleHouseRents({
        getTimeInfo,
        getDaysPerMonth: () => 30,
        getRentalHouses: async () => ({ ...owner, tenants }),
        getRentQuote: async () => ({ rents }),
        getHousingAidRate: async () => housingAidRate,
        getPremisesRent: async (rentals, type) => premisesRents[type],
        businessFundsOf: async (houseId, account) => cashOf(`${houseId}/${account}`) / 100,
        getJournalEntries: async () => newestFirst(lines),
        fundsOf: async (houseId) => cashOf(`${houseId}/particulier`) / 100,
        recordLedgerEntry,
      }).execute({ time, deliveredTime: time - 1 });

      // The loans the player signs for some houses, those that begin to be repaid and those put off; then the month's instalments.
      const ordersFrom = lines.length;
      for (const house of houses) {
        const loan = (await book.open()).get(house.id);
        const principal = 1000 + draw.below(60000);
        if (!loan && principal <= fund - lentOut() && draw.below(8) === 0) {
          await book.sign({ turn: time, houseId: house.id, principal, rate: [0, 0.06, 0.075][draw.below(3)], months: [3, 60][draw.below(2)] });
          const amount = Math.max(1, principal - draw.below(500)) / 100;
          const common = { turn: time, amount, description: 'Prêt versé', buildingInstanceId: house.id, transactionId: `drawn:${house.id}:${time}` };
          const drawn = await recordLedgerEntry({ ...common, type: 'mortgage_drawn', counterpartyBuildingId: house.id });
          if (drawn.recorded) {
            await recordLedgerEntry({ ...common, type: 'mortgage_received', accountBuildingId: house.id, accountKind: 'particulier' });
            await recordLedgerEntry({ ...common, type: 'house_works', transactionId: `works:${house.id}:${time}`, counterpartyBuildingId: 'yard', accountBuildingId: house.id, accountKind: 'particulier' });
            if (draw.below(4) !== 0) {
              await book.giveTitle({ turn: time, houseId: house.id, owner: { buildingId: house.id, accountKind: 'particulier' } });
              await book.start({ turn: time, houseId: house.id });
            }
          }
        } else if (loan && loan.instalment !== null && draw.below(20) === 0) await book.defer({ turn: time - 1, houseId: house.id });
      }
      const orders = [ordersFrom, lines.length];
      await book.settleMonth({ time, deliveredTime: time - 1 });

      // Now and then a household comes rich to a house of the city or of the property company.
      const bought = [];
      const titles = houseTitlesOf(newestFirst(lines));
      for (const house of houses) {
        if (titles.get(house.id) === `${house.id}/particulier` || (await book.open()).has(house.id) || draw.below(25) !== 0) continue;
        if (!titles.has(house.id) && draw.below(2) === 0) {
          // The company had paid for its ground.
          await recordLedgerEntry({ turn: time, type: 'land_purchase', amount: 40, description: 'Terrain', buildingInstanceId: house.id, accountBuildingId: owner.ownerId, accountKind: ownerAccount, transactionId: `ground:${house.id}:${time}` });
        }
        bought.push({ houseId: house.id, fortune: 100000 + draw.below(50000), price: 20000 + draw.below(9000) });
      }
      const grounds = lines.slice(ordersFrom).filter(({ type, turn }) => type === 'land_purchase' && turn === time);
      const sales = new HouseSales({
        ownerOf: async (id) => (houseTitlesOf(newestFirst(lines)).get(id) === null ? null : { buildingId: owner.ownerId, accountKind: ownerAccount }),
        nameOf: async (id) => getBuildingDefinition(houses.find((house) => house.id === id).type).displayName,
        getJournalEntries: async () => newestFirst(lines), giveTitle: (params) => book.giveTitle(params), recordLedgerEntry,
      });
      for (const { houseId, fortune, price } of bought) await sales.welcome({ turn: time, houseId, fortune, centimes: price });

      // The journeys the city could pay, then those who leave with their share of the money of their house.
      const journeys = [];
      for (const house of houses.filter(() => draw.below(8) === 0)) {
        const cityId = EXPLORER_DESTINATIONS[draw.below(EXPLORER_DESTINATIONS.length)];
        const paid = await new PayExplorer(recordLedgerEntry).execute({ turn: time, houseId: house.id, cityName: getWorldCityById(cityId).name });
        if (paid) journeys.push({ houseId: house.id, cityId });
        else unpaidJourneys += 1;
      }
      const lived = houses.map((house) => {
        const [before, left] = draw.below(10) === 0 ? [1 + draw.below(24), 6] : [12, 0];
        return { id: house.id, name: getBuildingDefinition(house.type).displayName, pop: Math.max(0, before - left), left: Math.min(left, before), before };
      });
      const bankId = draw.below(6) === 0 ? null : 'the-bank';
      await new SettleEmigration({
        requireActiveHamletId: () => 'h1',
        listHouses: async () => lived.map(({ id, name, pop }) => ({ id, name, pop })),
        findBankBuildingId: async () => bankId,
        leaveHouse: async ({ turn, houseId, funds }) => {
          const paid = await book.foreclose({ turn, houseId, funds });
          if (houseTitlesOf(newestFirst(lines)).get(houseId) === `${houseId}/particulier`) await book.giveTitle({ turn, houseId, owner: null });
          return paid;
        },
        getLegsFold: async () => ({
          balanceOf: (account, { accountKey }) => lines.filter((line) => line.legs && accountKeyOf(line) === accountKey)
            .flatMap((line) => line.legs).filter((leg) => leg.account === account).reduce((sum, leg) => sum + leg.debit - leg.credit, 0),
        }),
        recordLedgerEntry,
      }).execute({ time, stage: 'month', leavers: lived.filter(({ left }) => left > 0).map(({ id, left, before }) => ({ houseId: id, left, before })) });

      months.push({
        fund, orders, grounds, bought, journeys, lived: lived.map((house) => ({ ...house, type: houses.find(({ id }) => id === house.id).type })), bankId,
        time, firstDay: time - 30, written: getTimeInfo(time), settled: getTimeInfo(time - 1), events, needs, policy, housingAidRate, waiting: founding.waiting,
        tenants: tenants.map((tenant) => {
          const business = businessOf(tenant.type);
          return { id: tenant.id, name: tenant.name, livedInSince: tenant.livedInSince, rent: rents[tenant.id], premises: business ? { accountKind: `entreprise:${business.id}`, label: business.label, rent: premisesRents[tenant.type] } : null };
        }),
        lineCount: lines.length,
      });
    }
    // The drawn months must reach every branch they are meant to compare.
    for (const type of ['housing_aid_received', 'od_state_arrears_housing_aid', 'aid_loan_received', 'shareholder_capital_received', 'rent_paid', 'premises_rent_debt_paid', 'od_receivable_premises_rent',
      'household_exploration_pay', 'withdrawal_paid', 'emigration_transfer', 'mortgage_interest_paid', 'mortgage_repaid', 'info_mortgage_missed', 'info_mortgage_deferred',
      'info_mortgage_closed', 'od_mortgage_lost', 'info_house_title', 'immigration_fortune', 'house_sale', 'od_ground_sold']) {
      expect([type, lines.some((line) => line.type === type)]).toEqual([type, true]);
    }
    expect(refused).toBeGreaterThan(0);
    expect(unpaidJourneys).toBeGreaterThan(0);
    expect(months.some((month) => month.waiting > 0)).toBe(true);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ owner: { ...owner, ownerAccount }, months, lines }));
  });
});
