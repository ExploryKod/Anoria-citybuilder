import { wildFoodOf } from '../../../shared/resource-catalog/WildFoodCatalog.js';
import { buildingCatalog, getBuildingDefinition } from '../../../shared/building-catalog/index.js';
import { GROWTH_MONTHS, harvestMonthOf } from '../../../shared/building-catalog/openPosts.js';
import { getResourceRoles, typesHoldingRole } from '../../../shared/building-catalog/resourceRoleQueries.js';
import { BUILDING_KIND_HOUSE, resolveBuildingKind } from '../../../shared/building-identity/BuildingKind.js';
import { companiesOf, companyNameOf } from '../../../shared/building-catalog/buildingCompanies.js';
import { BUILDING_ASSETS } from '../../three/assets/buildingAssets.js';
import {
  getResourceCategoryPresentation,
  hasResourceCategoryPresentation,
} from '../../../composition/supplyCatalog.js';
import { displayMonthByIndex, toDisplayMonth, toDisplaySeason } from '../../../composition/supplyTimeLabels.js';

/**
 * The words the player reads that the catalog decides: a building's name, a good's name and unit, a
 * social category's name, a month or season a schedule names. Every text of the interface that speaks of
 * one of these takes it from here, so a change in the catalog changes the wording everywhere — nothing is
 * spelled out by hand.
 *
 * A term the catalog does not declare is shown as "…" and warned about once (`[vocabulary] …`), never
 * replaced by a made-up word: what still needs a catalog entry, or a text still written by hand, stands
 * out on screen and in the console (`pnpm console:tag vocabulary`).
 */

/** What stands for a term the catalog does not give. */
export const UNRESOLVED_TERM = '…';

const warned = new Set();

/**
 * @param {string} what The kind of term (e.g. 'building name').
 * @param {unknown} id What it was asked for.
 * @returns {string} UNRESOLVED_TERM, after a one-time warning.
 */
export function unresolvedTerm(what, id) {
  const key = `${what}:${id}`;
  if (!warned.has(key)) {
    warned.add(key);
    // A missing id (null, undefined) is a caller's defect, not a catalog gap: say which caller.
    const caller = id == null ? `\n${new Error('caller').stack}` : '';
    console.warn(`[vocabulary] no ${what} declared in the catalog for "${id}" — shown as "${UNRESOLVED_TERM}"${caller}`);
  }
  return UNRESOLVED_TERM;
}

/** @param {string} type A building id. @returns {string} Its `displayName`, e.g. "Moulin". */
export function buildingName(type) {
  return getBuildingDefinition(type)?.displayName ?? unresolvedTerm('building name', type);
}

/**
 * The name of a building that stands: its type's, except a building that is one company of a catalog list (the insurance building), which is named after its
 * company so the player tells two of them apart. A row without its company is a defect and throws.
 * @param {string} type A building id.
 * @param {{ companyId?: string | null } | null | undefined} row The building's stored row.
 * @returns {string}
 */
export function buildingInstanceName(type, row) {
  return companiesOf(type) ? companyNameOf(type, row?.companyId) : buildingName(type);
}

/**
 * A building's icon as the toolbar shows it, ready to put in markup: the inline SVG, the emoji, or an image tag for a
 * picture. The catalog (buildingAssets `button.icon`) is the only place it is decided; one it does not give is "…".
 * @param {string} type A building id.
 * @returns {string}
 */
export function buildingIconHtml(type) {
  const icon = BUILDING_ASSETS[type]?.button?.icon;
  if (!icon) return unresolvedTerm('building icon', type);
  if (icon.kind === 'svg' || icon.kind === 'emoji') return icon.value;
  if (icon.kind === 'png' || icon.kind === 'icon') return `<trimmed-picture><img data-picture="${icon.value}" alt="" class="building-info-building-icon" decoding="async" /></trimmed-picture>`;
  throw new Error(`[vocabulary] the icon of "${type}" has an unknown kind "${icon.kind}"`);
}

/** @param {string} type @returns {string} `buildingName`, for the middle of a sentence. */
export function buildingNameInSentence(type) {
  const name = buildingName(type);
  return name === UNRESOLVED_TERM ? name : name.charAt(0).toLowerCase() + name.slice(1);
}

export { typesHoldingRole };

/**
 * The names of every building that holds a role for some of the given goods.
 * @param {import('../../../shared/building-catalog/buildingCatalog.js').ResourceRoleKind} role
 * @param {ReadonlyArray<string>} categories
 * @param {{ houses?: boolean }} [options] `houses: false` leaves the houses out: what one builds to have more of a good, not whose business makes some
 * @returns {string[]} Distinct names of the buildings the player can build (a legacy variant with no build
 *   button is not one), in catalog order; a warning and one "…" when there is none.
 */
export function namesOfBuildings(role, categories, { houses = true } = {}) {
  const buildable = typesHoldingRole(role, categories).filter((type) => BUILDING_ASSETS[type]?.button && (houses || resolveBuildingKind(type) !== BUILDING_KIND_HOUSE));
  const names = [...new Set(buildable.map(buildingName))];
  return names.length > 0 ? names : [unresolvedTerm(`building holding the "${role}" role`, categories.join('+'))];
}

/**
 * The names of the natural resources of one kind (the trees that are "wood"), as the catalog names them.
 * @param {string} resource A `naturalResource` kind, e.g. 'wood'.
 * @returns {string[]}
 */
