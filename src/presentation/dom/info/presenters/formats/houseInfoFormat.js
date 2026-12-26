/**
 * House — pure format (VM → display models).
 */

import { FOUNDER_POSTS } from '../../../../../shared/population/FounderPostCatalog.js';
import { PORTIONS_PER_MEAL } from '../../../../../shared/population/MealCatalog.js';
import { freshPortions } from '../../../../../shared/population/HouseMealPolicy.js';
import { monthNumberOf } from '../../../../../shared/time/TimeCalendar.js';
import { WILD_FOODS } from '../../../../../shared/resource-catalog/WildFoodCatalog.js';
import {
  getHouseDwellingLevelAriaLabel,
  getHouseDwellingLevelLabel,
  maxPopulationForLevel,
} from '../../../../../contexts/housing/application/queries/HouseDwellingLevelPresentation.js';
import { getBuildingDefinition } from '../../../../../shared/building-catalog/index.js';
import { isRoadNeedMet } from '../../../../../shared/building-catalog/resourceRoleQueries.js';
import {
  getResidentialGroupTitle,
  residentialGroupForType,
} from '../../../shell/ResidentialGroupLabels.js';
import { computeHouseCitizenComposition, splitUnfedByCause } from '../../../../../composition/housingCatalog.js';
import { HUNGER_CAUSES } from '../../../../../shared/population/HungerCauseCatalog.js';
import { buildingIconHtml, buildingName, goodIcon, goodLabel, goodUnit } from '../../../shell/CatalogVocabulary.js';
import {
  getConsumerEntries,
  getQuantityConsumerEntry,
  getCycleRecipeEntries,
  getTotalKeyForCategory,
} from '../../../../../shared/building-catalog/resourceRoleQueries.js';
import { getServiceCategories } from '../../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { getSkillDisplay, skillNameInSentence } from '../../../../../shared/population/skillCatalog.js';
import { STAFF_LEVEL_COLORS } from '../../../../three/assets/buildingAssets.js';
import { groupGrantsSkill, houseEnterprises, houseSeeksWork, houseSkillLevel,
  houseSkillTier, houseUnemploymentCauses, upcomingHouseSkills } from '../../../../../shared/population/workforceQueries.js';
import { formatEuro } from '../../../../../contexts/accounting/presentation/formatMoney.js';
import { formatHousePopulationPresentation } from '../../population/formatHousePopulationPresentation.js';
import { describeActivitySupplyGap } from '../../../shell/BuildingNotifications.js';
import { houseIsOutsideHealth } from '../../../../../shared/population/workforceQueries.js';
import { TENT_LEVEL } from '../../../../../shared/building-identity/houseLevel.js';
import { openHouseDeed } from '../../../housing/houseDeedModal.js';
import { formatHouseHistory, formatHouseMoves } from './houseMovesFormat.js';
import { getServiceCategoryDisplay } from './serviceCategoryPresentation.js';
import { html, raw } from '../../../shell/safeHtml.js';
import { LABOUR_SIGNS, UNEMPLOYED_SIGN_HTML } from '../../../shell/SignCatalog.js';

/**
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 */
export function formatHouseLayoutHeader(vm) {
  const group = residentialGroupForType(vm.buildingType);
  const title = group ? getResidentialGroupTitle(group) : buildingName(vm.buildingType);

  // The ceiling the house really has: the level's, or the number the cheat MaxPop<n> holds every house at.
  const maxPop = vm.populationCapOverride ?? maxPopulationForLevel(vm.houseLevel, group);
  const dwellingLabel = getHouseDwellingLevelLabel(vm.houseLevel);
  const dwellingAria = getHouseDwellingLevelAriaLabel(vm.houseLevel);
  // The dwelling's name and its level in brackets: the level is the house's own (it moves as the house evolves).
  const meta = html`<span aria-label="${dwellingAria}">${dwellingLabel} (niv. ${vm.houseLevel})</span> ·<span aria-label="${vm.buildingPop} habitants sur ${maxPop}">${vm.buildingPop}/${maxPop} hab.</span>`;

  return { title, meta, accent: group };
}

