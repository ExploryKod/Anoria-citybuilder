/**
 * Nature — pure format.
 */

import { depositKindsOf } from '../../../../../shared/building-catalog/depositQueries.js';
import { buildingName, goodIcon, goodLabel, wildFoodCalendar } from '../../../shell/CatalogVocabulary.js';
import { html } from '../../../shell/safeHtml.js';

/**
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 */
export function formatNatureLayoutHeader(vm) {
  return {
    title: buildingName(vm.buildingType),
    meta: html`📍 (${vm.anchorX}, ${vm.anchorY})`,
    accent: null,
  };
}

export function formatNatureLayoutOptions() {
  return { layout: 'centered', hubOverlayMode: null };
}

/**
 * Ressource tab — for each kind of deposit the resource holds (the catalog says which), what is left of it over what it started with.
 * A kind it holds none of (a boulder with no gold) is not listed.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 * @returns {{ terrain: string, resources: Array<{ kind: string, emoji: string, label: string, remaining: number, consumed: number, total: number, calendar: string[] }> }} `calendar`: when a food that grows back is taken and comes back
 */
export function formatNatureResourceModel(vm) {
  const { buildingType, terrainLabel, buildingRow } = vm;
  // What is left is what the record of the piece holds. (Not the supply view's stock: it is the stock shape of the goods the supply chain moves, which a tree or
  // a rock does not have, so it reads 0 for everything and every deposit looked consumed.)
  if (!buildingRow?.stocks || !buildingRow?.maxStocks) {
    throw new Error(`[natureInfoFormat] the record of "${buildingType}" at (${vm.anchorX}, ${vm.anchorY}) has no stocks / maxStocks: it holds nothing to show`);
  }
  const remainingStocks = buildingRow.stocks;
  const totals = buildingRow.maxStocks;

  const resources = depositKindsOf(buildingType)
    .filter((kind) => (totals[kind] ?? 0) > 0)
    .map((kind) => {
      const total = totals[kind];
      const remaining = Math.min(total, Math.max(0, remainingStocks[kind] ?? 0));
      return { kind, emoji: goodIcon(kind), label: goodLabel(kind), remaining, consumed: total - remaining, total, calendar: wildFoodCalendar(kind) };
    });

  return { terrain: terrainLabel, resources };
}

/**
 * Collecteurs tab — what is needed to read the buildings that draw on this resource.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 * @returns {{ supply: object, buildingId: string } | null}
 */
export function formatNatureCollectorsModel(vm) {
  return vm.uniqueId ? { supply: vm.supply, buildingId: vm.uniqueId } : null;
}
