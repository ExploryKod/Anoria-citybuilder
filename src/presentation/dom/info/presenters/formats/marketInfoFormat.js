/**
 * Market — pure format (split by thematic tabs).
 */

import { getBuildingDefinition } from '../../../../../shared/building-catalog/index.js';
import { html } from '../../../shell/safeHtml.js';
import { getResourceRoles, getResourceStockShape } from '../../../../../shared/building-catalog/resourceRoleQueries.js';
import { buildingName, goodIcon, goodLabel, scheduleLabel } from '../../../shell/CatalogVocabulary.js';
import { formatWorkplaceEmployeesPanel } from './workplaceEmployeesFormat.js';
import { staffingStatusLine } from './staffingReasonFormat.js';

/**
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 */
export function formatMarketLayoutHeader(vm) {
  const def = getBuildingDefinition(vm.buildingType);
  return {
    title: buildingName(vm.buildingType),
    meta: html`📍 (${vm.anchorX}, ${vm.anchorY}) · <span aria-label="${vm.buildingPop} habitants">${vm.buildingPop} hab.</span>`,
    accent: null,
  };
}

export function formatMarketLayoutOptions() {
  return { layout: 'centered', hubOverlayMode: null };
}

/** Every thing the market's catalog entries have it distribute: its diet, the goods it also stocks... */
const distributorEntries = (vm) => getResourceRoles(vm.buildingType).filter((entry) => entry.role === 'distributor');

/** The 'producer' role matching a distributor entry's own category — this building makes its own supply. */
const producerEntryFor = (vm, category) =>
  getResourceRoles(vm.buildingType).find((entry) => entry.role === 'producer' && entry.categories.includes(category));

/**
 * Overview — reference facts, one set per thing the market distributes: when it buys and which hub it
 * draws from now. Operational/supply-chain status (inactive, no farms nearby, no houses nearby) is a
 * Messages-tab complaint now — see messagesInfoFormat.js's personnelComplaint (staffing/road) and
 * marketSupplyComplaints (fermes/maisons). Repeating those here would just be the same fact said twice.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 * @returns {import('../../buildingInfoTypes.js').InfoKvPanelModel | null}
 */
export function formatMarketOverviewModel(vm) {
  const { supplyView, stocks } = vm;
  if (!supplyView || !Object.hasOwn(stocks || {}, getResourceStockShape().totalKey)) return null;

  const entries = distributorEntries(vm);
  // One line per thing it distributes, named by its icon and its short name: the goods themselves are on the Stocks tab.
  const rows = entries.flatMap((entry) => {
    const totalKey = entry.totalKey ?? entry.categories[0];
    if (!entry.hubLink) {
      // No hub leg at all (see buildingCatalog.js's `hubLink` doc): "buying" means nothing here — this
      // building makes its own supply (the water tank's water producer role) rather than restocking from one.
      const producer = producerEntryFor(vm, entry.categories[0]);
      return producer ? [{ label: `Produit sur place · ${goodLabel(totalKey)}`, value: scheduleLabel(producer.schedule) }] : [];
    }
    const link = (supplyView.hubLinks ?? []).find((candidate) => candidate.categories.join() === entry.categories.join());
    return [{
      label: `${goodIcon(totalKey)} ${goodLabel(totalKey)}`,
      value: link?.hubType ? buildingName(link.hubType) : 'Aucun fournisseur à portée',
      subtext: `Achats : ${scheduleLabel(entry.schedule)}`,
    }];
  });

  // What stands in the way of its purchases is on the Problèmes tab
  return { sections: [{ title: `État · ${buildingName(vm.buildingType)}`, rows }] };
}

/**
 * Staff tab.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 * @returns {import('../../buildingInfoTypes.js').InfoKvPanelModel | null}
 */
export function formatMarketStaffModel(vm) {
  return formatWorkplaceEmployeesPanel(vm.buildingRow, vm.employment, staffingStatusLine(vm), vm.wagePerWorker, vm.employerContributionRate, vm.supplyView ? vm.supplyView.absentWorkers : null);
}
