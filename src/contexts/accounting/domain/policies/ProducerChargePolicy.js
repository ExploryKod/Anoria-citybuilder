import { PERSONAL_ACCOUNT } from './AccountKeyPolicy.js';
import { isRoadType } from '../../../../shared/building-catalog/roadQueries.js';
import { getResourceRoles } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { crewFactsOf } from '../../../../shared/building-catalog/siteCrewQueries.js';
import { getBuildingDefinition } from '../../../../shared/building-catalog/buildingCatalog.js';
import { resolveBuildingKind, BUILDING_KIND_HOUSE } from '../../../../shared/building-identity/index.js';
import { MONEY_SKILLS } from '../../../../shared/population/skillCatalog.js';
import { roundToCentime as centimes } from '../../../../shared/money/roundToCentime.js';
import { scaleEuros, sumScaledEuros } from '../../../../shared/money/fixedPoint.js';
import {
  COMPANY_MAINTENANCE_SUBSIDY_PERCENT,
  HOUSING_MAINTENANCE_SUBSIDY_PERCENT,
} from '../catalogs/ProducerChargeCatalog.js';

/** A building with no resourceRole of its own that is still lucrative: the bank and the insurance companies (they hold, lend or insure money, not goods —
 * see buildingEconomy.js's 'Bank' and 'Insurance' entries). Read off its own `employment.requiredSkill`, the one catalog fact a resourceRole-less
 * building still declares, against the skills the catalog names as a trade of money. */
function financeSkillOf(type) {
  return MONEY_SKILLS.includes(getBuildingDefinition(type)?.employment?.requiredSkill);
}

/**
 * A lucrative building is a private company: it produces, is a hub, sells goods or services to the houses, holds
 * and lends money (the bank), or builds for the city (the construction company). A house is never lucrative, whatever it produces: its upkeep is the city's. A service
 * is a company like the others, its sales are the houses' share of the price (see serviceSaleLines).
 * @param {string} type
 * @returns {boolean}
 */
export function isLucrativeBuilding(type) {
  if (resolveBuildingKind(type) === BUILDING_KIND_HOUSE) return false;
  if (getResourceRoles(type).some((entry) => entry.role === 'producer' || entry.role === 'hub' || entry.role === 'distributor')) return true;
  return financeSkillOf(type) || crewFactsOf(type) !== null;
}

/**
 * The gross wage of one worker of a building for one month: the wage the labour market gives the skill and the level its workplace requires
 * (`employment.requiredSkill`, `requiredSkillLevel`, 1 when it declares none). The market's rate is read through `wageRateOf`.
 * @param {{ type: string, wageRateOf: (skill: string, level: number) => number }} params
 * @returns {number}
 */
export function wagePerWorkerOf({ type, wageRateOf }) {
  const employment = getBuildingDefinition(type)?.employment;
  if (!employment?.requiredSkill) throw new Error(`[producer] "${type}" has workers but its catalog entry declares no required skill: its wage has no labour market`);
  const wage = wageRateOf(employment.requiredSkill, employment.requiredSkillLevel ?? 1);
  if (!(wage > 0)) throw new Error(`[producer] the wage of "${type}"'s workers must be positive, got ${wage}`);
  return centimes(wage);
}

/**
 * The lines of one month, in the journal's words. Two kinds of line:
 * - a trade line moves money between two accounts of the chain (a seller's sale, its buyer's purchase), or between a
 *   company and the houses (a sale): it names its counterparty, so the company's trace shows who paid whom;
 * - a building line moves a company's own money (wages, its upkeep share, its corporate tax) or the city's (the corporate
 *   tax received, the upkeep the city subsidises, a house's upkeep).
 * Every line says whose account it moves: `holder` is the company, null for the city. A line of a flow between two accounts names the flow
 * (`flow`): each actor books its own écriture, and the écritures of one flow carry the same `transactionId` (the month and the flow), so the
 * consolidation can set them against one another. A line with no counterpart in the game (the upkeep a company bears itself) names none.
 * @typedef {{ kind: string, amount: number, holder: string | null, counterparty: string | null, flow?: string }} ChargeLine
 */