export function formatHouseLayoutOptions() {
  return {
    layout: 'centered',
    hubOverlayMode: null,
  };
}

/**
 * Where a household's people work: one entry per type of building that employs some of them (the most first). The ones with no job are in the
 * "Problèmes" block (see problemsOf). Read from the household's residents (the accounting's one reading of who works where), never
 * counted a second time. Null when the residents could not be read.
 * @param {{ residents: ReadonlyArray<{ status: string, workplaceType: string | null }> | null | undefined, foundersByPost?: Record<string, number> }} vm
 * @returns {Array<{ emoji: string, count: number, label: string, ariaLabel: string }> | null}
 */
function employersOf({ residents, foundersByPost }) {
  if (!residents) return null;
  /** @type {Map<string, number>} */
  const workersByType = new Map();
  for (const resident of residents) {
    if (resident.status === 'worker') workersByType.set(resident.workplaceType, (workersByType.get(resident.workplaceType) ?? 0) + 1);
  }
  const employers = [...workersByType]
    .sort(([typeA, a], [typeB, b]) => b - a || typeA.localeCompare(typeB))
    .map(([type, count]) => {
      const name = buildingName(type);
      return { emoji: raw(buildingIconHtml(type)), count, label: name, ariaLabel: `${count} de cette maison travaillent : ${name}` };
    });
  // The founders work in no building: they are at the posts the player shares them out over.
  for (const [post, count] of Object.entries(foundersByPost ?? {})) {
    if (count > 0) employers.push({ emoji: FOUNDER_POSTS[post].emoji, count, label: count > 1 ? FOUNDER_POSTS[post].plural : FOUNDER_POSTS[post].label, ariaLabel: `${count} de cette maison : ${FOUNDER_POSTS[post].label}` });
  }
  return employers;
}

/**
 * What goes wrong in a household, as blocks of icon, number and word: the residents without a job (with, under them, why: no skill or no post, once
 * the labour market has been read), then the hungry, the angry and the sick. The angry and the sick are not measured yet: a fixed 0 for now.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 * @returns {{
 *   unemployed: { emoji: string, count: number, label: string, ariaLabel: string, causes: Array<{ emoji: string, count: number, label: string, ariaLabel: string }> } | null,
 *   others: Array<{ emoji: string, count: number, label: string, ariaLabel: string }>,
 * }}
 */
function problemsOf(vm) {
  let unemployed = null;
  // Only the residents who look for a job can be out of work: the administrators are paid by the hamlet (their status says so), so a house
  // of administrators has no such block at all.
  if (vm.residents && houseSeeksWork(vm.buildingType)) {
    const withoutJob = vm.residents.filter((resident) => resident.status === 'unemployed').length;
    let causes = [];
    // Once the labour market has been read, the unemployed are told apart: out of work for lack of the skill the vacant posts of their class
    // ask for, or because no post is free for them at all.
    if (vm.labourVacancies) {
      // A house no road reaches has no way to a workplace: all its unemployed are out of work for that reason alone, like the city's own reading.
      const noRoad = isRoadNeedMet(vm.buildingType, vm.roadAccess?.roadCount ?? 0) ? 0 : withoutJob;
      const { noSkill, noPost } = houseUnemploymentCauses({
        unemployed: withoutJob - noRoad,
        vacancies: vm.labourVacancies,
        classGrants: (skill) => groupGrantsSkill(vm.buildingType, skill),
        houseHolds: (skill, level) => houseSkillLevel(vm.buildingType, vm.houseLevel, skill) >= level,
      });
      causes = [
        { emoji: LABOUR_SIGNS.unemployedNoSkill.emoji, count: noSkill, label: 'sans compétence', ariaLabel: `${noSkill} sans emploi : des postes sont libres, mais ils n'ont pas la compétence` },
        { emoji: LABOUR_SIGNS.unemployedNoPosts.emoji, count: noPost, label: 'sans poste', ariaLabel: `${noPost} sans emploi : aucun poste libre pour eux` },
        { emoji: LABOUR_SIGNS.unemployedNoRoad.emoji, count: noRoad, label: 'sans route', ariaLabel: `${noRoad} sans emploi : la maison n'est reliée à aucun lieu de travail` },
      ];
    }
    unemployed = { emoji: UNEMPLOYED_SIGN_HTML, count: withoutJob, label: 'sans emploi', ariaLabel: `${withoutJob} de cette maison sont sans emploi`, causes };
  }
  const hungry = Math.max(0, Math.floor(vm.lastConsumption?.totalUnfed) || 0);
  // The hungry are told apart: could not pay the food on sale (disette) or nothing to buy (pénurie), see HungerCausePolicy.js.
  const hunger = splitUnfedByCause({
    unfed: hungry,
    houseType: vm.buildingType,
    lastConsumption: vm.lastConsumption,
    supplyShortfall: vm.buildingRow?.supplyShortfall ?? null,
  });
  const hungerEntry = (cause) => ({
    emoji: HUNGER_CAUSES[cause].icon,
    count: hunger[cause],
    label: HUNGER_CAUSES[cause].label,
    ariaLabel: `${hunger[cause]} de cette maison ${HUNGER_CAUSES[cause].detail}`,
  });
  return {
    unemployed,
    others: [
      hungerEntry('disette'),
      hungerEntry('penurie'),
      { emoji: '😠', count: 0, label: 'En colère', ariaLabel: '0 de cette maison sont en colère (pas encore mesuré)' },
      { emoji: '🤒', count: 0, label: 'Malades', ariaLabel: '0 de cette maison sont malades (pas encore mesuré)' },
    ],
  };
}

