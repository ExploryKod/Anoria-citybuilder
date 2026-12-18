/**
 * The catalogs the simulation reads, as one versioned JSON document the Rust core will load (docs/perf.language.plan.md §4). The catalogs stay written in JavaScript:
 * this only serializes their data. A module's exported functions are rules, not data, and are left out; a value JSON cannot carry throws, naming its path.
 */
import * as buildings from '../../src/shared/building-catalog/buildingCatalog.js';
import * as bank from '../../src/contexts/accounting/domain/catalogs/BankCatalog.js';
import * as benefactorGift from '../../src/contexts/accounting/domain/catalogs/BenefactorGiftCatalog.js';
import * as companyAid from '../../src/contexts/accounting/domain/catalogs/CompanyAidCatalog.js';
import * as depreciation from '../../src/contexts/accounting/domain/catalogs/DepreciationCatalog.js';
import * as externalLenders from '../../src/contexts/accounting/domain/catalogs/ExternalLenderCatalog.js';
import * as fiscalRates from '../../src/contexts/accounting/domain/catalogs/FiscalRateCatalog.js';
import * as labourMarket from '../../src/contexts/accounting/domain/catalogs/LabourMarketCatalog.js';
import * as objectives from '../../src/contexts/accounting/domain/catalogs/ObjectiveCatalog.js';
import * as payables from '../../src/contexts/accounting/domain/catalogs/PayableCatalog.js';
import * as producerCharges from '../../src/contexts/accounting/domain/catalogs/ProducerChargeCatalog.js';
import * as publicDebt from '../../src/contexts/accounting/domain/catalogs/PublicDebtCatalog.js';
import * as treasury from '../../src/contexts/accounting/domain/catalogs/TreasuryCatalog.js';
import * as employmentSectors from '../../src/contexts/employment/domain/catalogs/EmploymentSectorCatalog.js';
import * as disasters from '../../src/contexts/gameplay/domain/catalogs/DisasterEventCatalog.js';
import * as worldCities from '../../src/contexts/geography/domain/catalogs/WorldCityCatalog.js';
import * as demographics from '../../src/contexts/housing/domain/catalogs/CitizenDemographicsCatalog.js';
import * as insurance from '../../src/shared/accounting-catalog/InsuranceCatalog.js';
import * as legalForms from '../../src/shared/accounting-catalog/LegalFormCatalog.js';
import * as pcgJournal from '../../src/shared/accounting-catalog/PcgJournalCatalog.js';
import * as sicknessCover from '../../src/shared/accounting-catalog/SicknessCoverCatalog.js';
import * as socialFunds from '../../src/shared/accounting-catalog/SocialFundsCatalog.js';
import * as stateArrears from '../../src/shared/accounting-catalog/StateArrearsCatalog.js';
import * as climate from '../../src/shared/climate/ClimateCatalog.js';
import * as hamlets from '../../src/shared/hamlet-catalog/hamletCatalog.js';
import * as landUses from '../../src/shared/land-catalog/LandUseCatalog.js';
import * as citizens from '../../src/shared/population/CitizenCatalog.js';
import * as citizenStatuses from '../../src/shared/population/CitizenStatusCatalog.js';
import * as departureCauses from '../../src/shared/population/DepartureCauseCatalog.js';
import * as development from '../../src/shared/population/DevelopmentCatalog.js';
import * as healthFactors from '../../src/shared/population/HealthFactorCatalog.js';
import * as hungerCauses from '../../src/shared/population/HungerCauseCatalog.js';
import * as skills from '../../src/shared/population/skillCatalog.js';
import * as socialCategories from '../../src/shared/population/socialCategoryCatalog.js';
import * as collectionRefusals from '../../src/shared/resource-catalog/CollectionRefusalCatalog.js';
import * as resourceCategories from '../../src/shared/resource-catalog/ResourceCategoryCatalog.js';
import * as scarcity from '../../src/shared/resource-catalog/ScarcityCatalog.js';
import * as valueChain from '../../src/shared/resource-catalog/ValueChainCatalog.js';
import * as vatCategories from '../../src/shared/resource-catalog/VatCategoryCatalog.js';
import * as solidity from '../../src/shared/solidity/SolidityCatalog.js';
import * as terrain from '../../src/shared/terrain-catalog/terrainCatalog.js';
import * as trade from '../../src/shared/trade-catalog/TradeCatalog.js';

/** Raised when the shape of the document changes, so that a reader refuses a document it was not written for. */
export const CATALOG_EXPORT_VERSION = 1;

export const CATALOG_MODULES = Object.freeze({
  buildings, bank, benefactorGift, companyAid, depreciation, externalLenders, fiscalRates, labourMarket, objectives, payables, producerCharges, publicDebt, treasury,
  employmentSectors, disasters, worldCities, demographics, insurance, legalForms, pcgJournal, sicknessCover, socialFunds, stateArrears, climate, hamlets, landUses, citizens,
  citizenStatuses, departureCauses, development, healthFactors, hungerCauses, skills, socialCategories, collectionRefusals, resourceCategories, scarcity, valueChain,
  vatCategories, solidity, terrain, trade,
});

/**
 * A catalog value as JSON can carry it: a Set as an array, an unbounded figure as the string "Infinity". Anything else JSON would drop or turn into null throws.
 * @param {unknown} value
 * @param {string} path
 * @returns {unknown}
 */
export function toJsonValue(value, path) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return value;
    if (value === Infinity) return 'Infinity';
    throw new Error(`[catalog-export] ${path} is ${value}`);
  }
  if (Array.isArray(value)) return value.map((item, index) => toJsonValue(item, `${path}[${index}]`));
  if (value instanceof Set) return toJsonValue([...value], path);
  const prototype = typeof value === 'object' ? Object.getPrototypeOf(value) : undefined;
  if (prototype !== Object.prototype && prototype !== null) throw new Error(`[catalog-export] ${path} is a ${value?.constructor?.name ?? typeof value}, which JSON cannot carry`);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toJsonValue(item, `${path}.${key}`)]));
}

/** @returns {{ version: number, catalogs: Record<string, Record<string, unknown>> }} */
export function buildCatalogExport() {
  const catalogs = {};
  for (const [name, module] of Object.entries(CATALOG_MODULES)) {
    const data = Object.entries(module).filter(([, value]) => typeof value !== 'function');
    if (data.length === 0) throw new Error(`[catalog-export] the catalog "${name}" exports no data`);
    catalogs[name] = Object.fromEntries(data.map(([key, value]) => [key, toJsonValue(value, `${name}.${key}`)]));
  }
  return { version: CATALOG_EXPORT_VERSION, catalogs };
}