export function namesOfNaturalResource(resource) {
  const names = [
    ...new Set(
      Object.values(buildingCatalog)
        .filter((definition) => definition.naturalResource === resource && definition.displayName)
        .map((definition) => definition.displayName)
    ),
  ];
  return names.length > 0 ? names : [unresolvedTerm('natural resource name', resource)];
}

/**
 * The names of the buildings whose placement needs a hub of this type (a market needs the windmill): what
 * goes with it when it is demolished.
 * @param {string} hubType
 * @returns {string[]}
 */
export function namesOfDependents(hubType) {
  const stored = getResourceRoles(hubType).find((entry) => entry.role === 'hub')?.categories ?? [];
  const names = Object.entries(buildingCatalog)
    .filter(([, definition]) =>
      (definition.placementRequires ?? []).some(
        (requirement) => requirement.role === 'hub' && requirement.categories.some((category) => stored.includes(category))
      )
    )
    .map(([type]) => buildingName(type));
  const distinct = [...new Set(names)];
  return distinct.length > 0 ? distinct : [unresolvedTerm('building depending on a hub', hubType)];
}

/** @param {string} category @returns {string} A good's name, e.g. "Blé". */
export function goodLabel(category) {
  return hasResourceCategoryPresentation(category)
    ? getResourceCategoryPresentation(category).label
    : unresolvedTerm('good name', category);
}

/** @param {string} category @returns {string} A good's icon, or "…" (with a warning) when the catalog gives none. */
export function goodIcon(category) {
  return hasResourceCategoryPresentation(category)
    ? getResourceCategoryPresentation(category).emoji
    : unresolvedTerm('good icon', category);
}

/**
 * @param {string} category
 * @param {number} count
 * @returns {string} The unit that counts this good, agreeing with the count ("panier" up to 1, "paniers" above).
 */
export function goodUnit(category, count) {
  const unit = hasResourceCategoryPresentation(category) ? getResourceCategoryPresentation(category).unit : undefined;
  if (!unit) return unresolvedTerm('unit', category);
  return count > 1 ? unit.many : unit.one;
}

/** @param {string} category @param {number} count @returns {string} e.g. "12 paniers". */
export function goodAmount(category, count) {
  return `${count} ${goodUnit(category, count)}`;
}

/** @param {string} supplyMonth e.g. 'december' @returns {string} e.g. "Décembre". */
export function monthName(supplyMonth) {
  return toDisplayMonth(supplyMonth) ?? unresolvedTerm('month name', supplyMonth);
}

/** @param {string} supplySeason e.g. 'autumn' @returns {string} e.g. "Automne". */
export function seasonName(supplySeason) {
  return toDisplaySeason(supplySeason) ?? unresolvedTerm('season name', supplySeason);
}

/**
 * When a wild food is taken and when it comes back, one sentence each (see WildFoodCatalog.js); empty for a deposit that does not grow back.
 * @param {string} kind
 * @returns {string[]}
 */
export function wildFoodCalendar(kind) {
  const food = wildFoodOf(kind);
  if (!food) return [];
  const seasons = (values) => scheduleLabel({ unit: 'season', values }).toLowerCase();
  return [
    `Se récolte : ${seasons(food.gatheredIn)}.`,
    `${food.renewalVerb} lentement : ${seasons(food.growsIn)}.${food.perishes ? ' Ce qui n\'est pas pris est perdu en hiver.' : ''}`,
  ];
}

/**
 * When a field gives its first harvest, for the player who is about to place it; null for a building that is no field.
 * @param {string} type @param {number} monthIndex the month now
 */
export function firstHarvestLabel(type, monthIndex) {
  const harvest = harvestMonthOf(type);
  if (harvest === null) return null;
  const last = harvest - GROWTH_MONTHS;
  const month = displayMonthByIndex(harvest).toLowerCase();
  if (monthIndex > last) return `Première récolte : ${month} de l’an prochain.`;
  return `Récolte : ${month}. Bâti avant la fin de ${displayMonthByIndex(last).toLowerCase()}, il donne dès cette année ; sinon, l’an prochain.`;
}

/**
 * A catalog schedule (see ResourceSchedulePolicy.js) in words: "Toute l'année", "Décembre", "Automne",
 * "Tous les 2 mois".
 * @param {{ unit: string, values?: Array<string | number>, interval?: number } | null | undefined} schedule
 * @returns {string}
 */
export function scheduleLabel(schedule) {
  if (!schedule) return unresolvedTerm('schedule', 'none');
  if (schedule.unit === 'always') return "Toute l'année";
  if (Array.isArray(schedule.values)) {
    const names = schedule.values.map((value) => {
      if (schedule.unit === 'season') return seasonName(value);
      if (schedule.unit === 'month') return monthName(value);
      if (schedule.unit === 'monthIndex') return displayMonthByIndex(value) ?? unresolvedTerm('month name', value);
      return unresolvedTerm(`name for a "${schedule.unit}"`, value);
    });
    return names.join(', ');
  }
  if (Number.isFinite(schedule.interval) && (schedule.unit === 'monthIndex' || schedule.unit === 'month')) {
    return schedule.interval === 1 ? 'Chaque mois' : `Tous les ${schedule.interval} mois`;
  }
  return unresolvedTerm('schedule wording', schedule.unit);
}