/**
 * Savoirs tab — skills grid, then where the household works. No group/pop chips here: the panel header
 * already shows the residential group and "x/max hab.", so repeating them
 * in the tab body would be pure duplication.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 */
export function formatHouseSkillsModel(vm) {
  const residentialGroup = residentialGroupForType(vm.buildingType);
  const composition = computeHouseCitizenComposition({
    level: vm.houseLevel,
    pop: vm.buildingPop,
    buildingType: vm.buildingType,
    residentialGroup,
  });
  const { skills } = formatHousePopulationPresentation(composition, residentialGroup);
  const upcoming = upcomingHouseSkills(vm.buildingType, vm.houseLevel).map(({ skill, tier }) => {
    const meta = getSkillDisplay(skill);
    const color = STAFF_LEVEL_COLORS[tier];
    if (!color) throw new Error(`[houseInfoFormat] the skill "${skill}" comes at house level ${tier}, which STAFF_LEVEL_COLORS (buildingAssets.js) gives no color`);
    return {
      emoji: meta.emoji,
      label: skillNameInSentence(skill),
      tier,
      color,
      ariaLabel: `${meta.label} : disponible au niveau ${tier}`,
    };
  });

  // Each skill the house holds says at which house level it came ("niv. 2": the fire-fighting of a house of level 2), the same number the workplaces of that skill show on their card,
  // in the colour of that level.
  const heldSkills = skills.map((skill) => {
    const level = houseSkillTier(vm.buildingType, vm.houseLevel, skill.skillKey);
    const color = STAFF_LEVEL_COLORS[level];
    if (!color) throw new Error(`[houseInfoFormat] the skill "${skill.skillKey}" is held at level ${level}, which STAFF_LEVEL_COLORS (buildingAssets.js) gives no color`);
    return { ...skill, level, color };
  });

  return {
    moves: formatHouseMoves(vm),
    history: formatHouseHistory(vm),
    deed: vm.uniqueId && vm.housingDesk && !houseIsOutsideHealth(vm.buildingType)
      ? { ...(vm.houseLevel === TENT_LEVEL ? { icon: '🏠', label: 'Vraie maison', title: 'la faire bâtir à la place de la tente' } : { icon: '🔑', label: 'Propriété', title: 'à qui est la maison, et son prêt' }), open: () => openHouseDeed(vm.housingDesk, vm.uniqueId) }
      : null,
    skills: heldSkills,
    upcomingSkills: upcoming,
    employers: employersOf(vm),
    problems: problemsOf(vm),
    anchorX: vm.anchorX,
    anchorY: vm.anchorY,
  };
}

