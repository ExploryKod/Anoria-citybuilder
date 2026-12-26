/**
 * Panneau administrateur — boot de toutes les sections (après sessionApi).
 */

import { initAdministratorPanel } from './AdministratorPanel.js';
import { initFinancesSection } from './finances/initFinancesSection.js';
import { initHealthSection } from './health/initHealthSection.js';
import { initWorkSection } from './work/initWorkSection.js';
import { initStorageSection } from './storage/initStorageSection.js';
import { initReportSection } from './report/initReportSection.js';
import { initArchivesSection } from './archives/initArchivesSection.js';
import { initCommerceSection } from './commerce/initCommerceSection.js';
import { initTaxesSection } from './taxes/initTaxesSection.js';
import { initCompanyAidSection } from './companyAid/initCompanyAidSection.js';
import { initHousingSection } from './housing/initHousingSection.js';
import { initMarketSection } from './market/initMarketSection.js';
import { initOwnershipSection } from './ownership/initOwnershipSection.js';
import { initCentralBankSection } from './centralBank/initCentralBankSection.js';
import { initCustomsSection } from './customs/initCustomsSection.js';
import { initServicesSection } from './services/initServicesSection.js';
import { initPricesSection } from './prices/initPricesSection.js';
import { initWagesSection } from './wages/initWagesSection.js';

/**
 * @param {object} deps
 * @param {object} deps.accounting
 * @param {object} deps.employment
 * @param {object} deps.housing
 * @param {object} deps.supply
 * @param {object} deps.construction
 * @param {object} [deps.trade]
 * @param {object} [deps.intelligence]
 * @param {object} [deps.popupManager]
 * @param {(name: string, instance: *) => void} [deps.registerAppService]
 * @param {(name: string, fn: Function) => void} [deps.registerAppFunction]
 * @param {(funds: number) => void} [deps.updateDisplayedFunds]
 * @param {() => number} [deps.getGameTime]
 */
export async function initAdminSections(deps) {
  initAdministratorPanel(deps);
  initFinancesSection(deps);
  initHealthSection(deps);
  initWorkSection(deps);
  initStorageSection(deps);
  initArchivesSection(deps);
  if (deps.trade && deps.employment) initReportSection(deps);
  if (deps.trade) initCommerceSection(deps);
  initTaxesSection(deps);
  initCompanyAidSection(deps);
  initHousingSection(deps);
  initCentralBankSection(deps);
  initOwnershipSection(deps);
  initMarketSection(deps);
  initCustomsSection(deps);
  if (deps.trade) initPricesSection(deps);
  if (deps.employment) initWagesSection(deps);
  initServicesSection(deps);
}
