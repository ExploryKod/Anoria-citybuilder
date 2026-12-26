import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { newestFirst } from '../helpers/journalOrder.js';
import { RecordLedgerEntry } from '../../src/contexts/accounting/application/commands/journal/RecordLedgerEntry.js';
import { SettleProducerCharges } from '../../src/contexts/accounting/application/services/SettleProducerCharges.js';
import { entryLegsOf, isEcriture, cashChangeOfLegs } from '../../src/contexts/accounting/domain/policies/EntryLegsPolicy.js';
import { accountKeyOf } from '../../src/contexts/accounting/domain/policies/AccountKeyPolicy.js';
import { isLucrativeBuilding } from '../../src/contexts/accounting/domain/policies/ProducerChargePolicy.js';
import { houseEnterpriseOf, houseEnterprises } from '../../src/shared/population/workforceQueries.js';
import { legalFormOf } from '../../src/shared/accounting-catalog/LegalFormCatalog.js';
import { getBuildingDefinition } from '../../src/shared/building-catalog/buildingCatalog.js';
import { buildingNameOf, companiesOf } from '../../src/shared/building-catalog/buildingCompanies.js';
import { isRoadType } from '../../src/shared/building-catalog/roadQueries.js';
import { resolveBuildingKind, BUILDING_KIND_HOUSE } from '../../src/shared/building-identity/index.js';
import { getGoodCategories, getResourceCategoryPresentation, getServiceCategories } from '../../src/shared/resource-catalog/ResourceCategoryCatalog.js';

/**
 * Drawn months of a small town settled by the JS service (wages, trades, bills, debts, taxes, sharing, insurance), for the Rust core to settle again
 * (`anoria-rs/anoria-core/tests/producer.rs`). PRODUCER_OUT=<file> writes them.
 */
const file = process.env.PRODUCER_OUT;

function seeded(seed) {
  let state = seed;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return (state - 1) / 2147483646;
  };
  return { next, below: (count) => Math.floor(next() * count) };
}

const HOUSES = ['House-Mayor', 'House-Blue', 'House-Red', 'House-Purple', 'House-Blue', 'House-Red', 'House-Purple', 'House-Blue'];
const OTHERS = ['Farm-Wheat', 'Mine', 'Factory-Pot', 'Warehouse', 'Bank', 'Insurance', 'Insurance', 'WaterTank', 'Doctor', 'FireStation', 'PrimarySchool', 'BuildersYard'];
const BUSINESS = (type) => houseEnterprises(type).enterprises.find((enterprise) => enterprise.activity === 'recipes') ?? null;

