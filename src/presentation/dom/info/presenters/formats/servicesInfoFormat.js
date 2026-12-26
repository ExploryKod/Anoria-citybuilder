/**
 * Services tab — pure format (VM → display model).
 *
 * Two lists in the model; the view shows them as ONE row, all of it needs of the house (see servicesInfoView.js):
 *  - `items`: the facts the house also depends on (Marché reach, Entrepôt (activité)) — only a house has them; a farm or
 *    a workshop has none, and its Services tab is then left out (see `hasServicesToShow` in servicesInfoView.js). The road is not one of them: the
 *    building's sprite and, for a workplace, its Problèmes tab say it.
 *  - `evolutionRequirements`: every requirement the house's CURRENT/NEXT tier declares (road,
 *    population, food, goods variety, a named service's coverage or demand), each read as a plain
 *    met/unmet fact — never a number, even where the underlying figure is one (population, food). The
 *    number already lives elsewhere (the panel header, the Ressources tab); this section only answers
 *    "does it count toward evolving".
 */

import { residentialGroupForType } from '../../../shell/ResidentialGroupLabels.js';
import { describeRelevantServiceCoverage } from '../../../../../composition/housingCatalog.js';
import { getServiceCategoryDisplay } from './serviceCategoryPresentation.js';
import {
  getCycleRecipeEntries,
  getSuppliedCategories,
} from '../../../../../shared/building-catalog/resourceRoleQueries.js';
import { formatEuro } from '../../../../../contexts/accounting/presentation/formatMoney.js';
import { nextRentalValueOf, rentalValueOf } from '../../../../../shared/population/rentalValue.js';
import { monthNumberOf } from '../../../../../shared/time/TimeCalendar.js';
import { goodIcon, goodLabel, namesOfBuildings } from '../../../shell/CatalogVocabulary.js';

/** What the evolution changes for the residents: the rental value, so the rent and the housing tax (docs/gameplay/RENTAL_VALUE_AND_HOUSING_TAX.md). */
function rentalValueNote({ buildingType, houseLevel }) {
  const next = nextRentalValueOf(buildingType, houseLevel);
  const later = next === null ? '' : `, ${formatEuro(next)} au niveau ${houseLevel + 1}`;
  return `Valeur locative : ${formatEuro(rentalValueOf(buildingType, houseLevel))} par an${later}. Le loyer et la taxe d’habitation la suivent.`;
}

function isResidentialHouse(buildingType) {
  return typeof buildingType === 'string' && buildingType.includes('House');
}

/**
 * Icon + label for an evolution requirement. Named services (serviceCoverage/serviceDemandMet) read the
 * same presentation the Ressources tab's Services group and the old Services-tab chips always used.
 * `demandMet`/`goodsVariety` have no `category` of their own (they are always about the house's diet/goods
 * needs by design — see HouseTierRequirementPolicy.js's scope note) so they read the catalog's own
 * 'food'/'goods' presentation instead. An unrecognized kind is a catalog defect, not a "show something
 * anyway" case — it throws, naming the kind, so the gap is obvious instead of silently blank.
 * @param {{ kind: string, category?: string }} requirement
 */
function evolutionRequirementDisplay(requirement) {
  if (requirement.kind === 'serviceCoverage' || requirement.kind === 'serviceDemandMet') {
    return getServiceCategoryDisplay(requirement.category);
  }
  if (requirement.kind === 'roadAccess') return { emoji: '🛣️', label: 'Route' };
  if (requirement.kind === 'realHouse') return { emoji: '🏠', label: 'Une vraie maison' };
  if (requirement.kind === 'population') return { emoji: '👥', label: 'Population' };
  if (requirement.kind === 'demandMet') return { emoji: goodIcon('food'), label: goodLabel('food') };
  if (requirement.kind === 'goodsVariety') return { emoji: goodIcon('goods'), label: goodLabel('goods') };
  if (requirement.kind === 'activityAccess') return { emoji: '📦', label: 'Entrepôt (activité)' };
  throw new Error(`[servicesInfoFormat] unknown tier requirement kind "${requirement.kind}" has no display`);
}

