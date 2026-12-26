import { buildProducerLineBusinessKey, buildServiceLineBusinessKey, buildTradeLineBusinessKey } from '../../domain/policies/LedgerBusinessKeys.js';
import {
  buildingChargeLines,
  corporateTaxDueOf,
  corporateTaxLines,
  isLucrativeBuilding,
  wagePerWorkerOf,
  employerContributionLines,
  serviceSaleLines,
  serviceSubsidyLines,
  tradeLines,
  wageSplitLines,
  payrollCrewsOf,
  withholdIncomeTax,
} from '../../domain/policies/ProducerChargePolicy.js';
import { PERSONAL_ACCOUNT, businessAccountOf } from '../../domain/policies/AccountKeyPolicy.js';
import { difficultyMonthsOf, payablesOf, planCompanyPayments } from '../../domain/policies/DebtPolicy.js';
import { PAYABLE_KINDS } from '../../domain/catalogs/PayableCatalog.js';
import { houseEnterpriseOf, houseEnterprises, houseHoldsSkill } from '../../../../shared/population/workforceQueries.js';
import { OWNER_SKILL } from '../../../../shared/population/socialCategoryCatalog.js';
import { allocateEnterpriseResult, enterpriseLines, retainedSharesOf } from '../../domain/policies/EnterpriseAllocationPolicy.js';
import { legalFormOf } from '../../../../shared/accounting-catalog/LegalFormCatalog.js';
import { LINE_LABELS, recordDebtPayment, recordLine } from './DebtLines.js';
import { serviceSubsidyShare } from '../../domain/policies/ServiceSubsidyPolicy.js';
import { addVatTo } from '../../domain/policies/VatIncludedPolicy.js';
import { payableServiceBills } from '../../domain/policies/ServiceSolvencyPolicy.js';
import { householdPublicPayOf } from '../../domain/policies/HouseholdPublicPayPolicy.js';
import { INVALIDITY_PENSION_RATE, SICKNESS_INDEMNITY_RATE, SICKNESS_WAITING_SHARE, assertSicknessCover } from '../../../../shared/accounting-catalog/SicknessCoverCatalog.js';
import { MONTHS_PER_YEAR } from '../../../../shared/time/TimeCalendar.js';
import { payslipLegs, planWithholding } from '../../domain/policies/WithholdingPolicy.js';
import { getBuildingDefinition } from '../../../../shared/building-catalog/buildingCatalog.js';
import { buildingNameOf, companiesOf } from '../../../../shared/building-catalog/buildingCompanies.js';
import { INSURANCE_INDEMNITY_RATE, INSURANCE_SERVICE, INSURANCE_VOLUNTARY_BUFFER_MONTHS, INSURANCE_WAITING_MONTHS } from '../../../../shared/accounting-catalog/InsuranceCatalog.js';
import { insuranceLawStatusOf, isStaffed } from '../../domain/policies/InsuranceLawPolicy.js';
import { STATE_ARREARS_KINDS, stateArrearsTypesOf } from '../../../../shared/accounting-catalog/StateArrearsCatalog.js';
import { INSOLVENCY_GRACE_MONTHS } from '../../domain/catalogs/PayableCatalog.js';
import { claimsPaidOf, companyToJoin, membershipOf, premiumsPaidOf } from '../../domain/policies/InsurancePolicy.js';
import { getResourceCategoryPresentation } from '../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { roundToCentime as centimes } from '../../../../shared/money/roundToCentime.js';
import { rateOfCentimes, scaleEuros, sumScaledEuros } from '../../../../shared/money/fixedPoint.js';

/** What a company owes the city when it cannot pay: the receivable the city books on its own account (an opération diverse), by kind of debt. */
const CITY_RECEIVABLES = Object.freeze({ corporate_tax: 'od_receivable_corporate_tax', contribution: 'od_receivable_contribution' });

/** @param {number} euros @returns {number} whole centimes */
const toCentimes = (euros) => Math.round(euros * 100);

/**
 * Application service — settles one delivered month of the active hamlet's chain, on the first day of the month after it.
 *
 * Goods between two companies are written on both accounts with their counterparty. A good sold to a house is paid when it
 * is delivered (RecordConsumerPurchases), not here. A service is a bill for the month's use, paid from the house's money on
 * this same day: its money is what the house had, plus the salary of that month, less the bills already paid. The first
 * bill a house cannot pay cuts off its other services for the month, and the unpaid bill is written as a cut-off (no sale,
 * no subsidy). Then each company's own lines (wages, upkeep, corporate tax) are written. Every line is written once per
 * month: the business key refuses a second charge. The city's lines hold no account.
 */
export class SettleProducerCharges {
  /**
   * @param {object} deps
   * @param {(turn: number) => { year: number, monthIndex: number, month?: string }} deps.getTimeInfo
   * @param {() => Promise<Array<{ id: string, type: string, workerSources: Record<string, number>, crews?: ReadonlyArray<import('../../../../shared/building-catalog/siteCrewQueries.js').Crew> }>>} deps.listBuildings the hamlet's buildings, with the houses their workers come from (crew by crew for a construction company)
   * @param {(year: number, monthIndex: number) => Promise<Array<{ sellerId: string, buyerId: string | null, amountHT: number }>>} deps.sumGoodsFlowsByPair
   * @param {(year: number, monthIndex: number) => Promise<Array<{ buildingId: string, houseId: string, service: string, units: number }>>} deps.sumServiceFlows the services each company sold to each house in the month
   * @param {() => Promise<(houseId: string) => 'company' | 'city' | 'household'>} deps.getHouseOwners who each house belongs to (HouseTitlePolicy.js)
   * @param {() => Promise<number>} deps.getOwnerRetentionRate the share of its profit the property company keeps to build, a fraction
   * @param {() => Promise<Record<string, number>>} deps.getServiceSubsidies percent per service, of the active hamlet
   * @param {(sale: { service: string, building: { id: string, type: string }, period: { year: number, monthIndex: number } }) => Promise<number> | number} deps.getServicePrice
   *   the price (HT) of one unit the building sold in the month, before the subsidy and the VAT
   * @param {() => Promise<Record<string, number>>} deps.getVatRates the hamlet's VAT rate per service, in percent
   * @param {(year: number, monthIndex: number) => Promise<Array<{ sellerId: string, amountHT: number }>>} deps.sumHouseSales the goods a company sold to the houses in the month, from the journal (HT)
   * @param {(year: number, monthIndex: number) => Promise<Array<{ buildingId: string, amountHT: number }>>} deps.sumBankInterestByBuilding the interest a bank earned on its loans in the month, read straight from the
   *   journal's `loan_interest_received` lines (no supply-chain trace exists for a loan) — this is what lets a
   *   bank fund its own wages/upkeep/corporate tax from what it actually earns, the same way goods and service
   *   sales do for every other lucrative building
   * @param {() => Promise<{ threshold1: number, rate1: number, threshold2: number, rate2: number }>} deps.getSalaryTax the progressive income tax bands: see withholdIncomeTax
   *   (all nil when nobody holds the collection of the income tax)
   * @param {(year: number, monthIndex: number) => Promise<Array<{ buildingId: string, units: number, lostRevenue: number }>>} deps.listSpoilage what each building lost to
   *   spoilage in the month, and what it would have sold for
   * @param {() => Promise<number>} deps.getHouseMaintenanceSubsidyRate the share of a house's upkeep the hamlet pays, a fraction (the household pays the rest)
   * @param {() => Promise<number>} deps.getCorporateTaxRate the corporate tax rate in force, a fraction: the player's, or 0 while nobody holds its collection
   * @param {() => Promise<Array<{ id: string, pop: number }>>} deps.listHouses the hamlet's households and their residents who look for a job (the
   *   ones the unemployment benefit counts: the administrators do not look for one)
   * @param {() => Promise<{ benefitBase: number, unemploymentBenefitRate: number, employerContributionRate: number, employeeContributionRate: number, administratorStipend: number }>} deps.getPublicPay
   *   the benefit base (the lowest wage the city pays), the benefit rate (a fraction of it), the two social contribution rates (fractions of the gross wage)
   *   and the monthly stipend of one administrator (the player's setting)
   * @param {() => Promise<(skill: string, level: number) => number>} deps.getWageRateOf the monthly gross wage the labour market gives a skill at a level
   *   (never under the minimum wage), as it stands for the month being settled
   * @param {(houseId: string) => Promise<number>} deps.fundsOf what a house has in its personal account before this settlement
   * @param {(houseId: string, businessAccount: string) => Promise<number>} deps.businessFundsOf what one enterprise of a house holds in its business account: only that can be shared out
   * @param {(buildingId: string) => Promise<number>} deps.companyFundsOf what a company holds in its own account now, the month's sales and subsidies included
   * @param {() => Promise<Array<object>>} deps.getJournalEntries the journal lines (the debts the companies carry are derived from them)
   * @param {(cutOff: { turn: number, year: number, monthIndex: number, houseId: string, service: string }) => Promise<void>} deps.recordServiceCutOff
   * @param {(houseId: string, year: number) => Promise<{ incomeYearToDate: number, taxWithheldYearToDate: number }>} deps.readHouseholdYear what a household took in over a
   *   year (wages net of the employee's contribution, benefit, stipend, and what its enterprises paid it) and the income tax already withheld, off its personal account
   * @param {(buildingId: string, year: number, accountKind?: string | null) => Promise<{ rcaiYearToDate: number, taxPaidYearToDate: number }>} deps.readCompanyYear an account's
   *   résultat courant avant impôts and the corporate tax booked so far in a year, read off its compte de résultat (the one the player reads): a company's account, or a
   *   house's business account (`accountKind`)
   * @param {(type: string) => number} deps.buildingMaintenanceCost
   * @param {(params: { time: number, companyId: string, shortfall: number }) => Promise<number>} deps.borrowFromBank a company short of cash for its month borrows the
   *   shortfall (centimes) from the bank, as far as its credit ceiling and the bank allow (BankCompanyCredit.lend): returns what it borrowed, in centimes
   * @param {(params: object) => Promise<{ recorded: boolean, reason?: string }>} deps.recordLedgerEntry
   */
  constructor(deps) {
    if (typeof deps.borrowFromBank !== 'function') throw new Error('[producer] SettleProducerCharges needs borrowFromBank: a company short of cash asks the bank before it falls into debt');
    this.deps = deps;
  }