(file ? describe : describe.skip)('the month of the producers', () => {
  test('writes what drawn months settle', async () => {
    const draw = seeded(23);
    const cents = (most) => draw.below(most * 100) / 100;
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

    const roads = ['Road'].filter((type) => getBuildingDefinition(type) && isRoadType(type));
    const types = [...HOUSES, ...OTHERS, ...roads];
    const companyIds = ['ano', 'aby'];
    const town = types.map((type, index) => ({ id: `b${String(index).padStart(2, '0')}`, type, companyId: type === 'Insurance' ? companyIds.shift() : null }));
    const natureOf = (type) => {
      if (resolveBuildingKind(type) === BUILDING_KIND_HOUSE) return 'house';
      if (isLucrativeBuilding(type)) return 'company';
      return isRoadType(type) ? 'road' : 'other';
    };
    const maintenance = new Map(types.map((type) => [type, 1 + draw.below(20)]));
    const goods = getGoodCategories().slice(0, 6);
    const services = getServiceCategories().filter((service) => service !== 'insurance').slice(0, 5);

    const months = [];
    for (let index = 0; index < 60; index += 1) {
      const time = (index + 1) * 30;
      // Money that comes in between two settlements: the State's, the companies'.
      const events = [];
      const send = async (params) => {
        await recordLedgerEntry({ turn: time, description: `${params.type} ${index}`, ...params });
        events.push({ type: params.type, amount: params.amount, accountBuildingId: params.accountBuildingId ?? null, accountKind: params.accountKind ?? null, description: `${params.type} ${index}` });
      };
      if (draw.below(3) !== 0) await send({ type: 'capital_funds', amount: draw.below(5) === 0 ? cents(2000) + 1 : cents(30) + 1 });
      for (const row of town) {
        const insurer = row.type === 'Insurance';
        if (natureOf(row.type) === 'company' && (insurer || draw.below(4) === 0)) await send({ type: 'producer_revenue', amount: cents(150) + 0.01, accountBuildingId: row.id });
        if (natureOf(row.type) === 'house' && draw.below(2) === 0) await send({ type: 'household_wage', amount: cents(120) + 0.01, accountBuildingId: row.id, accountKind: 'particulier' });
      }

      // The town of the month: a building may be gone, the workers move, some are away.
      // Houses stay: in the game a demolished house's claims are abandoned before the month is settled.
      const gone = new Set(town.filter((row) => resolveBuildingKind(row.type) !== BUILDING_KIND_HOUSE && draw.below(20) === 0).map((row) => row.id));
      const standing = town.filter((row) => !gone.has(row.id));
      const households = town.filter((row) => resolveBuildingKind(row.type) === BUILDING_KIND_HOUSE && !gone.has(row.id)).map((row) => {
        const mayor = row.type === 'House-Mayor';
        const pop = mayor ? draw.below(4) : draw.below(17);
        return { id: row.id, pop, invalid: !mayor && pop > 0 && draw.below(5) === 0 ? 1 + draw.below(Math.min(2, pop)) : 0, salaried: mayor ? pop : 0 };
      });
      const sourceHouses = town.filter((row) => resolveBuildingKind(row.type) === BUILDING_KIND_HOUSE && row.type !== 'House-Mayor');
      const buildings = standing.map((row) => {
        const workerSources = {};
        const absentSources = {};
        const sickAbsentSources = {};
        if (natureOf(row.type) === 'company') {
          for (const house of sourceHouses) {
            if (draw.below(3) !== 0) continue;
            const workers = 1 + draw.below(3);
            workerSources[house.id] = workers;
            if (draw.below(3) === 0) {
              const away = 1 + draw.below(workers);
              absentSources[house.id] = away;
              if (draw.below(3) !== 0) sickAbsentSources[house.id] = away;
            }
          }
        }
        if (row.type !== 'BuildersYard') return { id: row.id, type: row.type, companyId: row.companyId, workerSources, absentSources, sickAbsentSources };
        // The construction company's workers are told trade by trade: some drawn above are of the one, the others of the other.
        const crews = ['construction-simple', 'btp'].map((skill) => ({ role: 'builder', skill, posts: 9, sources: {}, absent: {} }));
        for (const [house, workers] of Object.entries(workerSources)) {
          const first = draw.below(workers + 1);
          const away = Math.min(first, absentSources[house] ?? 0);
          for (const [crew, count, absent] of [[crews[0], first, away], [crews[1], workers - first, (absentSources[house] ?? 0) - away]]) {
            if (count > 0) crew.sources[house] = count;
            if (absent > 0) crew.absent[house] = absent;
          }
        }
        return { id: row.id, type: row.type, companyId: row.companyId, workerSources, absentSources, sickAbsentSources: absentSources, crews };
      });
      const ids = buildings.map((building) => building.id);
      const homes = households.map((household) => household.id);
      const pick = (list) => list[draw.below(list.length)];
      const pairs = Array.from({ length: draw.below(8) }, () => ({ sellerId: pick(ids), buyerId: draw.below(3) === 0 ? null : pick(ids), good: pick(goods), amountHT: cents(60) + 0.01 }))
        .filter((pair) => pair.sellerId !== pair.buyerId && (resolveBuildingKind(town.find((row) => row.id === pair.sellerId).type) !== BUILDING_KIND_HOUSE || BUSINESS(town.find((row) => row.id === pair.sellerId).type))
          && (pair.buyerId === null || resolveBuildingKind(town.find((row) => row.id === pair.buyerId).type) !== BUILDING_KIND_HOUSE || BUSINESS(town.find((row) => row.id === pair.buyerId).type)))
        .filter((pair, at, all) => all.findIndex((other) => other.sellerId === pair.sellerId && other.buyerId === pair.buyerId && other.good === pair.good) === at);
      const serviceFlows = Array.from({ length: draw.below(12) }, () => ({ buildingId: pick(ids), houseId: pick(homes), service: pick(services), units: draw.below(40) }))
        .filter((flow, at, all) => all.findIndex((other) => other.buildingId === flow.buildingId && other.houseId === flow.houseId && other.service === flow.service) === at);
      const unitPrices = Object.fromEntries(serviceFlows.map((flow) => [`${flow.buildingId}|${flow.service}`, draw.below(4000) / 1000]));
      const subsidies = Object.fromEntries(services.map((service) => [service, draw.below(4) === 0 ? 100 : draw.below(90)]));
      const vatRates = Object.fromEntries(services.map((service) => [service, pick([0, 5.5, 10, 20])]));
      const houseSales = Array.from({ length: draw.below(4) }, () => ({ sellerId: pick(ids), amountHT: cents(80) }));
      const bankInterest = buildings.filter((building) => building.type === 'Bank' && draw.below(2) === 0).map((building) => ({ buildingId: building.id, amountHT: cents(100) }));
      const sellers = buildings.filter((building) => natureOf(building.type) !== 'house' || BUSINESS(building.type)).map((building) => building.id);
      const spoilage = Array.from({ length: draw.below(3) }, () => ({ buildingId: pick(sellers), units: 1 + draw.below(5), lostRevenue: draw.below(3) * cents(20) }))
        .filter((loss, at, all) => all.findIndex((other) => other.buildingId === loss.buildingId) === at);
      const threshold1 = draw.below(40);
      const bands = { threshold1, rate1: draw.below(30) / 100, threshold2: threshold1 + draw.below(60), rate2: draw.below(50) / 100 };
      const corporateTaxRate = draw.below(40) / 100;
      const houseSubsidyRate = draw.below(10) / 10;
      const publicPay = {
        benefitBase: 1 + cents(20), unemploymentBenefitRate: draw.below(8) / 10, employerContributionRate: draw.below(40) / 100, employeeContributionRate: draw.below(25) / 100,
        administratorStipend: cents(40), sicknessCover: draw.below(2) === 0 ? 'secu' : 'none', insuranceMandatory: draw.below(3) === 0,
      };
      const wages = new Map();
      for (const row of town) {
        if (natureOf(row.type) === 'company') wages.set(row.id, 3 + cents(15));
      }
      const wageBySkill = new Map([...wages].map(([id, wage]) => [getBuildingDefinition(town.find((row) => row.id === id).type).employment.requiredSkill, wage]));
      wageBySkill.set('btp', 3 + cents(15));

      const houseOwners = Object.fromEntries(homes.filter((id) => town.find((row) => row.id === id).type !== 'House-Mayor' && draw.below(3) === 0).map((id) => [id, pick(['household', 'city'])]));
      const ownerRetentionRate = [0, 0.35, 1][draw.below(3)];
      const borrowed = [];
      const householdYears = [];
      const companyYears = [];
      const cutOffs = [];
      const settlement = await new SettleProducerCharges({
        getTimeInfo, requireActiveHamletId: () => 'h1', listBuildings: async () => buildings,
        sumGoodsFlowsByPair: async () => pairs, sumServiceFlows: async () => serviceFlows,
        getHouseOwners: async () => (id) => houseOwners[id] ?? 'company',
        getOwnerRetentionRate: async () => ownerRetentionRate,
        getServiceSubsidies: async () => subsidies, getServicePrice: ({ service, building }) => unitPrices[`${building.id}|${service}`],
        getVatRates: async () => vatRates, sumHouseSales: async () => houseSales, sumBankInterestByBuilding: async () => bankInterest,
        getSalaryTax: async () => bands, listSpoilage: async () => spoilage, getHouseMaintenanceSubsidyRate: async () => houseSubsidyRate,
        getCorporateTaxRate: async () => corporateTaxRate, listHouses: async () => households, getPublicPay: async () => publicPay,
        getWageRateOf: async () => (skill) => wageBySkill.get(skill),
        fundsOf: async (houseId) => cashOf(`${houseId}/particulier`) / 100,
        businessFundsOf: async (houseId, account) => cashOf(`${houseId}/${account}`) / 100,
        companyFundsOf: async (id) => cashOf(id) / 100,
        getJournalEntries: async () => newestFirst(lines),
        recordServiceCutOff: async (cutOff) => cutOffs.push({ house: cutOff.houseId, service: cutOff.service }),
        readHouseholdYear: async () => {
          const year = { incomeYearToDate: cents(2000), taxWithheldYearToDate: cents(200) };
          householdYears.push(year);
          return year;
        },
        readCompanyYear: async () => {
          const year = { rcaiYearToDate: cents(400) - cents(100), taxPaidYearToDate: cents(30) };
          companyYears.push(year);
          return year;
        },
        buildingMaintenanceCost: (type) => maintenance.get(type),
        borrowFromBank: async ({ shortfall }) => {
          const lent = draw.below(2) === 0 ? 0 : draw.below(shortfall + 1);
          borrowed.push(lent);
          return lent;
        },
        recordLedgerEntry,
      }).execute({ time, deliveredTime: time - 1 });

      const nameOf = (row) => buildingNameOf(row.type, row);
      const owner = buildings.find((building) => building.type === 'House-Mayor');
      const rental = owner ? houseEnterpriseOf('House-Mayor', 'rental') : null;
      months.push({
        written: { turn: time, ...getTimeInfo(time) }, delivered: { turn: time - 1, ...getTimeInfo(time - 1) }, events,
        buildings: buildings.map((building) => {
          const definition = getBuildingDefinition(building.type);
          const skill = definition.employment?.requiredSkill;
          return {
            id: building.id, name: nameOf(building), nature: natureOf(building.type), maintenance: maintenance.get(building.type),
            wage: natureOf(building.type) === 'company' ? wageBySkill.get(skill) : null,
            assigned: Object.entries(building.workerSources), absent: Object.entries(building.absentSources), sickAbsent: Object.entries(building.sickAbsentSources),
            crews: (building.crews ?? []).map((crew) => ({ wage: wageBySkill.get(crew.skill), assigned: Object.entries(crew.sources), absent: Object.entries(crew.absent) })),
            premiumRate: companiesOf(building.type)?.find((company) => company.id === building.companyId)?.premiumRate ?? null,
            enterprises: natureOf(building.type) !== 'house' ? [] : houseEnterprises(building.type).enterprises.map((enterprise) => {
              const form = legalFormOf(enterprise.id);
              return {
                id: enterprise.id, label: enterprise.label, sells: enterprise.activity === 'recipes', workersShare: form.regime.shares.workers,
                associatesShare: enterprise.id === 'rental' ? form.regime.shares.associates * (1 - ownerRetentionRate) : form.regime.shares.associates, taxed: form.regime.taxed, participation: form.terms.participation, dividend: form.terms.dividend,
              };
            }),
          };
        }),
        households, houseOwners, owner: owner ? { id: owner.id, businessAccount: `entreprise:${rental.id}`, rentMargin: legalFormOf(rental.id).regime.rentMargin } : null,
        pairs: pairs.map((pair) => ({ ...pair, label: getResourceCategoryPresentation(pair.good).label })),
        services: serviceFlows.map((flow) => ({ ...flow, label: getResourceCategoryPresentation(flow.service).label, unitPrice: unitPrices[`${flow.buildingId}|${flow.service}`] })),
        subsidies, vatRates, houseSales, bankInterest, spoilage, bands, corporateTaxRate, houseSubsidyRate, publicPay,
        borrowed, householdYears, companyYears, cutOffs, stateUnpaid: settlement.stateUnpaid, neglected: settlement.neglected,
        lineCount: lines.length,
      });
    }
    // The drawn months must reach every branch they are meant to compare.
    const reached = new Set(lines.map((line) => line.type));
    for (const type of [
      'producer_wage', 'household_wage', 'producer_purchase', 'service_purchase', 'vat', 'unemployment_benefit', 'sickness_benefit', 'salary', 'social_contribution', 'payroll_tax',
      'od_payable_wage', 'wage_debt_paid', 'od_payable_contribution', 'od_payable_premises_rent', 'premises_rent_debt_paid', 'corporate_tax', 'enterprise_participation',
      'household_dividend', 'income_tax', 'payroll_tax_refund', 'insurance_benefit', 'info_goods_spoiled', 'od_state_arrears_unemployment_benefit', 'maintenance',
    ]) {
      expect([type, reached.has(type)]).toEqual([type, true]);
    }
    expect(months.some((month) => month.cutOffs.length > 0)).toBe(true);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ months, lines }));
  });
});