/** Says what the figures of the Ressources tab are. */
const RESOURCES_CAPTION = 'Nourriture : les repas du dernier jour et la réserve. Le reste : consommé le mois dernier.';
const NO_MEAL_YET = '–';

/** A number as the player reads it (0,25 — never 0.25). */
const formatNumber = (value) => Number(value).toLocaleString('fr-FR', { maximumFractionDigits: 2 });

/**
 * Ressources tab — the house's NEEDS, not its goods: one card per need the catalog gives it (its diet, the
 * goods it wears out, and now its services too — see below), each reading what was used up last month over
 * what was needed (8/8 = met, 4/8 = half unmet). A need is met by ANY of its goods, so the need is what is
 * counted; the detail of which good satisfied it (wheat, carrot… / pots, plates…) is one click away, under
 * the need it belongs to. The house holds no stock of its own — the hub does — so nothing here reads one;
 * the figures come from each need's own record (`outcomeField`, see ConsumeResource.js). Names and icons
 * come from the catalog (CatalogVocabulary), the needs and their goods from the house's own consumer
 * entries — a new need or good is a catalog entry, never a change here.
 *
 * Services (2026-10-10) sit under their own "Services" need rather than one card each: a service — flag
 * (doctor, school, ...) or quantity (the water tank's water) alike — is still a consumer entry and still a fact
 * the house consumed or did not, so it belongs here exactly like the diet does. Which categories are
 * "services" is read from the SAME catalog fact the Services tab's evolution requirements and the accounting
 * side already use (ResourceCategoryCatalog's `kind: 'service'`), never a second list.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 */
export function formatHouseResourcesModel(vm) {
  const entries = vm.buildingType ? getConsumerEntries(vm.buildingType) : [getQuantityConsumerEntry()];
  const serviceCategories = new Set(getServiceCategories());
  const isService = (entry) => entry.categories.some((category) => serviceCategories.has(category));

  const basicNeeds = entries
    .filter((entry) => !isService(entry))
    .map((entry, index) =>
      entry.mealByMeal ? foodNeed(entry, vm) : needOf(
        entry,
        index === 0 ? (vm.lastConsumption ?? null) : (vm.buildingRow?.[entry.outcomeField] ?? null),
        vm.buildingPop,
        vm.buildingRow?.supplyShortfall ?? null,
      )
    );
  const serviceEntries = entries.filter(isService);

  return {
    caption: RESOURCES_CAPTION,
    needs: serviceEntries.length > 0 ? [...basicNeeds, servicesNeedOf(serviceEntries, vm)] : basicNeeds,
  };
}

/** The food of a house, a meal a day each: what was eaten of every food on the last day, wild or from the market, and what the house keeps of it. */
function foodNeed(entry, vm) {
  const table = vm.houseMeals?.table ?? null;
  const need = needOf(entry, vm.lastConsumption ?? null, vm.buildingPop, vm.buildingRow?.supplyShortfall ?? null);
  const held = table ? { ...table.reserve, ...freshPortions(table.fresh) } : {};
  const meals = (food, kind) => (food[kind] ?? 0) / PORTIONS_PER_MEAL;
  return {
    ...need,
    card: {
      ...need.card,
      detailText: 'Besoin : un repas par habitant et par jour',
      ariaLabel: vm.lastConsumption ? `${need.card.label} : ${vm.lastConsumption.taken} habitants nourris sur ${vm.lastConsumption.demand}` : need.card.ariaLabel,
    },
    details: [...Object.keys(WILD_FOODS), ...entry.categories].map((kind) => {
      const label = goodLabel(kind);
      const eaten = table ? formatNumber(meals(table.eaten, kind)) : NO_MEAL_YET;
      // The market's baskets wait whole in the house's stock: a basket feeds one person for a month.
      const baskets = vm.buildingRow?.stocks?.[kind] ?? 0;
      const kept = table ? formatNumber(meals(held, kind)) : NO_MEAL_YET;
      const wild = WILD_FOODS[kind];
      const reserve = wild ? `Réserve : ${kept} (se garde ${wild.keepsDays} jours)` : `Réserve : ${kept}${baskets > 0 ? ` + ${baskets} panier${baskets > 1 ? 's' : ''}` : ''}`;
      return {
        kind, icon: goodIcon(kind), label, met: (table?.eaten[kind] ?? 0) > 0, valueText: eaten, detailText: reserve,
        ariaLabel: table ? `${label} : ${eaten} repas au dernier jour. ${reserve}` : `${label} : pas encore de repas`,
      };
    }),
  };
}