/**
 * The trade lines of one pair of the chain for one month: the seller's sale, and the buyer's purchase when there is a buyer.
 * A sale to the houses has no company buyer: its counterparty is null.
 * One pair, one good: a seller with several products (a mine) has a pair of lines per good, each naming the good it sells (`resource`), so the building's
 * sales read by product.
 * @param {{ sellerId: string, buyerId: string | null, good: string, amountHT: number }} pair
 * @returns {ChargeLine[]}
 */
export function tradeLines({ sellerId, buyerId, good, amountHT }) {
  if (!good) throw new Error(`[producer] the trade of ${sellerId} with ${buyerId} names no good: its lines cannot say what was sold`);
  const amount = centimes(amountHT);
  if (amount <= 0) return [];
  // A sale with no company buyer has no counterpart in this flow (`flow: null`): the houses' own side is booked with the sale itself (RecordConsumerPurchases).
  const flow = `trade:${sellerId}:${buyerId}:${good}`;
  const lines = [{ kind: 'producer_revenue', amount, holder: sellerId, counterparty: buyerId, resource: good, flow: buyerId ? flow : null }];
  if (buyerId) lines.push({ kind: 'producer_purchase', amount, holder: buyerId, counterparty: sellerId, resource: good, flow });
  return lines;
}

/**
 * The payroll of a lucrative building for one month: its staffed workers times the wage of its skill level. It follows the staffing, not the
 * sales: a worker is paid whether the building sells or not, so an idle but staffed building shows a loss. A building without workers pays
 * none; a building that is not lucrative pays none (its workers are not paid by a company).
 * @param {{ type: string, workers: number, wageRateOf: (skill: string, level: number) => number }} workplace
 * @returns {number}
 */
export function payrollOf({ type, workers, wageRateOf }) {
  if (!isLucrativeBuilding(type) || workers <= 0) return 0;
  return centimes(workers * wagePerWorkerOf({ type, wageRateOf }));
}

/**
 * The lines of one service a company sold to a house in one month. The house pays the final price (TTC) on its personal
 * account; the company receives it without the VAT (HT); the city receives the VAT, the last buyer being the one who pays
 * it. A fully subsidised service costs the house nothing: no line.
 * @param {{ sellerId: string, buyerId: string, service: string, ttc: number, ht: number, vat: number }} sale `service`: the catalog category sold,
 *   written on the house's purchase line so its budget can be grouped by use
 * @returns {ChargeLine[]}
 */
export function serviceSaleLines({ sellerId, buyerId, service, ttc, ht, vat }) {
  if (!service) throw new Error(`[producer] a service sold by ${sellerId} to ${buyerId} must name the service: its purchase line cannot be grouped otherwise`);
  if (centimes(ttc) <= 0) return [];
  // Three actors, one flow: the house pays the price with VAT, the company books it without, the city books the VAT.
  const flow = `service:${service}:${sellerId}:${buyerId}`;
  // A line of zero moves nothing and is no écriture (a service with no VAT has no VAT line): it is not written.
  return [
    { kind: 'service_purchase', amount: centimes(ttc), holder: buyerId, counterparty: sellerId, accountKind: PERSONAL_ACCOUNT, resource: service, flow },
    { kind: 'service_sales', amount: centimes(ht), holder: sellerId, counterparty: buyerId, flow },
    { kind: 'vat', amount: centimes(vat), holder: null, counterparty: sellerId, flow },
  ].filter((line) => line.amount > 0);
}

/**
 * The city's subsidy to one service company for one month: the city pays it (a city line, held by no account) and the
 * company receives it on its own account. Nothing when the subsidy is nil.
 * @param {{ sellerId: string, citySubsidy: number }} subsidy
 * @returns {ChargeLine[]}
 */
export function serviceSubsidyLines({ sellerId, citySubsidy }) {
  const amount = centimes(citySubsidy);
  if (amount <= 0) return [];
  const flow = `service_subsidy:${sellerId}`;
  return [
    { kind: 'service_subsidy', amount, holder: null, counterparty: sellerId, flow },
    { kind: 'service_subsidy_received', amount, holder: sellerId, counterparty: null, flow },
  ];
}

