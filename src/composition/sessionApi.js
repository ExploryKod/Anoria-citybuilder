/**
 * Session API — presentation-facing application surface (plan_use_case_wiring).
 *
 * Assembled in composition from BC contexts. Presentation receives this object;
 * it must not call getOrCreate*Context or composition/*Ops for covered flows.
 */

import { COMMERCIAL_ROUTE_FEE } from '../contexts/accounting/domain/catalogs/TreasuryCatalog.js';
import { developmentOf, economyOf, purchasingPowerOf } from './purchasingPower.js';
import { getSessionGameTime } from './sessionRuntime.js';
import { getOrCreateCitizenRegistry } from './citizenRegistry.js';
import { requireActiveHamletId } from '../core/persistence/hamlet/hamletSession.js';
import { TimeManager } from '../shared/time/TimeManager.js';
import { fiscalSliderBounds } from '../contexts/accounting/domain/catalogs/FiscalRateCatalog.js';
import { createEmptyCityLedgerYearLines } from '../contexts/accounting/domain/value-objects/CityLedgerYearLines.js';
import { loanInstallmentOf, loanScheduleOf } from '../contexts/accounting/domain/policies/LoanRatePolicy.js';
import { DEFAULT_LOAN_DURATION_MONTHS, LOAN_DURATION_GROUPS } from '../contexts/accounting/domain/catalogs/LoanDurationCatalog.js';
import { durationLabel } from '../shared/time/durationLabel.js';
import { isAtLeast } from '../contexts/accounting/domain/policies/SovereignRatingPolicy.js';
import { BANK_MINIMUM_GRADE, COMMERCIAL_MINIMUM_GRADE } from '../contexts/accounting/domain/catalogs/SovereignRatingCatalog.js';
import { getDaysPerMonth } from '../config/events.js';
import {
  INFO_JOURNAL_TYPE_LABELS,
  isInfoPseudoMovementType,
  labelForInfoJournalType,
} from '../contexts/accounting/domain/policies/LedgerInformativeTypePolicy.js';
import {
  OBJECTIVE_CATALOG,
  isObjectiveRequirementMet,
} from '../contexts/accounting/domain/catalogs/ObjectiveCatalog.js';
import { hasRoadAccessFromCount } from '../contexts/parcels/domain/value-objects/RoadAccess.js';
import {
  canPlaceBuildingAtTileWithSupplyRules,
} from './canPlaceBuildingAtTileWithSupplyRules.js';
import {
  hasResourceRole,
  getPlacementRequirements,
} from '../contexts/supply/domain/policies/ResourceRolePolicy.js';
import { getDevelopmentReading, getHudPopulationScopeSnapshot } from './hudPopulationAggregates.js';
import { isRoadBuildingType } from '../contexts/construction/domain/policies/FootprintAvailabilityPolicy.js';
import { listRoadPaintCells } from '../contexts/construction/domain/policies/RoadPaintPolicy.js';
import { isEmploymentWorkplaceType } from './employmentOps.js';

/**
 * @param {ReturnType<import('./createConstructionContext.js').createConstructionContext>} construction
 */
export function createConstructionSessionApi(construction) {
  return Object.freeze({
    placeBuildingAtTile: (params) => construction.placeBuildingAtTile(params),
    listSites: () => construction.listSites(),
    /** The real houses in the place of the tents, the property company and the loans (housingDesk.js). */
    housingDesk: construction.housingDesk,
    canWorkOnSite: (site) => construction.canWorkOnSite(site),
    stampSites: (city) => construction.stampSites(city),
    cancelSite: (params) => construction.cancelSite(params),
    listOpenSites: () => construction.listOpenSites(),
    setSitePriority: (params) => construction.setSitePriority(params),
    setSiteCompany: (params) => construction.setSiteCompany(params),
    foundCamp: (params) => construction.foundCamp(params),
    bulldozeBuildingAtTile: (params) => construction.bulldozeBuildingAtTile(params),
    placeBuildingRecord: (data) => construction.placeBuildingRecord(data),
    reclaimStaleBuildingRecordsForPlacement: (params) =>
      construction.reclaimStaleBuildingRecordsForPlacement(params),
    findBuildingAtTile: (params) => construction.findBuildingAtTile(params),
    getBuildingById: (instanceId) => construction.getBuildingById(instanceId),
    getBuildingField: (instanceId, key) => construction.getBuildingField(instanceId, key),
    updateBuildingFields: (instanceId, fields) =>
      construction.updateBuildingFields(instanceId, fields),
    incrementBuildingField: (params) => construction.incrementBuildingField(params),
    listAllBuildingRows: () => construction.listAllBuildingRows(),
    removeBuildingRecord: (instanceId) => construction.removeBuildingRecord(instanceId),
    bindSceneBuildingGrid: (ctx) => construction.bindSceneBuildingGrid(ctx),
    listSceneBuildingTypes: () => construction.listSceneBuildingTypes(),

    canPlaceBuildingAtTile: (params) => canPlaceBuildingAtTileWithSupplyRules(params),
    isRoadBuildingType: (buildingType) => isRoadBuildingType(buildingType),
    listRoadPaintCells: (...args) => listRoadPaintCells(...args),
  });
}