/**
 * The "Services" need: one sub-card per service the house's catalog gives it, picked together under one
 * aggregate ("6/8 servis") exactly like the diet's own goods sit under "Nourriture". A quantity-mode
 * service (the water tank's water) reuses `needOf` — it IS an ordinary quantity consumer entry, nothing special
 * about it; a flag-mode one (doctor, school, ...) reads `servedFlags`, the same "served this period" fact
 * the evolution requirements read too (see servicesInfoFormat.js) — this card asks "was I served", that
 * one asks "does it count toward my next tier", so the same fact legitimately appears in both places.
 * @param {ReadonlyArray<import('../../../../../shared/building-catalog/buildingCatalog.js').ResourceRoleFacts>} serviceEntries
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 */
function servicesNeedOf(serviceEntries, vm) {
  const details = serviceEntries.map((entry) => {
    if ((entry.consumption ?? 'quantity') === 'quantity') {
      return needOf(entry, vm.outcomes?.[entry.outcomeField] ?? null, vm.buildingPop, null).card;
    }
    return flagServiceCard(entry.categories[0], vm);
  });
  const metCount = details.filter((detail) => detail.met).length;
  const met = details.length > 0 && metCount === details.length;
  return {
    kind: 'services',
    card: {
      kind: 'services',
      icon: '🤝',
      label: 'Services',
      met,
      valueText: `${metCount}/${details.length}`,
      ariaLabel: `Services : ${metCount} sur ${details.length} servis ce mois-ci`,
    },
    details,
  };
}

/** A flag-mode service's own sub-card: served this period (`servedFlags[category] === periodKey`) or not —
 * cut off (could not pay) or simply not reached, same distinction the evolution requirements chip makes. */
function flagServiceCard(category, vm) {
  const { label, emoji } = getServiceCategoryDisplay(category);
  const met = vm.periodKey != null && vm.servedFlags?.[category] === vm.periodKey;
  const cutOff = vm.buildingRow?.serviceCutOff;
  const insolvable = !met && vm.periodKey != null && cutOff && monthNumberOf(cutOff) === vm.periodKey && cutOff.categories.includes(category);
  const reason = insolvable ? 'insolvable' : 'inexistant';
  return {
    kind: category,
    icon: emoji,
    label,
    met,
    valueText: met ? '✓' : reason,
    ariaLabel: met ? `${label} servi ce mois-ci` : `${label} non servi : ${reason}`,
  };
}

/**
 * Why a need was not met, in two flash keywords with the units concerned: the source ran out (shortage) or the house could
 * not pay for them (unpaid). The month is the one the consumption record reports; a month not kept shows no keyword.
 * @param {{ current?: object, previous?: object } | null | undefined} shortfall
 * @param {string} totalKey
 * @param {number | null | undefined} month the month of the consumption record
 * @returns {Array<{ kind: 'shortage' | 'unpaid', label: string, units: number }>}
 */
function unmetKeywords(shortfall, totalKey, month) {
  if (!shortfall || month == null) return [];
  const record = [shortfall.current, shortfall.previous].find((candidate) => candidate && monthNumberOf(candidate) === month);
  const figures = record?.byNeed?.[totalKey];
  if (!figures) return [];
  const keywords = [];
  if (figures.shortage > 0) keywords.push({ kind: 'shortage', label: HUNGER_CAUSES.penurie.label, units: figures.shortage });
  if (figures.unpaid > 0) keywords.push({ kind: 'unpaid', label: HUNGER_CAUSES.disette.label, units: figures.unpaid });
  return keywords;
}

/**
 * One need: its own card (used up over needed) and the detail of each of its goods (used up of each).
 * @param {import('../../../../../shared/building-catalog/buildingCatalog.js').ResourceRoleFacts} entry
 * @param {object | null} last The record of its last consumption.
 * @param {number} pop Inhabitants now, for the calculation shown before any consumption is recorded.
 * @param {object | null} shortfall The house's shortfall of the month (why a need was not met).
 */