/**
 * The crews of a company's payroll: the workers paid the same wage. A company has one, a construction company one for each trade it employs.
 * @param {{ type: string, workerSources: Record<string, number>, crews: ReadonlyArray<{ skill: string, sources: Record<string, number> }> | null }} building its workers who work, by house
 * @param {(skill: string, level: number) => number} wageRateOf
 * @returns {Array<{ workers: number, wage: number, wagesHT: number, sources: Record<string, number> }>}
 */
export function payrollCrewsOf({ type, workerSources, crews }, wageRateOf) {
  if (!isLucrativeBuilding(type)) return [];
  const paid = (sources, wageOf) => {
    const workers = Object.values(sources).reduce((sum, count) => sum + count, 0);
    if (workers <= 0) return [];
    const wage = wageOf();
    return [{ workers, wage, wagesHT: centimes(workers * wage), sources }];
  };
  if (crews === null) return paid(workerSources, () => wagePerWorkerOf({ type, wageRateOf }));
  return crews.flatMap(({ skill, sources }) => paid(sources, () => centimes(wageRateOf(skill, 1))));
}

/**
 * The wages of one workplace split between the houses its workers come from: each worker of a crew is paid the same, so a house
 * receives its workers' share. The company pays it (a producer_wage on its account) and the house receives it (a
 * household_wage on the house's account). The last house of a crew takes the centime left over.
 * @param {{ workplaceId: string, crews: ReadonlyArray<{ wagesHT: number, sources: Record<string, number> }> }} workplace
 * @returns {ChargeLine[]}
 */
export function wageSplitLines({ workplaceId, crews }) {
  /** @type {Map<string, number>} */
  const byHouse = new Map();
  for (const { wagesHT, sources } of crews) {
    const houses = Object.entries(sources).filter(([, workers]) => workers > 0);
    const totalWorkers = houses.reduce((sum, [, workers]) => sum + workers, 0);
    if (wagesHT <= 0 || totalWorkers === 0) continue;
    let paid = 0;
    houses.forEach(([houseId, workers], index) => {
      const amount = index === houses.length - 1 ? centimes(wagesHT - paid) : centimes((wagesHT * workers) / totalWorkers);
      paid = centimes(paid + amount);
      byHouse.set(houseId, centimes((byHouse.get(houseId) ?? 0) + amount));
    });
  }
  const lines = [];
  byHouse.forEach((amount, houseId) => {
    if (amount <= 0) return;
    const flow = `wage:${workplaceId}:${houseId}`;
    lines.push({ kind: 'producer_wage', amount, holder: workplaceId, counterparty: houseId, flow });
    lines.push({ kind: 'household_wage', amount, holder: houseId, counterparty: workplaceId, accountKind: PERSONAL_ACCOUNT, flow });
  });
  return lines;
}

/**
 * The employer's social contribution on a month's payroll: a charge of the company (645) and the same amount received by the city's social
 * security, which pays the unemployment benefit.
 * @param {{ workplaceId: string, wagesHT: number, rate: number }} payroll
 * @returns {ChargeLine[]}
 */
export function employerContributionLines({ workplaceId, wagesHT, rate }) {
  const amount = scaleEuros(wagesHT, rate);
  if (amount <= 0) return [];
  const flow = `employer_contribution:${workplaceId}`;
  return [
    { kind: 'employer_contribution', amount, holder: workplaceId, counterparty: null, flow },
    { kind: 'social_contribution', amount, holder: null, counterparty: workplaceId, flow },
  ];
}