/**
 * @param {ReturnType<import('./createAccountingContext.js').createAccountingContext>} accounting
 * @param {{ getCityBuildingValuation: Function }} [cityAssets]
 */
export function createAccountingSessionApi(accounting, cityAssets = null) {
  return Object.freeze({
    getTreasuryBalance: () => accounting.getTreasuryBalance(),
    getTreasurySnapshot: () => accounting.getTreasurySnapshot(),
    getSpendableFunds: () => accounting.getSpendableFunds(),
    getFinancialHealth: () => accounting.getFinancialHealth(),
    getBudgetPulse: () => accounting.getBudgetPulse(),
    getHamletEconomy: () => accounting.getHamletEconomy(),
    getActiveLoans: () => accounting.getActiveLoans(),
    getGeneralLedger: (filters) => accounting.getGeneralLedger(filters),
    getCityLedgerYearComparison: (options) => accounting.getCityLedgerYearComparison(options),
    getCityStatements: (options) => accounting.getCityStatements(options),
    exportCityFinances: (options) => accounting.exportCityFinances(options),
    exportJournalJson: (filters) => accounting.exportJournalJson(filters),
    exportJournalPdf: () => accounting.exportJournalPdf(),

    getHousingAidRate: () => accounting.getHousingAidRate(),
    setHousingAidRate: (rate) => accounting.setHousingAidRate(rate),
    getHousingAffordability: () => accounting.getHousingAffordability(),
    getCityAidBoard: () => accounting.getCityAidBoard(),
    getHouseMaintenanceSubsidyRate: () => accounting.getHouseMaintenanceSubsidyRate(),
    setHouseMaintenanceSubsidyRate: (rate) => accounting.setHouseMaintenanceSubsidyRate(rate),
    getCompanyAid: () => accounting.getCompanyAid(),
    setCompanyAid: (policy) => accounting.setCompanyAid(policy),
    describeAidCompanies: () => accounting.describeAidCompanies(),
    injectCompanyAid: (params) => accounting.injectCompanyAid(params),
    listStakeBuyers: () => accounting.listStakeBuyers(),
    sellCityStake: (params) => accounting.sellCityStake(params),
    getCorporateTaxRate: () => accounting.getCorporateTaxRate(),
    setCorporateTaxRate: (rate) => accounting.setCorporateTaxRate(rate),
    getHousingTaxRate: () => accounting.getHousingTaxRate(),
    setHousingTaxRate: (amount) => accounting.setHousingTaxRate(amount),
    getSalarySettings: () => accounting.getSalarySettings(),
    getWageBoard: (marketRows) => accounting.getWageBoard(marketRows),
    getSocialSecurityBoard: () => accounting.getSocialSecurityBoard(),
    getCostOfLiving: () => accounting.getCostOfLiving(),
    getAdministratorPayStatus: () => accounting.getAdministratorPayStatus(),
    getRentalBoard: (ownerId) => accounting.getRentalBoard(ownerId),
    getRentControl: () => accounting.getRentControl(),
    setRentControlEnabled: (enabled) => accounting.setRentControlEnabled(enabled),
    getRentQuote: () => accounting.getRentQuote(),
    businessAccountOf: (enterpriseId) => accounting.businessAccountOf(enterpriseId),
    businessAccountOfHouse: (houseId, activity) => accounting.businessAccountOfHouse(houseId, activity),
    getTaxCollection: () => accounting.getTaxCollection(),
    getSocialRates: () => accounting.getSocialRates(),
    revalueMinimumWage: () => accounting.revalueMinimumWage(),
    getWagePerWorkerOf: (buildingType) => accounting.getWagePerWorkerOf(buildingType),
    getWagesByTrade: (buildingType) => accounting.getWagesByTrade(buildingType),
    setSalarySettings: (partial) => accounting.setSalarySettings(partial),
    getInsuranceLaw: () => accounting.getInsuranceLaw(),
    setInsuranceMandatory: (mandatory) => accounting.setInsuranceMandatory(mandatory),
    getPolicyRate: () => accounting.getPolicyRate(),
    getCentralBankType: () => accounting.getCentralBankType(),
    setPolicyRate: (rate) => accounting.setPolicyRate(rate),
    setReserveRatio: (ratio) => accounting.setReserveRatio(ratio),
    getLoanTerms: (params) => accounting.getLoanTerms(params),
    listExternalLenders: (params) => accounting.listExternalLenders(params),
    coverBankShortfall: (params) => accounting.coverBankShortfall(params),
    getBankSolvency: () => accounting.getBankSolvency(),
    getCentralBankBooks: () => accounting.getCentralBankBooks(),
    recapitaliseBank: () => accounting.recapitaliseBank(),
    getBenefactorGift: () => accounting.getBenefactorGift(),
    getCityBorrowing: () => accounting.getCityBorrowing(),
    getBankHelpFigures: () => accounting.getBankHelpFigures(),
    getTradeBalance: (options) => accounting.getTradeBalance(options),
    getOwnershipRegister: () => accounting.getOwnershipRegister(),
    answerBenefactorGift: (params) => accounting.answerBenefactorGift(params),
    getSicknessCover: () => accounting.getSicknessCover(),
    setSicknessCover: (cover) => accounting.setSicknessCover(cover),
    ensureHamletFiscalRates: (hamletId) => accounting.ensureHamletFiscalRates(hamletId),
    ensureFederalMonetaryPolicy: () => accounting.ensureFederalMonetaryPolicy(),

    ensureCustomsDuties: () => accounting.ensureCustomsDuties(),
    getServiceSubsidies: () => accounting.getServiceSubsidies(),
    setServiceSubsidy: (service, percent) => accounting.setServiceSubsidy(service, percent),
    getVatSettings: () => accounting.getVatSettings(),
    getProducerRevenues: (year, monthIndex) => accounting.getProducerRevenues(year, monthIndex),
    getBuildingAccountBalance: (buildingId, accountKind) => accounting.getBuildingAccountBalance(buildingId, accountKind),
    getBuildingAccountTrace: (buildingId) => accounting.getBuildingAccountTrace(buildingId),
    getBuildingFinance: (buildingId, accountKind, view) => accounting.getBuildingFinance(buildingId, accountKind, view),
    getBuildingBalanceSheet: (buildingId, accountKind) => accounting.getBuildingBalanceSheet(buildingId, accountKind),
    getBuildingLedger: (buildingId, accountKind) => accounting.getBuildingLedger(buildingId, accountKind),
    getInsolvency: (buildingId) => accounting.getInsolvency(buildingId),
    listLiquidationThreats: () => accounting.listLiquidationThreats(),
    listCompanyDebts: () => accounting.listCompanyDebts(),
    exportBuildingAccountJson: (buildingId, accountKind) => accounting.exportBuildingAccountJson(buildingId, accountKind),
    getHouseResidents: (houseId) => accounting.getHouseResidents(houseId),
    hasBuildingAccount: (buildingType) => accounting.hasBuildingAccount(buildingType),
    findBankBuildingId: () => accounting.findBankBuildingId(),
    isBankStaffed: (bankId) => accounting.isBankStaffed(bankId),
    getHouseholdDepositBalance: (houseId, bankId) => accounting.getHouseholdDepositBalance(houseId, bankId),
    recordHouseholdDeposit: (params) => accounting.recordHouseholdDeposit(params),
    recordHouseholdWithdrawal: (params) => accounting.recordHouseholdWithdrawal(params),
    /** The range of every fiscal slider (see fiscalSliderBounds). */
    getFiscalSliderBounds: () => fiscalSliderBounds(),
    setVatUniform: (uniform) => accounting.setVatUniform(uniform),
    setVatGeneralRate: (percent) => accounting.setVatGeneralRate(percent),
    setVatCategoryRate: (category, percent) => accounting.setVatCategoryRate(category, percent),
    setVatExempt: (item, exempt) => accounting.setVatExempt(item, exempt),
    getCustomsDuty: (authority, flow, good, turn) => accounting.getCustomsDuty(authority, flow, good, turn),
    setCustomsDuty: (flow, good, rate) => accounting.setCustomsDuty(flow, good, rate),
    listCustomsDuties: () => accounting.listCustomsDuties(),

    getCommercialRouteFee: () => COMMERCIAL_ROUTE_FEE,
    recordCommercialRouteFee: (...args) => accounting.recordCommercialRouteFee(...args),
    settleContribution: (params) => accounting.settleContribution(params),
    canAfford: (amount) => accounting.canAfford(amount),
    recordLoanCapital: (...args) => accounting.recordLoanCapital(...args),
    recordLoanInterest: (...args) => accounting.recordLoanInterest(...args),
    recordLoanRepayment: (...args) => accounting.recordLoanRepayment(...args),
    recordInfoLoanInstallment: (params) => accounting.recordInfoLoanInstallmentFromGame(params),
    recordLoanInterestDue: (...args) => accounting.recordLoanInterestDue(...args),
    recordLoanArrearsInterest: (...args) => accounting.recordLoanArrearsInterest(...args),

    createEmptyCityLedgerYearLines: (...args) => createEmptyCityLedgerYearLines(...args),
    loanInstallmentOf: (loan) => loanInstallmentOf(loan),
    loanScheduleOf: (loan) => loanScheduleOf(loan),
    /** Whether a rating is as good as a lender's minimum. */
    isRatingAtLeast: (grade, minimum) => isAtLeast(grade, minimum),
    /** The worst rating the city's bank still lends at, per type of its loans (a partner city names its own, see listExternalLenders). */
    getLoanMinimumGrades: () => ({ bank: BANK_MINIMUM_GRADE, commercial: COMMERCIAL_MINIMUM_GRADE }),
    /** The durations the loans form proposes, in turns of the game's calendar. */
    getLoanDurations: () => {
      const daysPerMonth = getDaysPerMonth();
      return LOAN_DURATION_GROUPS.map((group) => ({
        label: group.label,
        options: group.months.map((months) => ({
          turns: months * daysPerMonth,
          label: durationLabel(months * daysPerMonth, daysPerMonth),
          preferred: months === DEFAULT_LOAN_DURATION_MONTHS,
        })),
      }));
    },

    INFO_JOURNAL_TYPE_LABELS,
    isInfoPseudoMovementType: (...args) => isInfoPseudoMovementType(...args),
    labelForInfoJournalType: (...args) => labelForInfoJournalType(...args),

    OBJECTIVE_CATALOG,
    isObjectiveRequirementMet: (...args) => isObjectiveRequirementMet(...args),
    getObjectivesStore: () => ({
      recordObjectiveFailure: (data) => accounting.recordObjectiveFailure(data),
      recordObjectiveSuccess: (data) => accounting.recordObjectiveSuccess(data),
      getAllFailures: () => accounting.getAllObjectiveFailures(),
      getFailuresForObjective: (id) => accounting.getObjectiveFailuresForObjective(id),
    }),

    getCityBuildingValuation: () => {
      if (!cityAssets?.getCityBuildingValuation) {
        return Promise.reject(new Error('sessionApi.accounting: cityAssets not wired'));
      }
      return cityAssets.getCityBuildingValuation();
    },
  });
}