function needOf(entry, last, pop, shortfall) {
  const { categories } = entry;
  // A single-category entry legally omits `totalKey` (it's its own total — see buildingCatalog.js's doc
  // and ResourceRolePolicy.getTotalKeyForRole); resolve it the same way instead of assuming it is always
  // explicit, or a quantity-mode need with one good (e.g. the water tank's water) renders as "…"/"…".
  const totalKey = entry.totalKey ?? getTotalKeyForCategory(categories[0]);
  const whole = (value) => Math.max(0, Math.floor(Number(value) || 0));

  const categoryCards = categories.map((category) => {
    const eaten = whole(last?.takenByCategory?.[category]);
    const emoji = goodIcon(category);
    const label = goodLabel(category);
    return {
      kind: category,
      icon: emoji,
      label,
      met: eaten > 0,
      valueText: last ? String(eaten) : NO_MEAL_YET,
      ariaLabel: last ? `${label} : ${eaten} consommé le mois dernier` : `${label} : pas encore de repas`,
    };
  });

  const emoji = goodIcon(totalKey);
  const label = goodLabel(totalKey);
  const totalCard = last
    ? (() => {
        const eaten = whole(last.taken);
        const need = whole(last.demand);
        const met = need > 0 && eaten >= need;
        return {
          kind: totalKey,
          icon: emoji,
          label,
          met,
          valueText: `${eaten}/${need}`,
          ariaLabel: `${label} : ${eaten} sur ${need} nécessaires le mois dernier${met ? ', besoin couvert' : ', besoin non couvert'}`,
          keywords: met ? [] : unmetKeywords(shortfall, totalKey, last.month),
        };
      })()
    : {
        kind: totalKey,
        icon: emoji,
        label,
        met: false,
        valueText: NO_MEAL_YET,
        ariaLabel: `${label} : pas encore de repas`,
      };

  // How the need is worked out, as the catalog declares it: inhabitants × the rate per inhabitant. With a record,
  // it is that month's own (its demand, so the inhabitants it implies), not today's population.
  const rate = Number(entry.amount);
  const inhabitants = last && rate > 0 ? whole(last.demand / rate) : whole(pop);
  // (The result is the figure above it: only the working is said here, with the unit the catalog gives the need.)
  const formula = `Besoin : ${inhabitants} hab. × ${formatNumber(rate)} ${goodUnit(totalKey, rate)}`;

  return { kind: totalKey, card: { ...totalCard, detailText: formula }, details: categoryCards };
}

const NO_CYCLE_YET = '–';

/**
 * Activité tab — the house's OWN business, if its catalog entry gives it one: every 'producer' entry declared
 * as a `cycle` becomes its own block (a house can run more than one, like House-Red's pots and cakes), each
 * a SINGLE row of card groups, close together within a group and apart between groups (2026-10-10):
 *   - its raw materials, ONE card even when the recipe has several (the bottleneck ingredient — see
 *     materialCardOf below) — a good-by-good breakdown was redundant with the step cards' own "waiting for
 *     material" wording;
 *   - its manufacturing steps, one card each (a single-step recipe gets a single card), their progress read
 *     from `cycleState` and a stuck step called out from `activityShortfall`;
 *   - what it has finished (its own stock of the good it makes), and what a hub last took of it.
 * A house type without any such entry gets an empty list — the tab still renders, saying so.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 */
export function formatHouseActivityModel(vm) {
  const entries = vm.buildingType ? getCycleRecipeEntries(vm.buildingType) : [];
  const gaps = vm.activitySupplyGaps ?? [];
  // The legal forms of the house's businesses (its category's `enterprises`), one pill each; the tab opens on the default one.
  const { enterprises, defaultId } = vm.buildingType ? houseEnterprises(vm.buildingType) : { enterprises: [], defaultId: null };
  // What the house itself makes: a good among the materials of another recipe of the house comes from its own earlier production.
  const ownGoods = new Set(entries.map((entry) => entry.categories[0]));
  return {
    recipes: entries.map((entry) => activityRecipeOf(entry, vm.buildingRow, gaps, ownGoods)),
    enterprises,
    defaultId,
    rental: enterprises.some((enterprise) => enterprise.activity === 'rental') ? rentalOf(vm.rentalBoard ?? null) : null,
  };
}

