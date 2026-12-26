import { getOrCreateCitizenRegistry } from './citizenRegistry.js';
import { getOrCreateConstructionContext } from './createConstructionContext.js';
import { requireActiveHamletId } from '../core/persistence/hamlet/hamletSession.js';
import db from '../core/persistence/dexie/db.js';
import { getOrCreateAccountingContext } from './createAccountingContext.js';
import { getOrCreateSupplyContext } from './createSupplyContext.js';
import { getOrCreateTradeContext } from './createTradeContext.js';
import { getOrCreateEmploymentContext } from './createEmploymentContext.js';
import { HamletFiscalRateRepository } from '../contexts/accounting/infrastructure/persistence/HamletFiscalRateRepository.js';
import { WorldMarketRepository } from '../contexts/geography/infrastructure/dexie/WorldMarketRepository.js';
import { getGoodCategories } from '../shared/resource-catalog/ResourceCategoryCatalog.js';
import { getSuppliedCategories, listQuantityConsumerNeeds } from '../shared/building-catalog/resourceRoleQueries.js';
import { cropHarvestFactor, isClimateCrop } from '../shared/climate/ClimatePolicy.js';
import { TRADE_CATALOG } from '../shared/trade-catalog/TradeCatalog.js';
import { isLoseMode } from '../config/loseMode.js';
import { TimeManager } from '../shared/time/TimeManager.js';

/**
 * The running game as the Rust server takes it (anoria-rs/): its city, journal and deliveries, what the month is played under and what the
 * player has chosen. The parity recordings (tests/parity/) read the game through the same functions.
 */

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
    staffing: getOrCreateEmploymentContext().getStaffingPlan(),
    loseMode: isLoseMode(),
  };
}

/** The settings a month is settled with, as the game finds them (`month_play::MonthSettings`). */
export async function readSettings() {
  const accounting = getOrCreateAccountingContext();
  const policy = await accounting.getPolicyRate();
  const housing = await accounting.housing.getSettings();
  return {
    housingTaxRate: await accounting.getHousingTaxRate(),
    // The share of each tax that is levied, in percent.
    taxCollection: await accounting.getTaxPercents(),
    depositRate: policy.savingsRate,
    salary: await accounting.getSalarySettings(),
    // The founders the hamlet pays: those who hold a public office.
    paidFounders: (await accounting.getAdministratorPayStatus()).paid,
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
    housingAidRate: await accounting.getHousingAidRate(),
    // What the city keeps aside to lend for the houses, and what the property company keeps of its profit.
    mortgageFund: housing.mortgageFund,
    ownerRetentionRate: housing.ownerRetentionRate,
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
  for (const offer of importOffers()) duties[offer.good] = await accounting.getCustomsDuty('anoria', 'import', offer.good, turn);
  const exportDuty = {};
  for (const want of exportWants()) exportDuty[want.good] = await accounting.getCustomsDuty('anoria', 'export', want.good, turn);
  return {
    vatRates: await rates.getVatRates(),
    importDuty: duties,
    exportDuty,
    corporateTaxRate: await accounting.getCorporateTaxRate(),
    policyRate: policy.setRate,
    reserveRatio: policy.setReserveRatio,
    defaultPolicyRate: policy.defaultRate,
    defaultReserveRatio: policy.defaultReserveRatio,
    founderPlan: getOrCreateEmploymentContext().getFounderPlan(),
    freeTime: getOrCreateEmploymentContext().getFreeTimePlan(),
    worldMarket: await new WorldMarketRepository().get(),
    worldHarvest: (await getOrCreateSupplyContext().getWorldClimateOfYear(TimeManager.getTimeInfo(turn).year)).harvestFactor,
    // The climates a new year is drawn after.
    climate: await readClimate('getClimateOfYear', turn),
    worldClimate: await readClimate('getWorldClimateOfYear', turn),
  };
}

/** The whole of the running game's hamlet, as the server opens it (`protocol.rs`, `open`). */
export async function readGame(turn) {
  const hamletId = requireActiveHamletId();
  const citizens = [...(await getOrCreateCitizenRegistry().forHamlet(hamletId)).values()].flat();
  return {
    hamletId,
    city: {
      config: { turn, daysPerMonth: TimeManager.DAYS_PER_MONTH, hamletId },
      buildings: await getOrCreateConstructionContext().listAllBuildingRows(),
      citizens,
    },
    transactions: await db.supplyTraceability.where('hamletId').equals(hamletId).sortBy('id'),
    entries: await db.journal.where('hamletId').equals(hamletId).sortBy('id'),
    conditions: await readConditions(turn),
    settings: await readSettings(),
    choices: await readChoices(turn),
    trade: await readTrade(),
    sites: await getOrCreateConstructionContext().listSites(),
  };
}