/** The calendar now: the month the services' coverage flags are read against. */
const gameTimeInfo = () => TimeManager.getTimeInfo(getSessionGameTime());

/**
 * @param {ReturnType<import('./createSupplyContext.js').createSupplyContext>} supply
 */
export function createSupplySessionApi(supply) {
  return Object.freeze({
    getClimateOfYear: (year) => supply.getClimateOfYear(year),
    describeScarcity: () => supply.describeScarcity(),
    /** The food the hamlet holds now, in meals, against the people it has to feed. */
    describeFoodAtHand: () => supply.describeFoodAtHand(),
    describeHouseMeals: (houseId) => supply.describeHouseMeals(houseId),
    listHubSupplyViews: () => supply.listHubSupplyViews(),
    listSupplyMapBuildings: () => supply.listSupplyMapBuildings(),
    listSupplyStockSnapshots: () => supply.listSupplyStockSnapshots(),
    listNatureResources: () => supply.listNatureResources(),
    listCommercializableWindmills: async () => {
      const windmills = await supply.listHubSupplyViews();
      return windmills.filter((w) => w.isActive && w.commercializeEnabled);
    },
    updateSupplyBuildingFields: (id, fields) => supply.updateSupplyBuildingFields(id, fields),
    getSupplyBuildingRow: (id) => supply.getSupplyBuildingRow(id),
    getAllSupplyTraceabilityTransactions: (hamletId = null) =>
      supply.getAllSupplyTraceabilityTransactions(hamletId),
    recordBuildingEvent: (params) => supply.recordBuildingEvent(params),
    describeSupplyBalance: () => supply.describeSupplyBalance(),
    getHubStorageInfoView: (hubKind, buildingRow, options = {}) =>
      supply.getHubStorageInfoView(hubKind, buildingRow, options),
    cycleHubOrderMode: (buildingId, lineId) => supply.cycleHubOrderMode(buildingId, lineId),
    adjustHubOrderCeiling: (buildingId, lineId, steps) => supply.adjustHubOrderCeiling(buildingId, lineId, steps),
    setHubStoragePriority: (buildingId, lineIds) => supply.setHubStoragePriority(buildingId, lineIds),
    quoteHubTransfer: (buildingId, move) => supply.quoteHubTransfer(buildingId, move),
    sendHubSurplus: (buildingId, lineId, choices) => supply.sendHubSurplus(buildingId, lineId, choices),
    stopHubTransfers: (buildingId, good) => supply.stopHubTransfers(buildingId, good),
    getClientPriorityBoardForBuilding: (buildingId) => supply.getClientPriorityBoardForBuilding(buildingId),
    saveClientPriorityForBuilding: (buildingId, category, value) => supply.saveClientPriorityForBuilding(buildingId, category, value),
    resetClientPriorityForBuilding: (buildingId, category) => supply.resetClientPriorityForBuilding(buildingId, category),
    setClientsOnlyForBuilding: (buildingId, category, scope) => supply.setClientsOnlyForBuilding(buildingId, category, scope),
    hasResourceRole: (buildingType, role, category) => hasResourceRole(buildingType, role, category),
    getPlacementRequirements: (buildingType) => getPlacementRequirements(buildingType),
  });
}