/**
 * What the property company shows: the rents it asks, how many houses pay it, what the last settlement owed and collected, and
 * each tenant's situation. `null` when the house is not the owner (nobody holds the owner skill yet): it lets nothing.
 * @param {{ rentTotal: number, breakEvenTotal: number, capped: boolean, monthlyLoss: number, tenants: Array<{ id: string, name: string, rentalValue: number, rent: number, debt: number }>, due: number, collected: number, aided: number, debtTotal: number } | null} board
 */
function rentalOf(board) {
  if (!board) return { rows: [], tenants: [], note: "Aucune maison à louer : la maison doit être habitée pour percevoir des loyers." };
  if (board.tenants.length === 0) return { rows: [], tenants: [], note: "Aucun locataire pour l'instant : les autres maisons paient un loyer dès qu'elles sont habitées." };
  return {
    rows: [
      { label: 'Loyers demandés', value: `${formatEuro(board.rentTotal)} / mois${board.capped ? ' (plafonné)' : ''}` },
      { label: 'Dont charges à couvrir', value: `${formatEuro(board.breakEvenTotal)} / mois` },
      ...(board.monthlyLoss > 0 ? [{ label: 'Perte mensuelle (loyers plafonnés)', value: formatEuro(-board.monthlyLoss) }] : []),
      { label: 'Locataires', value: String(board.tenants.length) },
      { label: 'Part des habitants au dernier règlement', value: formatEuro(board.due) },
      { label: 'Loyers perçus', value: formatEuro(board.collected) },
      { label: 'Payé par la ville (aide au logement)', value: formatEuro(board.aided) },
      { label: 'Dettes de loyer', value: formatEuro(board.debtTotal) },
    ],
    tenants: board.tenants.map((tenant) => ({
      name: tenant.name,
      status: `${formatEuro(tenant.rent)} / mois · ${tenant.debt > 0 ? `doit ${formatEuro(tenant.debt)}` : 'à jour'}`,
      owing: tenant.debt > 0,
    })),
    note: null,
  };
}

/**
 * @param {import('../../../../../shared/building-catalog/buildingCatalog.js').ResourceRoleFacts} entry
 * @param {object | null} buildingRow The raw building row (stocks, cycleState, activityShortfall, activityInputs).
 * @param {ReadonlyArray<object>} gaps
 * @param {ReadonlySet<string>} ownGoods The goods the house makes itself (one per recipe).
 */
function activityRecipeOf(entry, buildingRow, gaps, ownGoods) {
  const category = entry.categories[0];
  const recipeGaps = gaps.filter((gap) => gap.category === category);
  const gapMessages = recipeGaps.map((gap) => describeActivitySupplyGap(gap));
  const lastInputs = buildingRow?.activityInputs?.[category] ?? null;
  const cycleState = buildingRow?.cycleState?.[category] ?? null;

  const inputs = entry.cycle.flatMap((step) => step.inputs ?? []);
  const material = materialCardOf(inputs, lastInputs);

  const stock = Math.max(0, Math.floor(Number(buildingRow?.stocks?.[category]) || 0));
  const productLabel = goodLabel(category);
  const product = {
    kind: category,
    icon: goodIcon(category),
    label: productLabel,
    met: stock > 0,
    valueText: String(stock),
    ariaLabel: `${productLabel} : ${stock} en stock`,
  };

  const collected = collectedCardOf(category, productLabel, buildingRow?.activityCollected?.[category]);

  // A recipe with no step shows no step card (the chain is then just material → product).
  const steps = (entry.cycle ?? []).map((step, index) => stepCardOf(step, index, cycleState));

  // The materials this house made itself in another of its recipes (the gilded pot is set on the pot the "decorated pot" recipe made): said
  // on the recipe so that its chain is not read as starting from nothing.
  const upstream = [...new Set(inputs.map((input) => input.category))]
    .filter((good) => good !== category && ownGoods.has(good))
    .map((good) => ({ icon: goodIcon(good), label: goodLabel(good) }));

  return { category, label: productLabel, material, product, collected, steps, gapMessages, upstream };
}

