import db from '../../src/core/persistence/dexie/db.js';
import { getOrCreateAccountingContext } from '../../src/composition/createAccountingContext.js';
import { getOrCreateSupplyContext } from '../../src/composition/createSupplyContext.js';
import { getOrCreateTradeContext } from '../../src/composition/createTradeContext.js';
import { getOrCreateEmploymentContext } from '../../src/composition/createEmploymentContext.js';
import { HamletFiscalRateRepository } from '../../src/contexts/accounting/infrastructure/persistence/HamletFiscalRateRepository.js';
import { WorldMarketRepository } from '../../src/contexts/geography/infrastructure/dexie/WorldMarketRepository.js';
import { orderSkillsByPriority } from '../../src/contexts/employment/domain/policies/WorkerAllocationPolicy.js';
import { allWorkplaceEmploymentSkills } from '../../src/contexts/employment/domain/policies/WorkplaceSkillRequirementPolicy.js';
import { getGoodCategories } from '../../src/shared/resource-catalog/ResourceCategoryCatalog.js';
import { getSuppliedCategories, listQuantityConsumerNeeds } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { cropHarvestFactor, isClimateCrop } from '../../src/shared/climate/ClimatePolicy.js';
import { TRADE_CATALOG } from '../../src/shared/trade-catalog/TradeCatalog.js';
import { isLoseMode } from '../../src/config/loseMode.js';
import { TimeManager } from '../../src/shared/time/TimeManager.js';

/** What the parity recordings read of the running game, for the Rust core (`anoria-rs/`). */

const importOffers = () => TRADE_CATALOG.flatMap((entry) => entry.offers);
const exportWants = () => TRADE_CATALOG.flatMap((entry) => entry.wants.filter((want) => want.merchantGood));

/** The hamlet's trade as it stands (`city_trade::TradeState`). */
export async function readTrade() {
  return {
    relations: await getOrCreateTradeContext().getAllRelations(),
    events: await db.relationEvents.toArray(),
    volumeLimits: await db.tradeVolumeLimits.toArray(),
  };
}

/** What one order takes of each deal's good, for those something would take: the Rust core tells itself which deals are open. */
export async function readDealVolumes() {
  const volumes = {};
  for (const good of new Set(TRADE_CATALOG.flatMap((entry) => [...entry.wants, ...entry.offers].map((line) => line.merchantGood).filter(Boolean)))) {
    const volume = await getOrCreateTradeContext().getDealVolumePerOrder(good);
    if (volume > 0) volumes[good] = volume;
  }
  return volumes;
}

/** What the month of a turn is played under (`game::Month`). */
export async function readConditions(turn) {
  const supply = getOrCreateSupplyContext();
  const accounting = getOrCreateAccountingContext();
  const info = TimeManager.getTimeInfo(turn);
  const climate = await supply.getClimateOfYear(info.year);
  const importDuty = {};
  for (const offer of importOffers()) importDuty[offer.good] = await accounting.getCustomsDutyInForce('anoria', 'import', offer.good, turn);
  return {
    yieldFactors: Object.fromEntries(getGoodCategories().filter(isClimateCrop).map((category) => [category, cropHarvestFactor({ category, yearFactor: climate.harvestFactor })])),
    dealVolumes: await readDealVolumes(),
    vatRates: await accounting.getVatRates(),
    worldIndex: await getOrCreateTradeContext().getWorldPrices(info),
    importDuty,
    reachCategories: getSuppliedCategories(),
    needs: listQuantityConsumerNeeds().map((need) => need.categories),
    skillOrder: orderSkillsByPriority(allWorkplaceEmploymentSkills(), getOrCreateEmploymentContext().getAllSkillPriorities()),
    loseMode: isLoseMode(),
  };
}

/** The settings a month is settled with, as the game finds them (`month_play::MonthSettings`). */
export async function readSettings() {
  const accounting = getOrCreateAccountingContext();
  const policy = await accounting.getPolicyRate();
  return {
    citizenTaxPerCapita: await accounting.getCitizenTaxPerCapita(),
    depositRate: policy.savingsRate,
    salary: await accounting.getSalarySettings(),
    sicknessCover: await accounting.getSicknessCover(),
    insuranceMandatory: (await accounting.getInsuranceLaw()).mandatory,
    // Oldest first: the last one of a skill and level is the rate in force.
    wageRates: Object.fromEntries((await db.wageRates.orderBy('id').toArray()).map((row) => [`${row.skill}:${row.level}`, row.amount])),
    subsidies: await accounting.getServiceSubsidies(),
    vatRates: await accounting.getVatRates(),
    // The bank and its supervisor.
    bank: {
      rate: policy.rate,
      reserveRatio: policy.reserveRatio,
      refinancingAvailable: policy.refinancingAvailable,
      frozen: ['frozen', 'insolvent'].includes((await accounting.getBankSolvency())?.capitalStatus),
    },
    payoutRate: (await accounting.getCompanyAid()).policy.dividendPayoutRate,
    rentControl: await accounting.getRentControl(),
    houseSubsidyRate: await accounting.getHouseMaintenanceSubsidyRate(),
    corporateTaxRate: await accounting.getCorporateTaxRate(),
  };
}

async function readClimate(query, turn) {
  const { year } = TimeManager.getTimeInfo(turn);
  return { year, phase: (await getOrCreateSupplyContext()[query](year)).phase };
}

/** What the player has chosen, whatever is in force (`choices::Choices`): the Rust server opens its own months from it. */
export async function readChoices(turn) {
  const accounting = getOrCreateAccountingContext();
  const policy = await accounting.getPolicyRate();
  const rates = new HamletFiscalRateRepository(db);
  const duties = {};
  for (const offer of importOffers()) duties[offer.good] = accounting.getCustomsDuty('anoria', 'import', offer.good, turn);
  const exportDuty = {};
  for (const want of exportWants()) exportDuty[want.good] = accounting.getCustomsDuty('anoria', 'export', want.good, turn);
  return {
    vatRates: await rates.getVatRates(),
    importDuty: duties,
    exportDuty,
    corporateTaxRate: await accounting.getCorporateTaxRate(),
    policyRate: policy.setRate,
    reserveRatio: policy.setReserveRatio,
    defaultPolicyRate: policy.defaultRate,
    defaultReserveRatio: policy.defaultReserveRatio,
    worldMarket: await new WorldMarketRepository().get(),
    worldHarvest: (await getOrCreateSupplyContext().getWorldClimateOfYear(TimeManager.getTimeInfo(turn).year)).harvestFactor,
    // The climates a new year is drawn after.
    climate: await readClimate('getClimateOfYear', turn),
    worldClimate: await readClimate('getWorldClimateOfYear', turn),
  };
}