/**
 * @param {ReturnType<import('./createEmploymentContext.js').createEmploymentContext>} employment
 */
export function createEmploymentSessionApi(employment) {
  return Object.freeze({
    getStaffingBoard: () => employment.getStaffingBoard(),
    getFoundersByPost: () => employment.getFoundersByPost(),
    getStaffingRule: (buildingType) => employment.getStaffingRule(buildingType),
    getStaffingTab: (buildingType) => employment.getStaffingTab(buildingType),
    getStaffingChoices: () => employment.getStaffingChoices(),
    changeStaffingRule: (buildingType, change) => employment.changeStaffingRule(buildingType, change),
    applyStaffingPlan: () => employment.applyStaffingPlan(),
    getSectorName: (sector) => employment.getSectorName(sector),
    getStaffingGroups: (buildingType) => employment.getStaffingGroups(buildingType),
    getCityEmploymentSummary: () => employment.getCityEmploymentSummary(),
    getLabourMarket: () => employment.getLabourMarket(),
    /** Whether a building of this type takes workers (a house, a road or a building with no worker need does not). */
    isWorkplaceType: (buildingType) => isEmploymentWorkplaceType(buildingType),
  });
}

/**
 * @param {ReturnType<import('./createHousingContext.js').createHousingContext>} housing
 */