/**
 * The raw materials, as ONE card: the bottleneck ingredient (the smallest "taken" of the last cycle), so a
 * recipe with several inputs (carrot cake's wheat/carrot/oil) still reads as a single figure — 0 when any
 * one of them has not moved at all, the same "waiting for material" state the step cards already name in
 * words, just conveyed here by the number alone. `met` only once every input reached its own need.
 * @param {ReadonlyArray<{ category: string, amount: number }>} inputs
 * @param {object | null} lastInputs
 */
function materialCardOf(inputs, lastInputs) {
  // A recipe with no material has no material card.
  if (inputs.length === 0) return null;
  const label = 'Matières premières';
  // The card shows the material itself (a decorated pot, wheat and carrots…), not a generic basket: the goods the recipe takes, one icon each.
  const icon = [...new Set(inputs.map((input) => input.category))].map((good) => goodIcon(good)).join('');
  if (!lastInputs) {
    return { kind: 'materials', icon, label, met: false, valueText: NO_CYCLE_YET, ariaLabel: `${label} : pas encore de cycle` };
  }
  const whole = (value) => Math.max(0, Math.floor(Number(value) || 0));
  let minTaken = Infinity;
  let met = true;
  for (const input of inputs) {
    const taken = whole(lastInputs.takenByCategory?.[input.category]);
    if (taken < minTaken) minTaken = taken;
    if (taken < whole(input.amount)) met = false;
  }
  return {
    kind: 'materials',
    icon,
    label,
    met,
    valueText: String(minTaken),
    ariaLabel: met
      ? `${label} : besoin couvert le dernier cycle`
      : `${label} : besoin non couvert le dernier cycle`,
  };
}

/**
 * "Collecté" — when this good actually left the producer for a hub (an entrepôt, the trade
 * warehouse...) and how much, from `activityCollected[category]` (see ProcessHubCollection.js).
 * "Produit fini" alone only says what is sitting here right now — it cannot tell freshly-made
 * stock from a pile nothing has ever come to take.
 */
function collectedCardOf(category, label, lastCollected) {
  const amount = lastCollected ? Math.max(0, Math.floor(Number(lastCollected.amount) || 0)) : 0;
  return {
    kind: `${category}-collected`,
    icon: goodIcon(category),
    label: 'Collecté',
    met: lastCollected != null,
    valueText: lastCollected ? String(amount) : NO_CYCLE_YET,
    ariaLabel: lastCollected
      ? `${label} : ${amount} pris par un entrepôt à la dernière collecte`
      : `${label} : jamais encore pris par un entrepôt`,
  };
}

/**
 * A step's progress, read live from `cycleState[category]` (`{ index, value, opened }`, see ProduceResource.js):
 * a lower index than the step's own means it is done for the cycle under way, the same index means it is the
 * one running now (or stuck on `activityShortfall`), a higher index means it has not started yet.
 */
function stepCardOf(step, index, cycleState) {
  // The step's name is the catalog's (`label`, see STEP_LABELS in buildingEconomy.js): never a number made up here.
  const label = step.label;
  if (!label) throw new Error(`[recipe] the step "${step.id}" has no name in the catalog`);
  const currentIndex = cycleState?.index ?? 0;
  const isCurrent = currentIndex === index;

  // A step waiting for material is not told apart here: the "Matières premières" card at the head of the chain already says
  // there is none.
  let status;
  let met;
  if (currentIndex > index) {
    status = 'Terminée';
    met = true;
  } else if (isCurrent) {
    status = 'En cours';
    met = false;
  } else {
    status = 'À venir';
    met = false;
  }

  return {
    kind: step.id,
    // The step's own icon (catalog `icon`); only a step the catalog gives none keeps the state icon (done, or waiting), as the player asked.
    icon: step.icon ?? (met ? '✅' : '⏳'),
    label,
    met,
    valueText: status,
    ariaLabel: `${label} : ${status}`,
  };
}