/**
 * The building lines of one month: a lucrative building pays its wages (`wagesHT`, paid to its workers' houses by the
 * settlement), its upkeep less the company subsidy. The upkeep of a house is its owner's charge, as in real life (account 615 of the property
 * company that owns it): the owner books the whole upkeep and, apart, the hamlet's subsidy (the rate the player sets) that is paid to it; the
 * tenant pays only its rent. With no owner standing (the owner's house was demolished), nobody can bear it: the hamlet pays all of it, and
 * the line says so. Any other non-lucrative building (a road) has no account: its upkeep is the city's, as the subsidy of public buildings.
 * A line of zero is not written. Its corporate tax is not here: it is read off the company's own statement once these lines are written
 * (`corporateTaxDueOf`).
 * @param {{ id: string, type: string, maintenanceCost: number, houseSubsidyRate?: number, owner?: { id: string, businessAccount: string, rentMargin: number } | null }} building
 *   `houseSubsidyRate`: the hamlet's share of a house's upkeep, a fraction; `owner` (null when none stands): the house that owns the houses and the kind of
 *   its business account; both must be given for a house
 * @returns {ChargeLine[]}
 */
export function buildingChargeLines({ id, type, maintenanceCost, houseSubsidyRate, owner }) {
  const lucrative = isLucrativeBuilding(type);
  const lines = [];
  // `flow`: the flow the line belongs to when another account books its other side; null for a charge with no counterpart in the game (an upkeep a building bears itself).
  const add = (kind, amount, holder, accountKind, flow = null) => {
    const rounded = centimes(amount);
    if (rounded > 0) lines.push({ kind, amount: rounded, holder, counterparty: null, flow, ...(accountKind ? { accountKind } : {}) });
  };

  if (resolveBuildingKind(type) === BUILDING_KIND_HOUSE) {
    if (!(houseSubsidyRate >= 0 && houseSubsidyRate <= 1)) throw new Error(`[maintenance] the upkeep of house ${id} needs the hamlet's subsidy rate (a fraction), got ${houseSubsidyRate}`);
    if (owner === undefined) throw new Error(`[maintenance] the upkeep of house ${id} needs its owner (or null when none stands)`);
    if (owner === null) {
      // No owner stands: the hamlet bears the whole upkeep itself (the line has no counterpart).
      add('subsidy_housing', maintenanceCost, null);
      return lines;
    }
    const houseSubsidy = scaleEuros(maintenanceCost, houseSubsidyRate);
    const subsidyFlow = `subsidy_housing:${id}`;
    add('maintenance', maintenanceCost, owner.id, owner.businessAccount);
    add('subsidy_housing_received', houseSubsidy, owner.id, owner.businessAccount, subsidyFlow);
    add('subsidy_housing', houseSubsidy, null, undefined, subsidyFlow);
    return lines;
  }

  const subsidyPercent = lucrative ? COMPANY_MAINTENANCE_SUBSIDY_PERCENT : HOUSING_MAINTENANCE_SUBSIDY_PERCENT;
  const subsidy = scaleEuros(maintenanceCost, subsidyPercent / 100);
  const ownUpkeep = centimes(maintenanceCost - subsidy);

  // The owner holds every building (the property company of the mayor's house): it books the upkeep, and the operator (a company; the hamlet for
  // a building nobody runs) pays it a rent for the premises. With no owner standing, the operator bears the upkeep itself, as before. The roads are the
  // hamlet's own, not the owner's: their upkeep stays the city's.
  if (owner && !isRoadType(type)) {
    if (!(owner.rentMargin >= 0)) throw new Error(`[maintenance] the owner of building ${id} must give its rent margin, got ${owner.rentMargin}`);
    const rent = scaleEuros(maintenanceCost, 1 + owner.rentMargin);
    const operatorId = lucrative ? id : null;
    const rentFlow = `rent:${id}`;
    add('premises_rent_paid', rent, operatorId, undefined, rentFlow);
    add('premises_rent_received', rent, owner.id, owner.businessAccount, rentFlow);
    add('maintenance', maintenanceCost, owner.id, owner.businessAccount);
    if (lucrative) {
      const subsidyFlow = `subsidy_companies:${id}`;
      add('subsidy_companies_received', subsidy, id, undefined, subsidyFlow);
      add('subsidy_companies', subsidy, null, undefined, subsidyFlow);
    }
    return lines;
  }

  if (lucrative) {
    // The company books its whole upkeep and, apart, the share the city pays it back: its statement shows what the building really
    // costs and what the city carries. Its cash is the same as paying only the net upkeep.
    const subsidyFlow = `subsidy_companies:${id}`;
    add('maintenance', maintenanceCost, id);
    add('subsidy_companies_received', subsidy, id, undefined, subsidyFlow);
    add('subsidy_companies', subsidy, null, undefined, subsidyFlow);
  } else {
    add('maintenance', ownUpkeep, null);
    add('subsidy_housing', subsidy, null);
  }
  return lines;
}