export function createHousingSessionApi(housing) {
  return Object.freeze({
    getCityTotalPopulation: async () => {
      const { totalPop } = await housing.getCityPopulationSummary();
      return totalPop;
    },
    getCityPopulationSummary: () => housing.getCityPopulationSummary(),
    /** The hamlet's average health over its citizens, how many they are, how many are sick and its environment (null while nobody lives there). */
    getCityHealth: (params) => housing.getCityHealth(params),
    /** The hamlet's prestige with the figure of each factor, how its settlers live, who is about to come. */
    describePrestige: (params) => housing.describePrestige(params),
    /** Every citizen of the active hamlet, house by house in their stable order (what a city export carries). */
    listCitizens: async () => [...(await getOrCreateCitizenRegistry().forHamlet(requireActiveHamletId())).values()].flat(),
    /** How many inhabitants of the active hamlet go hungry, for which of the two causes (disette: they cannot pay; pénurie: nothing to buy), and their last day of meals. */
    getHunger: async () => {
      const snapshot = await getHudPopulationScopeSnapshot('active');
      return { famished: snapshot.famishedPopulation, disette: snapshot.disettePopulation, penurie: snapshot.penuriePopulation, atRisk: snapshot.hungerRisk, meals: snapshot.meals };
    },
  });
}