  /**
   * @param {object} params
   * @param {number} params.time the turn the lines are dated by: the first turn after the delivered month
   * @param {number} params.deliveredTime a turn of the delivered month
   */
  async execute({ time, deliveredTime }) {
    this.#refusedFlows = new Set();
    this.#stateUnpaid = [];
    this.#neglected = new Set();
    await this.#settle({ time, deliveredTime });
    // What the State could not pay this month, for the player to be told (the Treasury was empty): by kind of payment, in euros.
    const unpaid = {};
    for (const { kind, amount } of this.#stateUnpaid) unpaid[kind] = centimes((unpaid[kind] ?? 0) + amount);
    return { stateUnpaid: unpaid, neglected: [...this.#neglected] };
  }

  async #settle({ time, deliveredTime }) {
    const timeInfo = this.deps.getTimeInfo(deliveredTime);
    const settledAt = this.deps.getTimeInfo(time);
    const hamletId = this.deps.requireActiveHamletId();
    const listed = await this.deps.listBuildings();
    // A building that no longer stands (the player demolished it, a disaster took it) has no account left to book on: what it sold, bought or served during
    // the month is not settled — the goods it traded with another company are written on neither side, the services it supplied or received are not billed,
    // and the workers a company drew from a house that is gone are not paid (the employment is redistributed each day, but a disaster can strike after it).
    // The rest of the month, and the other party's own charges, are settled as usual; the movements stay in the supply traceability.
    const standing = new Set(listed.map((building) => building.id));
    // `assignedSources` are the workers a house sends to a workplace (what the unemployment is counted from); `absentSources` those of them who are sick; `workerSources`
    // from here on the workers who actually work, the ones the payroll follows (the employer pays nobody for a day not worked).
    const ofStandingHouses = (sources) => Object.fromEntries(Object.entries(sources ?? {}).filter(([houseId]) => standing.has(houseId)));
    const buildings = listed.map((building) => {
      const assignedSources = ofStandingHouses(building.workerSources);
      const absentSources = ofStandingHouses(building.absentSources);
      const workerSources = Object.fromEntries(Object.entries(assignedSources).map(([houseId, workers]) => [houseId, workers - (absentSources[houseId] ?? 0)]));
      // A construction company's workers are told crew by crew: they are not paid the same.
      const crews = building.crews?.map(({ skill, sources, absent }) => {
        const [hired, away] = [ofStandingHouses(sources), ofStandingHouses(absent)];
        return { skill, absent: away, sources: Object.fromEntries(Object.entries(hired).map(([houseId, workers]) => [houseId, workers - (away[houseId] ?? 0)])) };
      }) ?? null;
      // Of the absent, the sick and the invalid apart (the social security pays them differently).
      return { ...building, assignedSources, absentSources, sickAbsentSources: ofStandingHouses(building.sickAbsentSources), workerSources, crews };
    });
    const pairs = (await this.deps.sumGoodsFlowsByPair(timeInfo.year, timeInfo.monthIndex))
      .filter((pair) => standing.has(pair.sellerId) && (pair.buyerId === null || standing.has(pair.buyerId)));
    const serviceFlows = (await this.deps.sumServiceFlows(timeInfo.year, timeInfo.monthIndex))
      .filter((flow) => standing.has(flow.buildingId) && standing.has(flow.houseId));
    const subsidies = await this.deps.getServiceSubsidies();
    const ratesPercent = await this.deps.getVatRates();
    const monthLabel = `${timeInfo.month} ${timeInfo.year}`;
    const nameOf = (buildingId) => {
      const building = buildings.find((candidate) => candidate.id === buildingId);
      // A building that is one company of a catalog list is named after its company, so the journal tells two of them apart.
      const name = building && buildingNameOf(building.type, building);
      if (!name) throw new Error(`[producer] building ${buildingId} has no catalog name for its journal lines`);
      return name;
    };

    // One bill per (company, house, service) delivered. The catalog's price is HT: the city's subsidy is taken off it (a
    // subsidy cannot be taken on a tax), and the VAT is charged on what the house pays. The house pays that TTC, the company
    // sells the HT, and the city receives the VAT.
    const bills = [];
    for (const flow of serviceFlows) {
      if (flow.units === 0) continue;
      const seller = buildings.find((candidate) => candidate.id === flow.buildingId);
      if (!seller) throw new Error(`[producer] building ${flow.buildingId} sold a service but is not in the hamlet: its price cannot be read`);
      const share = serviceSubsidyShare({
        units: flow.units,
        // The price the building sold it at in the month delivered: its cost plus its margin for a plant or a tank, the base value for the others.
        unitPrice: await this.deps.getServicePrice({ service: flow.service, building: seller, period: timeInfo }),
        subsidyPercent: subsidies[flow.service],
      });
      const price = addVatTo({ ht: share.habitantShare, ratePercent: ratesPercent[flow.service] });
      bills.push({ ...flow, amount: price.ttc, ttc: price.ttc, ht: price.ht, vat: price.vat, citySubsidy: share.citySubsidy });
    }
    const fundsByHouse = new Map();
    for (const bill of bills) {
      if (!fundsByHouse.has(bill.houseId)) fundsByHouse.set(bill.houseId, await this.deps.fundsOf(bill.houseId));
    }

    const houseSales = await this.deps.sumHouseSales(timeInfo.year, timeInfo.monthIndex);
    const bankInterest = await this.deps.sumBankInterestByBuilding(timeInfo.year, timeInfo.monthIndex);
    const taxRate = await this.deps.getSalaryTax();
    const corporateTaxRate = await this.deps.getCorporateTaxRate();
    const houseSubsidyRate = await this.deps.getHouseMaintenanceSubsidyRate();

    // The city's pay to the households: the unemployed's benefit, from the residents of each. Civil servants
    // were removed (2026-10-10, "suppress it for now") — a resident is either a worker or unemployed, the
    // city no longer directly employs a fixed share of the population.
    const publicPay = await this.deps.getPublicPay();
    for (const field of ['benefitBase', 'unemploymentBenefitRate', 'employerContributionRate', 'employeeContributionRate', 'administratorStipend']) {
      if (!Number.isFinite(publicPay[field])) throw new Error(`[producer] the hamlet's ${field} is not a number (${publicPay[field]}): the month cannot be settled`);
    }
    const households = await this.deps.listHouses();
    // A house that sells its own output (an artisan's, a savant's, a merchant's little business — see
    // buildingEconomy.js's activityRecipe) is still a house, never a company: the money moves on its business
    // account of its enterprise that makes and sells goods (businessAccountOf), not the bare company-style key a lucrative building's holder gets.
    const houseIds = new Set(households.map((household) => household.id));
    const typeOfBuilding = new Map(buildings.map((building) => [building.id, building.type]));
    // The owner of the houses: the house whose category holds the owner skill (the mayor's), standing whether or not people live in it yet. Its
    // property company bears the upkeep of every house, its own included. None stands once it is demolished: the hamlet then bears it (see buildingChargeLines).
    const ownerHouse = buildings.find((building) => houseIds.has(building.id) && houseHoldsSkill(building.type, 1, OWNER_SKILL));
    // Who bears the upkeep of a house: the property company that rents it out, the household that owns it, or the hamlet for one it has taken back.
    const houseOwners = await this.deps.getHouseOwners();
    const ownerOfHouse = (houseId) => {
      const kind = houseOwners(houseId);
      if (kind === 'city') return null;
      return kind === 'household' ? { ...owner, id: houseId, businessAccount: PERSONAL_ACCOUNT } : owner;
    };
    const owner = ownerHouse
      ? {
        id: ownerHouse.id,
        businessAccount: businessAccountOf(houseEnterpriseOf(ownerHouse.type, 'rental').id),
        rentMargin: legalFormOf(houseEnterpriseOf(ownerHouse.type, 'rental').id).regime.rentMargin,
      }
      : null;
    // A sick worker still has his job: he is not unemployed, so the unemployment counts the assigned workers, not the ones at work.
    const workersIn = (houseId) => buildings.reduce((sum, building) => sum + (building.assignedSources[houseId] ?? 0), 0);
    const benefitByHouse = new Map();
    const unemployedCountByHouse = new Map();
    for (const household of households) {
      if (!Number.isInteger(household.invalid) || household.invalid < 0 || household.invalid > household.pop) {
        throw new Error(`[producer] house ${household.id} has no valid count of invalid residents (${household.invalid}): the month cannot be settled`);
      }
      const pay = householdPublicPayOf({
        // The invalid are no job seekers: they draw a pension (below), not the unemployment benefit.
        pop: household.pop - household.invalid,
        workers: workersIn(household.id),
        benefitBase: publicPay.benefitBase,
        unemploymentBenefitRate: publicPay.unemploymentBenefitRate,
      });
      unemployedCountByHouse.set(household.id, pay.unemployed);
      if (pay.benefit > 0) benefitByHouse.set(household.id, pay.benefit);
    }

    // The administrators do not look for a job and have no workplace: the city pays them the stipend the player sets
    // (`administratorStipend`, apart from the minimum wage) per administrator and month. A direct charge on the city's funds; without
    // enough of it their house cannot pay its needs, its services are cut off and its tiers (so its skills) stay out of reach.
    const stipendByHouse = new Map();
    for (const household of households) {
      if (!Number.isInteger(household.salaried) || household.salaried < 0) {
        throw new Error(`[producer] house ${household.id} has no count of salaried residents (${household.salaried}): the month cannot be settled`);
      }
      const stipend = centimes(household.salaried * publicPay.administratorStipend);
      if (stipend <= 0) continue;
      stipendByHouse.set(household.id, stipend);
    }
    // The social security's allowance to the households of the sick workers, when the player has chosen it (see SicknessCoverCatalog.js): a share of the wage the absent
    // worker would have earned, less the waiting period. The cover is read only when somebody is absent, so a month with nobody sick settles as it always did.
    const sicknessByHouse = new Map();
    // The wages each house misses because its sick workers do not work (euros); the social security pays a sick worker his allowance after the waiting period, and an invalid
    // resident (who holds no post) a pension from the first day. The insurance companies measure their share on both.
    const someoneIsAway = buildings.some((building) => Object.keys(building.absentSources).length > 0);
    // The pension of the invalid is a flat share of the base of the benefits (the same for every invalid resident, whatever he earned), so it needs no wage.
    const invalidBaseByHouse = new Map(households.filter((household) => household.invalid > 0).map((household) => [household.id, household.invalid * publicPay.benefitBase]));
    const wageRateOf = someoneIsAway ? await this.deps.getWageRateOf() : null;
    const missedWages = (field) => {
      const missed = new Map();
      for (const building of buildings) {
        if (!isLucrativeBuilding(building.type)) continue;
        const away = building.crews === null
          ? [{ wage: wagePerWorkerOf({ type: building.type, wageRateOf }), absent: building[field] }]
          : building.crews.map((crew) => ({ wage: centimes(wageRateOf(crew.skill, 1)), absent: crew.absent }));
        for (const { wage, absent } of away) {
          for (const [houseId, count] of Object.entries(absent)) missed.set(houseId, (missed.get(houseId) ?? 0) + count * wage);
        }
      }
      return missed;
    };
    const missedSick = someoneIsAway ? missedWages('sickAbsentSources') : new Map();
    // What the insurers measure their indemnity on: the wages missed by the sick, and for the invalid the base of the benefits.
    const missedByHouse = new Map(missedSick);
    for (const [houseId, base] of invalidBaseByHouse) missedByHouse.set(houseId, (missedByHouse.get(houseId) ?? 0) + base);
    if ((someoneIsAway || invalidBaseByHouse.size > 0) && assertSicknessCover(publicPay.sicknessCover) === 'secu') {
      for (const houseId of new Set([...missedSick.keys(), ...invalidBaseByHouse.keys()])) {
        const allowance = sumScaledEuros([missedSick.get(houseId) ?? 0, SICKNESS_INDEMNITY_RATE, 1 - SICKNESS_WAITING_SHARE], [invalidBaseByHouse.get(houseId) ?? 0, INVALIDITY_PENSION_RATE]);
        if (allowance > 0) sicknessByHouse.set(houseId, allowance);
      }
    }
    // What the city pays a house is taxed and spent like a wage: the benefit, the sickness allowance and the stipend together.
    const publicPayByHouse = new Map(benefitByHouse);
    for (const [houseId, allowance] of sicknessByHouse) {
      publicPayByHouse.set(houseId, centimes((publicPayByHouse.get(houseId) ?? 0) + allowance));
    }
    for (const [houseId, stipend] of stipendByHouse) {
      publicPayByHouse.set(houseId, centimes((publicPayByHouse.get(houseId) ?? 0) + stipend));
    }

    const { payable, wagesByBuilding } = this.#planMonth({ bills, pairs, houseSales, bankInterest, buildings, fundsByHouse, taxRate, benefitByHouse: publicPayByHouse, wageRateOf: await this.deps.getWageRateOf(), employeeRate: publicPay.employeeContributionRate });

    // The withholding at source: each pay of a household (its wages from every workplace, the city's benefit and stipend) keeps back its share of the employee's
    // contribution and of the income tax, which is the household's: progressive over all it receives in the month.
    const slots = [];
    for (const building of buildings) {
      for (const line of wageSplitLines({ workplaceId: building.id, crews: wagesByBuilding.get(building.id).crews })) {
        if (line.kind === 'household_wage') slots.push({ key: `wage|${building.id}|${line.holder}`, houseId: line.holder, kind: 'wage', gross: toCentimes(line.amount) });
      }
    }
    for (const [houseId, benefit] of benefitByHouse) slots.push({ key: `benefit|${houseId}`, houseId, kind: 'public', gross: toCentimes(benefit) });
    for (const [houseId, allowance] of sicknessByHouse) slots.push({ key: `sickness|${houseId}`, houseId, kind: 'public', gross: toCentimes(allowance) });
    for (const [houseId, stipend] of stipendByHouse) slots.push({ key: `stipend|${houseId}`, houseId, kind: 'public', gross: toCentimes(stipend) });
    const withholding = planWithholding({ slots, employeeRate: publicPay.employeeContributionRate, taxRate });

    // What the city pays the households: the benefit of the unemployed and the stipend of the administrators. The city withholds the tax itself.
    for (const household of households) {
      const benefit = benefitByHouse.get(household.id);
      if (benefit > 0) {
        await this.#record(
          { kind: 'unemployment_benefit', amount: benefit, holder: null, counterparty: household.id, accountKind: null, flow: `benefit:${household.id}` },
          {
            time,
            key: buildProducerLineBusinessKey('unemployment_benefit', household.id, timeInfo, hamletId),
            description: `${LINE_LABELS.unemployment_benefit} : ${unemployedCountByHouse.get(household.id)} chôm. pour ${nameOf(household.id)} - ${monthLabel}`,
            buildingInstanceId: household.id,
            timeInfo,
          },
        );
        await this.#recordPayslip({
          kind: 'household_benefit', houseId: household.id, gross: toCentimes(benefit), withheld: withholding.get(`benefit|${household.id}`), payerId: null, flow: `benefit:${household.id}`,
          key: `${household.id}:benefit`, description: `${LINE_LABELS.household_benefit} - ${monthLabel}`, time, timeInfo, hamletId, monthLabel, nameOf,
        });
      }
      const allowance = sicknessByHouse.get(household.id);
      if (allowance > 0) {
        await this.#record(
          { kind: 'sickness_benefit', amount: allowance, holder: null, counterparty: household.id, accountKind: null, flow: `sickness:${household.id}` },
          {
            time,
            key: buildProducerLineBusinessKey('sickness_benefit', household.id, timeInfo, hamletId),
            description: `${LINE_LABELS.sickness_benefit} pour ${nameOf(household.id)} - ${monthLabel}`,
            buildingInstanceId: household.id,
            timeInfo,
          },
        );
        await this.#recordPayslip({
          kind: 'household_sickness_benefit', houseId: household.id, gross: toCentimes(allowance), withheld: withholding.get(`sickness|${household.id}`), payerId: null, flow: `sickness:${household.id}`,
          key: `${household.id}:sickness`, description: `${LINE_LABELS.household_sickness_benefit} - ${monthLabel}`, time, timeInfo, hamletId, monthLabel, nameOf,
        });
      }
      const stipend = stipendByHouse.get(household.id);
      if (stipend > 0) {
        await this.#record(
          { kind: 'salary', amount: stipend, holder: null, counterparty: household.id, accountKind: null, flow: `stipend:${household.id}` },
          {
            time,
            key: buildProducerLineBusinessKey('salary', household.id, timeInfo, hamletId),
            description: `${LINE_LABELS.salary} : ${household.salaried} fondateur(s) pour ${nameOf(household.id)} - ${monthLabel}`,
            buildingInstanceId: household.id,
            timeInfo,
          },
        );
        await this.#recordPayslip({
          kind: 'public_wage', houseId: household.id, gross: toCentimes(stipend), withheld: withholding.get(`stipend|${household.id}`), payerId: null, flow: `stipend:${household.id}`,
          key: `${household.id}:stipend`, description: `${LINE_LABELS.public_wage} - ${monthLabel}`, time, timeInfo, hamletId, monthLabel, nameOf,
        });
      }
    }

    for (const pair of pairs) {
      for (const line of tradeLines(pair)) {
        const accountKind = houseIds.has(line.holder) ? businessAccountOf(houseEnterpriseOf(typeOfBuilding.get(line.holder), 'recipes').id) : null;
        await this.#record({ ...line, accountKind }, {
          time,
          key: buildTradeLineBusinessKey(line.kind, line.holder, line.counterparty, timeInfo, hamletId, line.resource),
          description: `${LINE_LABELS[line.kind]} ${getResourceCategoryPresentation(line.resource).label} : ${nameOf(line.holder)}${line.counterparty ? ` avec ${nameOf(line.counterparty)}` : ''} - ${monthLabel}`,
          buildingInstanceId: line.holder,
          timeInfo,
        });
      }
    }

    // A paid bill is a sale on the company's account and a purchase on the house's personal account. An unpaid bill is cut
    // off for the month the settlement falls in: the house is not served, and nothing is sold or subsidised.
    const subsidiesHT = new Map();
    for (const [index, bill] of bills.entries()) {
      if (!payable[index]) {
        await this.deps.recordServiceCutOff({
          turn: time,
          year: settledAt.year,
          monthIndex: settledAt.monthIndex,
          houseId: bill.houseId,
          service: bill.service,
        });
        continue;
      }
      const label = getResourceCategoryPresentation(bill.service).label;
      for (const line of serviceSaleLines({ sellerId: bill.buildingId, buyerId: bill.houseId, service: bill.service, ttc: bill.ttc, ht: bill.ht, vat: bill.vat })) {
        await this.#record(line, {
          time,
          key: buildServiceLineBusinessKey(line.kind, line.holder ?? 'city', line.counterparty, bill.service, timeInfo, hamletId),
          description: `${LINE_LABELS[line.kind]} ${label} : ${nameOf(bill.buildingId)} avec ${nameOf(bill.houseId)} - ${monthLabel}`,
          buildingInstanceId: line.holder ?? line.counterparty,
          timeInfo,
        });
      }
      subsidiesHT.set(bill.buildingId, centimes((subsidiesHT.get(bill.buildingId) ?? 0) + bill.citySubsidy));
    }

    // The debts the companies carry (a charge they could not pay), and what each holds once its charges of the month are paid.
    const payables = payablesOf(await this.deps.getJournalEntries());
    const cashAfterCharges = new Map();
    for (const building of buildings) {
      const payroll = wagesByBuilding.get(building.id);
      const subsidyHT = subsidiesHT.get(building.id) ?? 0;
      const isCompany = isLucrativeBuilding(building.type);

      if (isCompany) {
        // A company pays what it owes as far as its money goes: its old debts first, then the charges of the month by rank (wages, contributions, rent);
        // what it cannot pay becomes a debt (see DebtPolicy). What it holds after is what the year's tax may use.
        cashAfterCharges.set(building.id, await this.#settleCompanyMonth({
          building, payroll, subsidyHT, owner, houseSubsidyRate, publicPay, payables,
          time, timeInfo, hamletId, monthLabel, nameOf, withholding,
        }));
      } else {
        // The city's subsidy to a company: a city expense and the company's receipt, both for the month.
        for (const line of stateFirst(serviceSubsidyLines({ sellerId: building.id, citySubsidy: subsidyHT }))) {
          await this.#record(line, {
            time,
            key: buildProducerLineBusinessKey(line.kind, building.id, timeInfo, hamletId),
            description: `${LINE_LABELS[line.kind]} ${nameOf(building.id)} - ${monthLabel}`,
            buildingInstanceId: building.id,
            timeInfo,
          });
        }

        const bearer = houseIds.has(building.id) ? ownerOfHouse(building.id) : owner;
        const lines = buildingChargeLines({
          id: building.id,
          type: building.type,
          maintenanceCost: this.deps.buildingMaintenanceCost(building.type, building.level),
          houseSubsidyRate,
          owner: bearer,
        });
        // A house's upkeep with no owner standing is the hamlet's: the line says why, so the player is not left to guess.
        const ownerless = bearer === null && houseIds.has(building.id) ? (owner === null ? ' (sans propriétaire : à la charge du hameau)' : ' (maison de la ville)') : '';
        const write = (line) => this.#record(line, {
          time,
          key: buildProducerLineBusinessKey(line.kind, building.id, timeInfo, hamletId),
          description: `${LINE_LABELS[line.kind]} ${nameOf(building.id)}${ownerless} - ${monthLabel}`,
          buildingInstanceId: building.id,
          timeInfo,
        });
        // The owner's upkeep comes last, out of what it was paid: the rent of a building the city runs, or its own money for a house. What is not paid is not done: the building wears.
        const upkeep = lines.find((line) => line.kind === 'maintenance' && line.holder !== null) ?? null;
        let statePaid = true;
        for (const line of stateFirst(lines.filter((candidate) => candidate !== upkeep))) {
          const paid = await write(line);
          if (line.holder === null && !paid) statePaid = false;
        }
        const rented = lines.some((line) => line.kind === 'premises_rent_paid');
        const affordable = upkeep === null || rented ? statePaid : (await this.deps.businessFundsOf(bearer.id, bearer.businessAccount)) >= upkeep.amount;
        if (!affordable) this.#neglected.add(building.id);
        else if (upkeep) await write(upkeep);
      }

      // The corporate tax is a yearly one, settled when the fiscal year closes: this settlement opens a new year, so the lines of the year
      // that ended are all written. It is read off the company's statement of that year, so it is based on the same résultat courant avant
      // impôts the player reads, not on a second computation of it, and it is dated in the year it taxes (its last turn).
      if (timeInfo.monthIndex === MONTHS_PER_YEAR - 1 && isLucrativeBuilding(building.type)) {
        const { rcaiYearToDate, taxPaidYearToDate } = await this.deps.readCompanyYear(building.id, timeInfo.year);
        const taxLines = corporateTaxLines({ id: building.id, amount: corporateTaxDueOf({ rcaiYearToDate, taxPaidYearToDate, rate: corporateTaxRate }) });
        // The tax is paid with what the company holds once its charges of the month are paid; what it cannot pay is a debt to the city.
        const due = taxLines.length > 0 ? Math.round(taxLines[0].amount * 100) : 0;
        // `cashAfterCharges` is what it still holds once its charges of the month are paid.
        const payment = planCompanyPayments({ cash: cashAfterCharges.get(building.id), debts: [], charges: [{ id: 'tax', rank: PAYABLE_KINDS.corporate_tax.rank, amount: due }] });
        const taxPaid = payment.chargePaid.get('tax') ?? 0;
        for (const line of taxLines) {
          if (taxPaid <= 0) break;
          await this.#record({ ...line, amount: taxPaid / 100 }, {
            time: deliveredTime,
            key: buildProducerLineBusinessKey(line.kind, building.id, timeInfo, hamletId),
            description: `${LINE_LABELS[line.kind]} ${nameOf(building.id)} - ${monthLabel}`,
            buildingInstanceId: building.id,
            timeInfo,
          });
        }
        if (due - taxPaid > 0) {
          await this.#recordPayable({ kind: 'corporate_tax', debtorId: building.id, accountKind: null, creditorId: null, amount: (due - taxPaid) / 100, time: deliveredTime, timeInfo, hamletId, description: `${LINE_LABELS.corporate_tax} ${nameOf(building.id)} non payé - ${monthLabel}` });
        }
      }

      // A house's own business is a cooperative: its surplus is shared once a year, when the fiscal year closes, between the residents
      // (participation, interest on the parts sociales), the tax and its reserves. A house is no company: it has no payroll, its residents
      // are paid out of the surplus. The surplus is the résultat courant avant impôts of the business account over the year, as its
      // statement shows it, and the lines are dated in the year they share (its last turn).
      // Each enterprise of the house is a legal person of its own: it shares its own result, out of its own account.
      if (timeInfo.monthIndex === MONTHS_PER_YEAR - 1 && houseIds.has(building.id)) {
        for (const enterprise of houseEnterprises(building.type).enterprises) {
          const businessAccount = businessAccountOf(enterprise.id);
          // The rule of its legal form: how it shares, whether it pays the corporate tax, and the words of its jargon for the journal.
          const form = legalFormOf(enterprise.id);
          const { rcaiYearToDate: result } = await this.deps.readCompanyYear(building.id, timeInfo.year, businessAccount);
          const sharing = allocateEnterpriseResult({
            result,
            businessCash: result > 0 ? await this.deps.businessFundsOf(building.id, businessAccount) : 0,
            shares: enterprise.id === 'rental' ? retainedSharesOf(form.regime.shares, await this.deps.getOwnerRetentionRate()) : form.regime.shares,
            corporateTaxRate: form.regime.taxed ? corporateTaxRate : 0,
          });
          const sharingWords = {
            ...LINE_LABELS,
            enterprise_participation: form.terms.participation?.paid,
            household_participation: form.terms.participation?.received,
            enterprise_dividend: form.terms.dividend.paid,
            household_dividend: form.terms.dividend.received,
          };
          for (const line of enterpriseLines({ houseId: building.id, businessAccount, ...sharing })) {
            await this.#record(line, {
              time: deliveredTime,
              key: buildProducerLineBusinessKey(line.kind, `${building.id}:${enterprise.id}`, timeInfo, hamletId),
              description: `${sharingWords[line.kind]} ${nameOf(building.id)} · ${enterprise.label} - ${monthLabel}`,
              buildingInstanceId: building.id,
              timeInfo,
            });
          }
        }
      }
    }

    // What the buildings lost to spoilage in the month: an informative line each (the manque à gagner), on the account of the building or of its
    // enterprise. It moves no money, it only tells the player what the loss would have sold for.
    for (const loss of await this.deps.listSpoilage(timeInfo.year, timeInfo.monthIndex)) {
      // The loss of a building that is gone is not told: there is no account of it left to tell it on.
      if (!(loss.lostRevenue > 0) || !standing.has(loss.buildingId)) continue;
      const accountKind = houseIds.has(loss.buildingId) ? businessAccountOf(houseEnterpriseOf(typeOfBuilding.get(loss.buildingId), 'recipes').id) : null;
      await this.#record(
        { kind: 'info_goods_spoiled', amount: loss.lostRevenue, holder: loss.buildingId, counterparty: null, accountKind },
        {
          time,
          key: buildProducerLineBusinessKey('info_goods_spoiled', loss.buildingId, timeInfo, hamletId),
          description: `[Informatif] Avarie ${nameOf(loss.buildingId)} : ${loss.units} unité${loss.units > 1 ? 's' : ''} jetée${loss.units > 1 ? 's' : ''}, manque à gagner - ${monthLabel}`,
          buildingInstanceId: loss.buildingId,
          timeInfo,
        },
      );
    }

    // The year closes: each household's income tax is recalculated on the whole year's income, what its enterprises paid it included (the
    // participation and the dividends are taxed with the wages, on the same bands). The monthly withholdings were an advance on the wages;
    // what is still owed is charged now, dated in the year it taxes. An advance that turns out too high is not refunded (no refund line
    // exists): it is only never topped up.
    if (timeInfo.monthIndex === MONTHS_PER_YEAR - 1) {
      for (const household of households) {
        const year = await this.deps.readHouseholdYear(household.id, timeInfo.year);
        const annualTax = withholdIncomeTax({
          gross: year.incomeYearToDate,
          threshold1: taxRate.threshold1 * MONTHS_PER_YEAR,
          rate1: taxRate.rate1,
          threshold2: taxRate.threshold2 * MONTHS_PER_YEAR,
          rate2: taxRate.rate2,
        }).incomeTax;
        // Positive: the advances did not cover the tax of the year, the household owes the rest. Negative: they went beyond it, the city gives back
        // the difference (never more than was withheld, since the tax of the year is never below nothing).
        const balance = centimes(annualTax - year.taxWithheldYearToDate);
        if (balance === 0) continue;
        const refund = balance < 0;
        const amount = Math.abs(balance);
        const description = `du foyer ${nameOf(household.id)} - régularisation ${timeInfo.year}`;
        const [householdKind, cityKind] = refund ? ['income_tax_refund', 'payroll_tax_refund'] : ['income_tax', 'payroll_tax'];
        // The State's line first: a refund is a payment it may not be able to make, and then the household is not refunded.
        await this.#record(
          { kind: cityKind, amount, holder: null, counterparty: household.id, accountKind: null, flow: `income_tax_annual:${household.id}` },
          {
            time: deliveredTime,
            key: buildProducerLineBusinessKey(cityKind, `${household.id}:annual`, timeInfo, hamletId),
            description: `${LINE_LABELS[cityKind]} ${description}`,
            buildingInstanceId: household.id,
            timeInfo,
          },
        );
        await this.#record(
          { kind: householdKind, amount, holder: household.id, counterparty: null, accountKind: PERSONAL_ACCOUNT, flow: `income_tax_annual:${household.id}` },
          {
            time: deliveredTime,
            key: buildProducerLineBusinessKey(householdKind, `${household.id}:annual`, timeInfo, hamletId),
            description: `${LINE_LABELS[householdKind]} ${description}`,
            buildingInstanceId: household.id,
            timeInfo,
          },
        );
      }
    }

    // The insurance of the households comes last: its premiums are paid out of the net wages the month's pay has just put on their accounts.
    await this.#settleInsurance({ buildings, households, slots, withholding, missedByHouse, publicPay, time, timeInfo, hamletId, monthLabel, nameOf });
  }

  /**
   * The month of the insurance companies (see InsuranceCatalog.js and docs/plan/assurances.plan.md). First what they owe: the members who are covered are paid
   * for the wages their sick workers missed, when the social security does not already, each company never more than it holds. Then what they are paid: each
   * household with net wages pays its company its premium, after the fact; one that cannot pay loses the cover. Read from the journal, nothing stored.
   */
  async #settleInsurance({ buildings, households, slots, withholding, missedByHouse, publicPay, time, timeInfo, hamletId, monthLabel, nameOf }) {
    const companies = buildings.filter((building) => companiesOf(building.type));
    if (companies.length === 0) return;
    const standing = new Set(companies.map((company) => company.id));
    const monthKey = timeInfo.year * MONTHS_PER_YEAR + timeInfo.monthIndex;
    const entries = await this.deps.getJournalEntries();
    const paidByHouse = premiumsPaidOf(entries);
    // The law of compulsory insurance is in force only while the insurance works (InsuranceLawPolicy.js), read from the facts the Health panel reads. The settlement dates
    // its lines on `time`, so the months a debt has been open are counted up to that stamp.
    const written = this.deps.getTimeInfo(time);
    const law = insuranceLawStatusOf({
      mandatory: publicPay.insuranceMandatory,
      companies: companies.map((company) => ({
        staffed: isStaffed(company.assignedSources),
        defaultMonths: difficultyMonthsOf(entries, company.id, null, { year: written.year, month: written.monthIndex + 1 }, MONTHS_PER_YEAR),
      })),
      graceMonths: INSOLVENCY_GRACE_MONTHS,
    });
    const rateOf = (company) => {
      const rate = companiesOf(company.type).find((candidate) => candidate.id === company.companyId)?.premiumRate;
      if (!(rate >= 0 && rate <= 1)) throw new Error(`[insurance] the company ${company.companyId} of ${company.id} has no premium rate between 0 and 1 in the catalog (${rate})`);
      return rate;
    };

    // What they owe. The social security pays the sick of a city that chose it; the insurance pays the others, and only the members who are covered.
    if (missedByHouse.size > 0 && assertSicknessCover(publicPay.sicknessCover) !== 'secu') {
      const claimsByCompany = new Map();
      for (const [houseId, missed] of missedByHouse) {
        const membership = membershipOf(paidByHouse.get(houseId), monthKey, INSURANCE_WAITING_MONTHS, standing);
        const amount = scaleEuros(missed, INSURANCE_INDEMNITY_RATE);
        if (!membership.covered || amount <= 0) continue;
        claimsByCompany.set(membership.companyId, [...(claimsByCompany.get(membership.companyId) ?? []), { houseId, amount }]);
      }
      for (const [companyId, claims] of claimsByCompany) {
        const reserve = await this.deps.companyFundsOf(companyId);
        for (const { houseId, amount } of claimsPaidOf(claims, reserve)) {
          if (amount <= 0) continue;
          const flow = `insurance_benefit:${companyId}:${houseId}`;
          const description = `${nameOf(companyId)} indemnise ${nameOf(houseId)} - ${monthLabel}`;
          await this.#record(
            { kind: 'insurance_benefit', amount, holder: companyId, counterparty: houseId, accountKind: null, flow },
            { time, key: buildServiceLineBusinessKey('insurance_benefit', companyId, houseId, INSURANCE_SERVICE, timeInfo, hamletId), description: `${LINE_LABELS.insurance_benefit} : ${description}`, buildingInstanceId: companyId, timeInfo },
          );
          await this.#record(
            { kind: 'household_insurance_benefit', amount, holder: houseId, counterparty: companyId, accountKind: PERSONAL_ACCOUNT, flow },
            { time, key: buildServiceLineBusinessKey('household_insurance_benefit', houseId, companyId, INSURANCE_SERVICE, timeInfo, hamletId), description: `${LINE_LABELS.household_insurance_benefit} : ${description}`, buildingInstanceId: houseId, timeInfo },
          );
        }
      }
    }

    // What they are paid. A household with no net wage has no premium; one that is a member keeps its company while it stands; a newcomer joins the company that holds the most per member.
    const netByHouse = new Map();
    for (const slot of slots) {
      if (slot.kind !== 'wage') continue;
      const withheld = withholding.get(slot.key);
      netByHouse.set(slot.houseId, (netByHouse.get(slot.houseId) ?? 0) + slot.gross - withheld.contribution - withheld.tax);
    }
    const members = new Map(companies.map((company) => [company.id, 0]));
    for (const household of households) {
      const { companyId } = membershipOf(paidByHouse.get(household.id), monthKey, 0, standing);
      if (companyId) members.set(companyId, members.get(companyId) + 1);
    }
    const reserves = new Map();
    for (const company of companies) reserves.set(company.id, await this.deps.companyFundsOf(company.id));
    for (const household of households) {
      const net = netByHouse.get(household.id) ?? 0;
      if (net <= 0) continue;
      const current = membershipOf(paidByHouse.get(household.id), monthKey, 0, standing).companyId;
      const companyId = current ?? companyToJoin(companies.map((company) => ({ id: company.id, reserve: reserves.get(company.id), members: members.get(company.id) })));
      const company = companies.find((candidate) => candidate.id === companyId);
      const premium = rateOfCentimes(net, rateOf(company)) / 100;
      // A household that cannot pay pays nothing: no premium line for the month is the lapse (the journal is the only memory of it).
      const cash = await this.deps.fundsOf(household.id);
      if (premium <= 0 || cash < premium) continue;
      // Insurance is the household's choice unless the law makes it compulsory: it keeps a month of its net wages in cash beyond the premium, or it goes without.
      // In centimes: a subtraction of euros is not exact, and a household holding exactly its buffer must be insured.
      if (!law.inForce && toCentimes(cash - premium) < net * INSURANCE_VOLUNTARY_BUFFER_MONTHS) continue;
      if (!current) members.set(companyId, members.get(companyId) + 1);
      for (const line of serviceSaleLines({ sellerId: companyId, buyerId: household.id, service: INSURANCE_SERVICE, ttc: premium, ht: premium, vat: 0 })) {
        await this.#record(line, {
          time,
          key: buildServiceLineBusinessKey(line.kind, line.holder ?? 'city', line.counterparty, INSURANCE_SERVICE, timeInfo, hamletId),
          description: `${LINE_LABELS[line.kind]} Prime d’assurance : ${nameOf(companyId)} avec ${nameOf(household.id)} - ${monthLabel}`,
          buildingInstanceId: line.holder ?? line.counterparty,
          timeInfo,
        });
      }
    }
  }

  /**
   * Which bills are paid, and each company's wages. The wages depend on the sales, the sales on the bills paid, and the bills
   * on the wages a house receives: the paid set can only shrink, so it is found by repeating until it stops changing.
   * @returns {{ payable: boolean[], wagesByBuilding: Map<string, { salesHT: number, wagesHT: number }> }}
   */
  #planMonth({ bills, pairs, houseSales, bankInterest, buildings, fundsByHouse, taxRate, benefitByHouse, wageRateOf, employeeRate }) {
    let payable = bills.map(() => true);
    for (let round = 0; round <= bills.length + 1; round += 1) {
      const grossByHouse = new Map();
      for (const [houseId, benefit] of benefitByHouse) {
        grossByHouse.set(houseId, centimes((grossByHouse.get(houseId) ?? 0) + benefit));
      }
      const wagesReceivedByHouse = new Map();
      const wagesByBuilding = new Map();
      for (const building of buildings) {
        const servicesHT = bills.reduce(
          (sum, bill, index) => (payable[index] && bill.buildingId === building.id ? sum + bill.ht : sum),
          0,
        );
        const goodsToHousesHT = sumWhere(houseSales, (sale) => sale.sellerId === building.id);
        // The bank's own fourth source: interest earned on its loans, read from the journal, not the three
        // supply-chain-derived sources above (a loan leaves no traceability row — see sumBankInterestByBuilding).
        const bankInterestHT = sumWhere(bankInterest, (interest) => interest.buildingId === building.id);
        const salesHT = centimes(sumWhere(pairs, (pair) => pair.sellerId === building.id) + goodsToHousesHT + servicesHT + bankInterestHT);
        // The payroll follows the staffing, not the sales: the same whatever the month sold.
        const crews = payrollCrewsOf(building, wageRateOf);
        const wagesHT = centimes(crews.reduce((sum, crew) => sum + crew.wagesHT, 0));
        wagesByBuilding.set(building.id, { salesHT, wagesHT, crews });
        for (const line of wageSplitLines({ workplaceId: building.id, crews })) {
          if (line.kind !== 'household_wage') continue;
          wagesReceivedByHouse.set(line.holder, centimes((wagesReceivedByHouse.get(line.holder) ?? 0) + line.amount));
        }
      }
      // What a house has to spend is its wages less the employee's social contribution, with the benefit, less the income tax on that total.
      for (const [houseId, wages] of wagesReceivedByHouse) {
        const withheld = scaleEuros(wages, employeeRate);
        grossByHouse.set(houseId, centimes((grossByHouse.get(houseId) ?? 0) + wages - withheld));
      }
      // The house's budget is its month's wages and benefit, from every workplace, after the income tax on that total:
      // the benefit is taxed exactly like a wage, folded into the same gross before the same brackets apply.
      const wageCreditByHouse = new Map(
        [...grossByHouse].map(([houseId, gross]) => [houseId, withholdIncomeTax({ gross, ...taxRate }).net]),
      );
      const next = payableServiceBills(bills, (houseId) =>
        fundsByHouse.get(houseId) + (wageCreditByHouse.get(houseId) ?? 0),
      );
      if (next.every((paid, index) => paid === payable[index])) return { payable, wagesByBuilding };
      payable = next;
    }
    throw new Error('[producer] the services of the month did not settle: the bills paid kept changing');
  }

  /**
   * The month of one company's charges, paid as far as its money goes. The upkeep of its premises comes before everything (its rent to the owner, who keeps them up, or its own
   * upkeep when no owner stands): a company late with its wages keeps its walls, and a building nobody could keep up is told (`#neglected`). Then its old debts, then the charges of the month by rank (the wages of
   * each house, the employer's contributions); what it cannot pay of them becomes a new debt (an opération diverse that books
   * the charge against what is owed).
   * @returns {Promise<number>} what the company holds once all is paid, in centimes
   */
  async #settleCompanyMonth({ building, payroll: { wagesHT, crews }, subsidyHT, owner, houseSubsidyRate, publicPay, payables, time, timeInfo, hamletId, monthLabel, nameOf, withholding }) {
    const id = building.id;
    const toC = (euros) => Math.round(euros * 100);
    const write = (line, description, key) => this.#record(line, { time, key, description, buildingInstanceId: id, timeInfo });

    // What comes in is written first.
    for (const line of stateFirst(serviceSubsidyLines({ sellerId: id, citySubsidy: subsidyHT }))) {
      await write(line, `${LINE_LABELS[line.kind]} ${nameOf(id)} - ${monthLabel}`, buildProducerLineBusinessKey(line.kind, id, timeInfo, hamletId));
    }
    const chargeLines = buildingChargeLines({ id, type: building.type, maintenanceCost: this.deps.buildingMaintenanceCost(building.type, building.level), houseSubsidyRate, owner });
    const isRentLine = (line) => line.kind === 'premises_rent_paid' || line.kind === 'premises_rent_received';
    const upkeep = chargeLines.find((line) => line.kind === 'maintenance') ?? null;
    const writeUpkeep = () => write(upkeep, `${LINE_LABELS.maintenance} ${nameOf(id)} - ${monthLabel}`, buildProducerLineBusinessKey('maintenance', id, timeInfo, hamletId));
    for (const line of stateFirst(chargeLines.filter((candidate) => !isRentLine(candidate) && candidate !== upkeep))) {
      await write(line, `${LINE_LABELS[line.kind]} ${nameOf(id)} - ${monthLabel}`, buildProducerLineBusinessKey(line.kind, id, timeInfo, hamletId));
    }

    // What it owes, and what it has.
    const wageLines = wageSplitLines({ workplaceId: id, crews });
    // Trades that are not paid the same: the line says the average.
    const workers = crews.reduce((sum, crew) => sum + crew.workers, 0);
    const paidTheSame = new Set(crews.map((crew) => crew.wage)).size <= 1;
    const employerLines = employerContributionLines({ workplaceId: id, wagesHT, rate: publicPay.employerContributionRate });
    const rentLines = chargeLines.filter(isRentLine);
    const charges = [];
    for (let index = 0; index < wageLines.length; index += 2) {
      charges.push({ id: `wage|${wageLines[index].counterparty}`, rank: PAYABLE_KINDS.wage.rank, amount: toC(wageLines[index].amount) });
    }
    if (employerLines.length > 0) charges.push({ id: 'contribution', rank: PAYABLE_KINDS.contribution.rank, amount: toC(employerLines[0].amount) });
    // A debt of rent is payable only while the owner it is owed to stands.
    const debts = [...payables.values()]
      .filter((debt) => debt.debtorId === id && debt.accountKind === null && (debt.kind !== 'premises_rent' || owner?.id === debt.creditorId))
      .map((debt) => ({ id: `${debt.kind}|${debt.creditorId ?? ''}`, rank: PAYABLE_KINDS[debt.kind].rank, amount: debt.centimes, debt }));
    let cash = toC(await this.deps.companyFundsOf(id));
    // Short of cash for its old debts and the month's charges, the company borrows the shortfall from the bank first; only what the bank does not lend becomes a debt.
    const rentDue = rentLines.length > 0 ? toC(rentLines[0].amount) : 0;
    const ownUpkeep = upkeep?.holder === id ? toC(upkeep.amount) : 0;
    const due = [...debts, ...charges].reduce((sum, claim) => sum + claim.amount, rentDue + ownUpkeep);
    if (due > cash) cash += await this.deps.borrowFromBank({ time, companyId: id, shortfall: due - cash });
    const rentPaid = Math.min(Math.max(0, cash), rentDue);
    cash -= rentPaid;
    // The owner keeps up what it is paid for; with no owner, the company keeps up what it can afford.
    const keptUp = rentPaid === rentDue && cash >= ownUpkeep;
    if (!keptUp) this.#neglected.add(id);
    else cash -= ownUpkeep;
    const plan = planCompanyPayments({ cash, debts, charges });

    for (const { id: debtId, debt } of debts) {
      const paid = plan.debtPaid.get(debtId) ?? 0;
      if (paid > 0) await this.#recordDebtPayment({ debt, amount: paid / 100, owner, time, timeInfo, hamletId, monthLabel, nameOf });
    }

    // The charges of the month: the paid part is written as the charge, the rest is a debt.
    const scaled = (line, kindPaid) => ({ ...line, amount: kindPaid / 100 });
    for (let index = 0; index < wageLines.length; index += 2) {
      const [wage, received] = [wageLines[index], wageLines[index + 1]];
      const chargeId = `wage|${wage.counterparty}`;
      const paid = plan.chargePaid.get(chargeId) ?? 0;
      if (paid > 0) {
        await write(scaled(wage, paid), `${LINE_LABELS.producer_wage} ${nameOf(id)} → ${nameOf(wage.counterparty)} (${workers} ouvriers à ${centimes(wagesHT / workers).toFixed(2)} €${paidTheSame ? '' : ' en moyenne'}) - ${monthLabel}`, buildTradeLineBusinessKey(wage.kind, wage.holder, wage.counterparty, timeInfo, hamletId));
        // The employer pays the wage and keeps back the contribution and the tax the plan gave this pay (in proportion, when it can pay only part of it): the
        // household receives its payslip, the city what was withheld.
        const planned = withholding.get(`wage|${id}|${received.holder}`);
        const share = (centimesWithheld) => (paid === toCentimes(received.amount) ? centimesWithheld : Math.round((centimesWithheld * paid) / toCentimes(received.amount)));
        await this.#recordPayslip({
          kind: 'household_wage', houseId: received.holder, gross: paid, withheld: { contribution: share(planned.contribution), tax: share(planned.tax) }, payerId: id, flow: received.flow,
          key: `${id}:${received.holder}`, description: `${LINE_LABELS.household_wage} de ${nameOf(id)} - ${monthLabel}`, time, timeInfo, hamletId, monthLabel, nameOf,
        });
      }
      const unpaid = plan.chargeUnpaid.get(chargeId) ?? 0;
      if (unpaid > 0) {
        await this.#recordPayable({ kind: 'wage', debtorId: id, accountKind: null, creditorId: wage.counterparty, amount: unpaid / 100, time, timeInfo, hamletId, description: `${LINE_LABELS.producer_wage} ${nameOf(id)} → ${nameOf(wage.counterparty)} non payés - ${monthLabel}` });
      }
    }
    if (employerLines.length > 0) {
      const [contribution, received] = employerLines;
      const paid = plan.chargePaid.get('contribution') ?? 0;
      if (paid > 0) {
        await write(scaled(contribution, paid), `${LINE_LABELS.employer_contribution} ${nameOf(id)} - ${monthLabel}`, buildProducerLineBusinessKey(contribution.kind, id, timeInfo, hamletId));
        await write(scaled(received, paid), `${LINE_LABELS.social_contribution} de ${nameOf(id)} - ${monthLabel}`, buildProducerLineBusinessKey(received.kind, id, timeInfo, hamletId));
      }
      const unpaid = plan.chargeUnpaid.get('contribution') ?? 0;
      if (unpaid > 0) {
        await this.#recordPayable({ kind: 'contribution', debtorId: id, accountKind: null, creditorId: null, amount: unpaid / 100, time, timeInfo, hamletId, description: `${LINE_LABELS.employer_contribution} ${nameOf(id)} non payées - ${monthLabel}` });
      }
    }
    if (rentLines.length > 0) {
      const [rent, received] = rentLines;
      const paid = rentPaid;
      if (paid > 0) {
        await write(scaled(rent, paid), `${LINE_LABELS.premises_rent_paid} ${nameOf(id)} - ${monthLabel}`, buildProducerLineBusinessKey(rent.kind, id, timeInfo, hamletId));
        await write(scaled(received, paid), `${LINE_LABELS.premises_rent_received} ${nameOf(id)} - ${monthLabel}`, buildProducerLineBusinessKey(received.kind, id, timeInfo, hamletId));
      }
      const unpaid = rentDue - rentPaid;
      if (unpaid > 0) {
        await this.#recordPayable({ kind: 'premises_rent', debtorId: id, accountKind: null, creditorId: owner.id, amount: unpaid / 100, time, timeInfo, hamletId, description: `${LINE_LABELS.premises_rent_paid} ${nameOf(id)} non payé - ${monthLabel}` });
        await this.#recordReceivable({ ownerId: owner.id, businessAccount: owner.businessAccount, debtorId: id, amount: unpaid / 100, time, timeInfo, hamletId, description: `${LINE_LABELS.premises_rent_paid} ${nameOf(id)} à encaisser - ${monthLabel}` });
      }
    }
    if (keptUp && upkeep) await writeUpkeep();
    return plan.left;
  }

  /**
   * A company's debt paid off, in whole or in part: the line of money against the debt account, and what the creditor receives (the house of the workers,
   * the city's social security or treasury, the owner).
   */
  async #recordDebtPayment(params) {
    await recordDebtPayment(this.deps, params);
  }

  /**
   * The charge a company could not pay, booked against what it owes: an opération diverse on its account, to the one it is owed to.
   * @param {{ kind: string, debtorId: string, accountKind: string | null, creditorId: string | null, amount: number, time: number, timeInfo: object, hamletId: string, description: string }} debt
   */
  async #recordPayable({ kind, debtorId, accountKind, creditorId, amount, time, timeInfo, hamletId, description }) {
    const type = PAYABLE_KINDS[kind].payable;
    const result = await this.deps.recordLedgerEntry({
      turn: time,
      type,
      amount,
      description: `[OD] ${description}`,
      businessKey: `${type}:${hamletId}:${debtorId}:${creditorId ?? 'city'}:${timeInfo.year}:${timeInfo.monthIndex}`,
      buildingInstanceId: debtorId,
      accountBuildingId: debtorId,
      accountKind,
      counterpartyBuildingId: creditorId,
      // What a company cannot pay is its creditor's receivable (the owner's for the rent, the city's for the tax and the contributions): the two écritures are one flow.
      ...(kind === 'premises_rent' ? { transactionId: this.#rentDueFlow(debtorId, timeInfo) } : {}),
      ...(CITY_RECEIVABLES[kind] ? { transactionId: this.#cityDebtFlow(kind, debtorId, timeInfo) } : {}),
    });
    if (!result.recorded && result.reason !== 'duplicate_business_key') throw new Error(`[producer] the ${type} line "${description}" was not recorded: ${result.reason}`);
    // The city, owed by the company, books its receivable on its own account the same month.
    if (CITY_RECEIVABLES[kind]) {
      const receivable = CITY_RECEIVABLES[kind];
      const booked = await this.deps.recordLedgerEntry({
        turn: time,
        type: receivable,
        amount,
        description: `[OD] ${description} (créance de la ville)`,
        businessKey: `${receivable}:${hamletId}:${debtorId}:${timeInfo.year}:${timeInfo.monthIndex}`,
        buildingInstanceId: debtorId,
        accountBuildingId: null,
        accountKind: null,
        counterpartyBuildingId: debtorId,
        transactionId: this.#cityDebtFlow(kind, debtorId, timeInfo),
      });
      if (!booked.recorded && booked.reason !== 'duplicate_business_key') throw new Error(`[producer] the ${receivable} line "${description}" was not recorded: ${booked.reason}`);
    }
  }

  /** @returns {string} the flow of what a company owes the city for a month (tax or contributions): its debt and the city's receivable carry it */
  #cityDebtFlow(kind, debtorId, timeInfo) {
    return `${timeInfo.year}:${timeInfo.monthIndex}:debt_due:${kind}:${debtorId}`;
  }

  /**
   * A household's pay as a payslip, and what its payer withheld from it. The household's écriture credits the gross to what the payer owes it and debits what
   * reaches its account (the net) and what was withheld (431, 4421): it has more than two legs when something is withheld. The city receives the contribution and
   * the tax from the payer (an employer remits what it withheld; the city retains what it withholds from its own pay), each on its own account.
   * @param {{ kind: 'household_wage' | 'public_wage' | 'household_benefit', houseId: string, gross: number, withheld: { contribution: number, tax: number }, payerId: string | null,
   *   flow: string, key: string, description: string, time: number, timeInfo: object, hamletId: string, monthLabel: string, nameOf: (id: string) => string }} payslip
   *   `gross` and what is withheld in centimes; `payerId` the employer, null for the city; `key` tells this payslip from another of the same kind that month
   */
  async #recordPayslip({ kind, houseId, gross, withheld, payerId, flow, key, description, time, timeInfo, hamletId, monthLabel, nameOf }) {
    const creditAccount = kind === 'household_benefit' || kind === 'household_sickness_benefit' ? '437' : '421';
    const legs = payslipLegs({ creditAccount, gross, contribution: withheld.contribution, tax: withheld.tax });
    const counterparty = payerId ?? houseId;
    await this.#record(
      { kind, amount: gross / 100, holder: houseId, counterparty: payerId, accountKind: PERSONAL_ACCOUNT, flow, ...(legs ? { legs } : {}) },
      {
        time,
        key: kind === 'household_wage' ? buildTradeLineBusinessKey(kind, houseId, payerId, timeInfo, hamletId) : buildProducerLineBusinessKey(kind, houseId, timeInfo, hamletId),
        description,
        buildingInstanceId: houseId,
        timeInfo,
      },
    );
    const keyOf = (type) => (payerId ? buildTradeLineBusinessKey(type, payerId, houseId, timeInfo, hamletId) : buildProducerLineBusinessKey(type, key, timeInfo, hamletId));
    if (withheld.contribution > 0) {
      await this.#record(
        { kind: 'social_contribution', amount: withheld.contribution / 100, holder: null, counterparty, accountKind: null, flow },
        { time, key: keyOf('social_contribution'), description: `${LINE_LABELS.social_contribution} sur le salaire de ${nameOf(houseId)} - ${monthLabel}`, buildingInstanceId: houseId, timeInfo },
      );
    }
    if (withheld.tax > 0) {
      await this.#record(
        { kind: 'payroll_tax', amount: withheld.tax / 100, holder: null, counterparty, accountKind: null, flow },
        { time, key: keyOf('payroll_tax'), description: `${LINE_LABELS.payroll_tax} du foyer ${nameOf(houseId)} - ${monthLabel}`, buildingInstanceId: houseId, timeInfo },
      );
    }
  }

  /** @returns {string} the flow of the rent a company owes its owner for a month: its debt and the owner's receivable carry it */
  #rentDueFlow(debtorId, timeInfo) {
    return `${timeInfo.year}:${timeInfo.monthIndex}:rent_due:${debtorId}`;
  }

  /** The rent of the premises the owner is owed and has not received: an opération diverse on its account (an income against a receivable). */
  async #recordReceivable({ ownerId, businessAccount, debtorId, amount, time, timeInfo, hamletId, description }) {
    const result = await this.deps.recordLedgerEntry({
      turn: time,
      type: 'od_receivable_premises_rent',
      amount,
      description: `[OD] ${description}`,
      businessKey: `od_receivable_premises_rent:${hamletId}:${debtorId}:${timeInfo.year}:${timeInfo.monthIndex}`,
      buildingInstanceId: debtorId,
      accountBuildingId: ownerId,
      accountKind: businessAccount,
      counterpartyBuildingId: debtorId,
      transactionId: this.#rentDueFlow(debtorId, timeInfo),
    });
    if (!result.recorded && result.reason !== 'duplicate_business_key') throw new Error(`[producer] the premises rent receivable "${description}" was not recorded: ${result.reason}`);
  }

  /**
   * A private movement is written to the economy register first (its business key makes that idempotent), then the
   * journal line is recorded. The goods flows are already in the register, written by the supply.
   * @param {{ kind: string, amount: number, holder: string | null, counterparty: string | null, accountKind?: string | null }} line
   * @param {{ time: number, key: string, description: string, buildingInstanceId: string, timeInfo: { year: number, monthIndex: number } }} written
   */
  async #record(line, written) {
    // The other side of a flow whose State payment was refused is not written: the household, the company or the owner is not paid what the State did not pay.
    if (line.flow && this.#refusedFlows.has(line.flow)) return false;
    // The State pays out of its account at its central bank and may not spend more than it holds: a payment it cannot make stays unpaid, and so does its other side.
    const paid = await recordLine(this.deps, line, written, { stateMayBeShort: line.holder === null });
    if (!paid) {
      if (line.flow) this.#refusedFlows.add(line.flow);
      this.#stateUnpaid.push({ kind: line.kind, amount: line.amount });
      // What the State owes to a named creditor is booked all the same, against what it owes (StateArrearsCatalog.js), and paid when its Treasury allows (SettleStateArrears).
      if (STATE_ARREARS_KINDS[line.kind] && line.counterparty) {
        await recordLine(this.deps, { kind: stateArrearsTypesOf(line.kind).payable, amount: line.amount, holder: null, counterparty: line.counterparty, flow: null }, {
          ...written, key: `${written.key}:arrears`, description: `[OD] ${written.description} : à payer`,
        });
      }
    }
    return paid;
  }

  /** The flows whose payment by the State was refused this month, and what the State left unpaid: reset by each settlement. */
  #refusedFlows = new Set();
  #stateUnpaid = [];
  /** The buildings whose upkeep was not paid this month: reset by each settlement. */
  #neglected = new Set();
}

/**
 * The lines of a flow with the State's first: the State pays out of what its Treasury holds, so its line is tried before the line of the one it pays, which is then
 * written only if the State could pay (see `#record`). A stable sort: the other lines keep their order.
 * @template {{ holder: string | null }} L
 * @param {L[]} lines
 * @returns {L[]}
 */
function stateFirst(lines) {
  return [...lines].sort((a, b) => Number(b.holder === null) - Number(a.holder === null));
}

/** @param {Array<{ amountHT: number }>} pairs @param {(pair: object) => boolean} predicate */
function sumWhere(pairs, predicate) {
  return centimes(pairs.filter(predicate).reduce((sum, pair) => sum + pair.amountHT, 0));
}