/**
 * The corporate tax a company owes this month: the rate on its résultat courant avant impôts (RCAI) of the year so far, as its compte de
 * résultat shows it, less the tax it already paid this year. The year's total, not the month's: a seasonal company (a harvest once a year)
 * is taxed on what it really earned over the year, and a tax is never more than the rate of the RCAI it is based on, so it cannot turn a
 * profit into a loss. Nothing is refunded: a later loss does not give back a tax already paid.
 * @param {{ rcaiYearToDate: number, taxPaidYearToDate: number, rate: number }} year `rate`: the corporate tax rate in force, a fraction
 * @returns {number} the tax to book now (never negative)
 */
export function corporateTaxDueOf({ rcaiYearToDate, taxPaidYearToDate, rate }) {
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) throw new Error(`[tax] the corporate tax rate must be a fraction, got ${rate}`);
  const owed = rcaiYearToDate > 0 ? scaleEuros(rcaiYearToDate, rate) : 0;
  return Math.max(0, centimes(owed - taxPaidYearToDate));
}

/**
 * The lines of a company's corporate tax: its charge (695) and the city's receipt. Nothing when the tax is nil.
 * @param {{ id: string, amount: number }} tax
 * @returns {ChargeLine[]}
 */
export function corporateTaxLines({ id, amount }) {
  const rounded = centimes(amount);
  if (rounded <= 0) return [];
  const flow = `corporate_tax:${id}`;
  return [
    { kind: 'corporate_tax', amount: rounded, holder: id, counterparty: null, flow },
    { kind: 'corporate_tax_revenue', amount: rounded, holder: null, counterparty: null, flow },
  ];
}

/**
 * The income tax (IR) withheld on a house's wage, progressive over three bands: nothing below `threshold1`, `rate1` on
 * the part between `threshold1` and `threshold2`, `rate2` on the part above `threshold2` — each band taxes only its own
 * slice, never the whole wage at its band's rate. The tax is rounded to the centime, so the gross is exactly the net
 * plus the tax.
 * @param {{ gross: number, threshold1: number, rate1: number, threshold2: number, rate2: number }} params rates as a
 *   fraction (0.1 is 10 %), thresholds in euros a month
 * @returns {{ gross: number, incomeTax: number, net: number }}
 */
export function withholdIncomeTax({ gross, threshold1, rate1, threshold2, rate2 }) {
  if (!Number.isFinite(threshold1) || threshold1 < 0) throw new Error(`[tax] the income tax threshold1 must be an amount, got ${threshold1}`);
  if (!Number.isFinite(threshold2) || threshold2 < threshold1) {
    throw new Error(`[tax] the income tax threshold2 must be an amount at or above threshold1 (${threshold1}), got ${threshold2}`);
  }
  if (!Number.isFinite(rate1) || rate1 < 0 || rate1 > 1) throw new Error(`[tax] the income tax rate1 must be a fraction, got ${rate1}`);
  if (!Number.isFinite(rate2) || rate2 < 0 || rate2 > 1) throw new Error(`[tax] the income tax rate2 must be a fraction, got ${rate2}`);
  const grossC = centimes(gross);
  const band1 = Math.max(0, Math.min(grossC, threshold2) - threshold1);
  const band2 = Math.max(0, grossC - threshold2);
  const incomeTax = sumScaledEuros([band1, rate1], [band2, rate2]);
  return { gross: grossC, incomeTax, net: centimes(grossC - incomeTax) };
}