/**
 * @param {ReturnType<import('./createParcelsContext.js').createParcelsContext>} [_parcels]
 */
export function createParcelsSessionApi(_parcels = null) {
  return Object.freeze({
    hasRoadAccessFromCount: (...args) => hasRoadAccessFromCount(...args),
  });
}

/**
 * @param {{
 *   construction: object,
 *   accounting?: object,
 *   cityAssets?: object,
 *   supply?: object,
 *   employment?: object,
 *   housing?: object,
 *   parcels?: object,
 *   intelligence?: object,
 *   gameplay?: object,
 * }} contexts
 */
export function assembleSessionApi({
  construction,
  accounting = null,
  cityAssets = null,
  supply = null,
  employment = null,
  housing = null,
  parcels = null,
  intelligence = null,
  gameplay = null,
}) {
  const api = {
    construction: createConstructionSessionApi(construction),
  };
  if (accounting) {
    api.accounting = createAccountingSessionApi(accounting, cityAssets);
  }
  if (supply) {
    api.supply = createSupplySessionApi(supply);
    if (accounting) {
      // The purchasing power of the houses reads two contexts: what they earn and pay (the journal) and what their needs cost (the markets).
      api.supply = Object.freeze({
        ...api.supply,
        describeEconomy: async () => {
          const [economy, baskets, reading] = await Promise.all([accounting.getHamletEconomy(), supply.describeResidentBasket(), getDevelopmentReading()]);
          const joined = economyOf({ economy, baskets });
          return { ...joined, development: developmentOf({ economy: joined, reading, periodKey: gameTimeInfo().monthNumber }) };
        },
        describePurchasingPower: async () => {
          const [budgets, baskets] = await Promise.all([accounting.getHouseholdBudgets(), supply.describeResidentBasket()]);
          return { ready: budgets.ready, year: budgets.year, months: budgets.months, kinds: purchasingPowerOf({ households: budgets.households, baskets }) };
        },
      });
    }
  }
  if (employment) {
    api.employment = createEmploymentSessionApi(employment);
  }
  if (housing) {
    api.housing = createHousingSessionApi(housing);
  }
  if (parcels) {
    api.parcels = createParcelsSessionApi(parcels);
  }
  if (intelligence) {
    api.intelligence = Object.freeze({
      listIncomingNews: () => intelligence.listIncomingNews(),
      listArchivedNews: () => intelligence.listArchivedNews(),
      archiveNewsItem: (params) => intelligence.archiveNewsItem(params),
      deleteNewsItem: (params) => intelligence.deleteNewsItem(params),
      hideNewsItem: (params) => intelligence.hideNewsItem(params),
      generateMonthlyCityNews: (params) => intelligence.generateMonthlyCityNews(params),
      generateMonthlyNews: (params) => intelligence.generateMonthlyNews(params),
      announceMilestone: (params) => intelligence.announceMilestone(params),
      payForNewsItem: (params) => intelligence.payForNewsItem(params),
      canAffordContribution: (amount) => intelligence.canAffordContribution(amount),
    });
  }
  if (gameplay) {
    api.gameplay = Object.freeze({
      // Gives the player the tutorial's next instruction when the city has reached it: `{ news, toasts }`, the dépêche written (or null) and the
      // toasts to show without blocking (see AdvanceTutorial.js).
      advanceTutorial: () => gameplay.advanceTutorial.execute(),
      // The player liquidates the insolvent bank: demolished with its books closed, its depositors repaid (the city guarantees the rest).
      liquidateBank: () => gameplay.liquidateBank(),
    });
  }
  return Object.freeze(api);
}