/**
 * One evolution-requirement chip: met or not, nothing in between, nothing numeric.
 * @param {{ kind: string, category?: string, met: boolean }} requirement
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 */
function evolutionRequirementItem(requirement, vm) {
  const { emoji, label } = evolutionRequirementDisplay(requirement);
  if (requirement.kind === 'serviceCoverage' || requirement.kind === 'serviceDemandMet') {
    // A service the house could not pay for this month is cut off, not absent: the chip says which it is.
    const cutOff = vm.buildingRow?.serviceCutOff;
    const insolvable = !requirement.met && vm.periodKey != null && cutOff && monthNumberOf(cutOff) === vm.periodKey && cutOff.categories.includes(requirement.category);
    const reason = insolvable ? 'insolvable' : 'inexistant';
    return {
      emoji,
      label,
      value: requirement.met ? '✓' : reason,
      status: requirement.met ? 'ok' : 'off',
      ariaLabel: requirement.met ? `${label} à portée` : `${label} non servi : ${reason}`,
    };
  }
  return {
    emoji,
    label,
    value: requirement.met ? '✓' : null,
    status: requirement.met ? 'ok' : 'off',
    ariaLabel: requirement.met ? `${label} : besoin couvert` : `${label} : besoin non couvert`,
  };
}

/**
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 * @returns {{
 *   items: ReadonlyArray<{ emoji: string, label: string, value: string | null, status: 'ok' | 'off', ariaLabel: string }>,
 *   evolutionRequirements: ReadonlyArray<{ emoji: string, label: string, value: string | null, status: 'ok' | 'off', ariaLabel: string }>,
 * }}
 */
export function formatServicesModel(vm) {
  // No Route chip: a road that is missing already shows on the building (its sprite) and, for a workplace, in its Problèmes tab.
  /** @type {Array<{
   *   emoji: string,
   *   label: string,
   *   value: string | null,
   *   status: 'ok' | 'off',
   *   ariaLabel: string,
   * }>} */
  const items = [];

  const evolutionRequirements = [];
  let note = null;

  if (isResidentialHouse(vm.buildingType)) {
    const hasMarket = vm.supplyView?.marketTooFar !== true;
    // What feeds the house, named as the catalog names those buildings.
    const suppliers = namesOfBuildings('distributor', getSuppliedCategories()).join('/');
    items.push({
      emoji: '🏪',
      label: suppliers,
      value: hasMarket ? '✓' : null,
      status: hasMarket ? 'ok' : 'off',
      ariaLabel: hasMarket ? `${suppliers} à portée` : `${suppliers} hors de portée`,
    });

    // Whether this house's OWN business (its `cycle` recipes, see the Activité tab) can even reach a hub for
    // its raw material — a house with no business of its own (getCycleRecipeEntries empty) gets no chip at
    // all, nothing to say. `activitySupplyGaps` only carries 'no-hub' (reachability) and 'no-supplier'
    // (nothing feeds a reachable hub); only the first one is what "access to the warehouse" means here — the
    // second is a business problem, not an access one, and is said in the Activité tab instead.
    if (getCycleRecipeEntries(vm.buildingType).length > 0) {
      const hasHubAccess = !(vm.activitySupplyGaps ?? []).some((gap) => gap.status === 'no-hub');
      items.push({
        emoji: '📦',
        label: 'Entrepôt (activité)',
        value: hasHubAccess ? '✓' : null,
        status: hasHubAccess ? 'ok' : 'off',
        ariaLabel: hasHubAccess
          ? 'Entrepôt accessible pour son activité'
          : "Aucun entrepôt accessible : pas d'activité possible",
      });
    }

    // Every requirement the house's CURRENT/NEXT tier declares (road excluded — see
    // HouseLevelPolicy.relevantServiceCoverageRequirements) — a tier-1 house shows its food, its water and its
    // dispensary; once it reaches tier 2, goods, fire, a warehouse and energy join them, and so on.
    const residentialGroup = residentialGroupForType(vm.buildingType);
    note = rentalValueNote(vm);
    const coverage = describeRelevantServiceCoverage({
      level: vm.houseLevel,
      residentialGroup,
      pop: vm.buildingPop,
      servedFlags: vm.servedFlags,
      lastConsumption: vm.lastConsumption,
      outcomes: vm.outcomes,
      activityAccess: vm.activityAccess,
      periodKey: vm.periodKey,
    });
    for (const requirement of coverage) {
      evolutionRequirements.push(evolutionRequirementItem(requirement, vm));
    }
  }

  return { items, evolutionRequirements, note };
}