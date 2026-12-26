/**
 * Construction / WebGL toast notifications (via js-toast-notifier).
 */

import { buildingCatalog, getBuildingDefinition } from '../../../shared/building-catalog/buildingCatalog.js';
import { getSkillDisplay } from '../../../shared/population/skillCatalog.js';
import { OWNER_SKILL } from '../../../shared/population/socialCategoryCatalog.js';
import { skillToBuildRoad } from '../../../shared/building-catalog/roadQueries.js';
import { groupGrantsSkill, lowestHouseTierForWorkers } from '../../../shared/population/workforceQueries.js';
import { listClientTypes, producedCategories } from '../../../shared/building-catalog/clientQueries.js';
import {
  showErrorToast,
  showInfoToast,
  showWarningToast,
} from './ToastNotifier.js';
import {
  getResourceStockShape,
} from '../../../shared/building-catalog/resourceRoleQueries.js';
import {
  UNRESOLVED_TERM,
  buildingName,
  goodLabel,
  namesOfBuildings,
  namesOfDependents,
  namesOfNaturalResource,
  unresolvedTerm,
} from './CatalogVocabulary.js';
import { confirmModal } from './ConfirmModal.js';
import { showFlashToast } from './flashToast.js';
import { originOf } from '../info/presenters/formats/houseMovesFormat.js';
import { formatEuro } from '../../../contexts/accounting/presentation/formatMoney.js';

/**
 * Legacy aliases that aren't a real building type id in `buildingCatalog`
 * (e.g. capitalized "Road" used by some older call sites) — kept local
 * since they don't correspond to an actual placeable building.
 */
const EXTRA_TRANSLATIONS = {
  Road: 'Route',
};

/**
 * A building's name is the one the catalog gives it (`displayName`); the few legacy ids that are not in the
 * catalog are named above. Anything else is shown as "…" and warned about, never guessed from its id.
 */
export function getBuildingDisplayName(buildingId) {
  if (!buildingId) return buildingId;
  return EXTRA_TRANSLATIONS[buildingId] ?? buildingName(buildingId);
}

/**
 * How the hamlet comes to hold a skill: which houses bring it, and from which level.
 * @param {string} skill
 * @returns {string}
 */
export function howToHoldSkill(skill) {
  const houses = Object.keys(buildingCatalog).filter((type) => groupGrantsSkill(type, skill)).map((type) => buildingName(type)).join(', ');
  const level = lowestHouseTierForWorkers(skill, 1, false);
  return level === 1 ? `il faut une maison « ${houses} » habitée` : `faites évoluer une maison « ${houses} » habitée au niveau ${level}`;
}

/**
 * The palette of the refusals of a placement: what stops a building says its own words. Each entry names the reason it answers (`reason`: a code
 * or a pattern for a family of codes) and what it says (`say`), from the refused building's own catalog entry where the words depend on it. A new
 * condition that can stop a construction is one more entry here, and the code that refuses only has to name its reason. `say` is read in a flash: one short
 * sentence; what takes longer to explain is `more`, behind the "?" of the message.
 * @type {ReadonlyArray<{ reason: string | RegExp, say: (building: string, found: RegExpExecArray | null) => string, more?: (building: string, found: RegExpExecArray | null) => string | null }>}
 */
const PLACEMENT_REFUSALS = Object.freeze([
  // The ground or the purse.
  { reason: 'area_not_available', say: () => 'Espace non disponible' },
  // The relief of the map: only flat ground takes a building, and a building does not straddle two levels.
  { reason: 'ground_obstructed', say: () => 'Un arbre, un rocher ou un autre obstacle bloque cet emplacement' },
  { reason: 'ground_plot', say: () => 'Ce terrain est mis en vente par la mairie : on ne peut pas y construire' },
  { reason: 'ground_site', say: () => 'Un chantier occupe déjà ce terrain' },
  { reason: 'ground_slope_direction', say: () => 'Sur une pente, la route ne peut aller que dans le sens de la montée' },
  { reason: 'ground_road_level', say: () => 'Une route ne change de niveau que par une pente' },
  { reason: 'better_road_there', say: () => "Une meilleure route passe déjà ici : démolissez-la d'abord" },
  { reason: 'ground_not_flat', say: () => "Le sol n'est pas plat ici : on ne peut pas y construire" },
  { reason: 'ground_not_level', say: () => "Le terrain n'est pas de niveau : un bâtiment ne peut pas être à cheval sur deux niveaux" },
  { reason: 'insufficient_funds', say: () => 'Fonds insuffisants' },
  { reason: 'building_already_exists', say: () => 'Un bâtiment existe déjà à cet emplacement' },
  { reason: 'database_error', say: () => "Erreur lors de l'enregistrement du bâtiment" },
  { reason: 'persistence_conflict', say: () => 'Conflit de sauvegarde — réessaie dans un instant' },
  { reason: 'natural_resource_missing', say: () => 'Aucune ressource naturelle à proximité' },
  // What the player lacks, not what the land lacks: the catalog's `requiresPlaced` (a house waits for the owner's house) and `maxPerHamlet`.
  {
    reason: 'building_missing',
    say: (building) => {
      const houses = (getBuildingDefinition(building)?.requiresPlaced ?? []).map((type) => getBuildingDisplayName(type)).join(', ');
      return `Bâtissez d'abord « ${houses} ».`;
    },
    more: () => `C'est votre propre maison : elle fait de vous un **${getSkillDisplay(OWNER_SKILL).label.toLowerCase()}**, la compétence qu'il faut pour construire.`,
  },
  // The skill a road asks of the hamlet (the catalog's `builtWithSkill`): who holds it, and from which level.
  {
    reason: 'builder_skill_missing',
    say: (building) => `Il manque la compétence « ${getSkillDisplay(skillToBuildRoad(building)).label} ».`,
    more: (building) => `Pour l'avoir, ${howToHoldSkill(skillToBuildRoad(building))}.`,
  },
  {
    reason: 'building_limit',
    say: (building) => `${getBuildingDefinition(building)?.maxPerHamlet ?? UNRESOLVED_TERM} ${getBuildingDisplayName(building)} au plus par hameau.`,
  },
  // A neighbouring building the placement needs (`<role>_missing`, `_too_far`, `_full`), put in words from the building's own catalog requirement:
  // which buildings, how far, how many.
  {
    reason: /^([a-z]+)_(missing|too_far|full)$/,
    say: (building, found) => {
      const requirement = (getBuildingDefinition(building)?.placementRequires ?? []).find((candidate) => candidate.role === found[1]);
      if (!requirement) return unresolvedTerm('wording for the placement refusal', found[0]);
      const names = namesOfBuildings(requirement.role, requirement.categories).join(', ');
      switch (found[2]) {
        case 'missing':
          return `Construisez d'abord : ${names}.`;
        case 'too_far':
          return Number.isFinite(requirement.range) ? `${names} trop loin (portée : ${requirement.range} cases).` : `${names} introuvable.`;
        default:
          return `Pas assez de : ${names}.`;
      }
    },
    more: (building, found) => {
      const requirement = (getBuildingDefinition(building)?.placementRequires ?? []).find((candidate) => candidate.role === found[1]);
      if (!requirement || found[2] !== 'full') return null;
      // The most of this building the hamlet may hold for each building it needs, wherever they stand (the catalog's `maxPerHub`).
      return `Chacun suffit pour **${requirement.maxPerHub ?? UNRESOLVED_TERM}** « ${getBuildingDisplayName(building)} » au plus. Construisez-en un autre.`;
    },
  },
]);

/**
 * Why a placement is refused, in the words of the palette; a reason the palette does not know is shown as "…" and warned about, never guessed.
 * @param {string} reason
 * @param {string} buildingType
 * @returns {{ said: string, more: string | null }}
 */
function translateErrorReason(reason, buildingType) {
  for (const refusal of PLACEMENT_REFUSALS) {
    const found = typeof refusal.reason === 'string' ? null : refusal.reason.exec(reason);
    if (found || refusal.reason === reason) return { said: refusal.say(buildingType, found), more: refusal.more?.(buildingType, found) ?? null };
  }
  return { said: unresolvedTerm('wording for the placement refusal', reason), more: null };
}

export function showInsufficientFundsNotification(buildingType, price) {
  const displayName = getBuildingDisplayName(buildingType);
  showFlashToast('warning', `Fonds insuffisants pour « ${displayName} ».`, {
    title: 'Fonds insuffisants',
    message: `« ${displayName} » coûte **${formatEuro(price)}**.\n\nIl faut les avoir **en plus** de ce que coûtent les chantiers en cours.`,
  });
}

export function showGenericErrorNotification(buildingType, reason) {
  const displayName = getBuildingDisplayName(buildingType);
  const { said, more } = translateErrorReason(reason, buildingType);
  const sentence = `Impossible de construire ${displayName}. ${said}`;
  if (more) showFlashToast('error', sentence, { title: `Construire « ${displayName} »`, message: `${said}\n\n${more}` });
  else showErrorToast(sentence);
}

/** " à moins de N cases", or nothing when the catalog sets no distance. */
const withinRange = (range) => (Number.isFinite(range) ? ` à moins de ${range} cases` : '');

/**
 * What a building depends on to be built or to work, from its own catalog entry: another building within reach
 * (`placementRequires`), a natural resource within reach (a producer's `source`), the buildings it draws its
 * supplies from (a recipe input's `from`). One general rule for every building that declares any of them.
 * @param {string} buildingType
 * @returns {string[]} one line for each, none when the building depends on nothing
 */
function placementNeedsOf(buildingType) {
  const definition = getBuildingDefinition(buildingType);
  const needs = [];

  for (const requirement of definition?.placementRequires ?? []) {
    const names = namesOfBuildings(requirement.role, requirement.categories).join(' ou ');
    // The limit on how many may stand: with room on that building's link, or a fixed number for each building of the role, wherever it stands.
    const limit = requirement.maxPerHub != null ? ` (${requirement.maxPerHub} ${buildingName(buildingType).toLowerCase()} au plus pour chacun)` : requirement.requiresCapacity ? ' (avec de la place libre)' : '';
    needs.push(`${names}${withinRange(requirement.range)}${limit}`);
  }

  for (const entry of definition?.resourceRoles ?? []) {
    if (entry.role !== 'producer') continue;
    if (entry.source) {
      needs.push(`${namesOfNaturalResource(entry.source.resource).join(', ')}${withinRange(entry.source.range)}`);
    }
    for (const input of [...(entry.inputs ?? []), ...(entry.cycle ?? []).flatMap((step) => step.inputs ?? [])]) {
      if (!input.from) continue;
      const suppliers = namesOfBuildings(input.from.role, [input.category]).join(' ou ');
      needs.push(`${suppliers}${withinRange(input.from.range)} pour ${goodLabel(input.category).toLowerCase()}`);
    }
  }

  return needs;
}

/** @param {string} buildingType @returns {string | null} what it depends on, in a sentence, or null when it depends on nothing */
export function describePlacementNeeds(buildingType) {
  const needs = placementNeedsOf(buildingType);
  return needs.length > 0 ? `${buildingName(buildingType)} requiert : ${needs.join(' · ')}.` : null;
}

/**
 * Whether a building type wants the on-pick toasts at all (what it needs, who it serves first) — the
 * catalog's own `placementNotice`, off by default. Optional on purpose: a house now has needs of its own
 * (its business draws on a warehouse) and clients of its own (who buys what it makes), but hearing about
 * them every time the player picks a house to place would be noise a house was never meant to raise; an
 * industry that wants the reminder declares it.
 * @param {string} buildingType
 * @returns {boolean}
 */
function hasPlacementNotice(buildingType) {
  return getBuildingDefinition(buildingType)?.placementNotice === true;
}

/**
 * Said as soon as the player picks a building to place, before any ghost turns red — only for a building
 * type that declares `placementNotice` (see hasPlacementNotice above).
 * @param {string} buildingType
 */
export function showPlacementNeedsNotification(buildingType) {
  if (!hasPlacementNotice(buildingType)) return;
  const needs = placementNeedsOf(buildingType);
  if (needs.length === 0) return;
  const name = buildingName(buildingType);
  showFlashToast('info', `« ${name} » : ${needs.length} condition${needs.length > 1 ? 's' : ''} à réunir.`, {
    title: `Ce qu'il faut à « ${name} »`,
    message: needs.map((need) => `- 📍 ${need}`).join('\n'),
  });
}

/**
 * Why a recipe cannot even reach one of its inputs (see DescribeActivitySupplyAccess.js), in the player's
 * words: which building would fix it — a hub to reach, or an industry to supply it — named from the catalog,
 * never hand-picked here.
 * @param {{ inputCategory: string, role: string, status: 'no-hub' | 'no-supplier' | 'no-collector' }} gap
 * @returns {string}
 */
export function describeActivitySupplyGap(gap) {
  const good = goodLabel(gap.inputCategory).toLowerCase();
  // A missing hub, or a missing collector for the output, is fixed by building a hub; a missing supplier by an industry.
  const names = namesOfBuildings(gap.status === 'no-supplier' ? 'producer' : gap.role, [gap.inputCategory]);
  return `${[...new Set(names)].join(' ou ')} nécessaire pour ${good}`;
}

/**
 * Said when the player picks a producer whose goods have clients: where to set who it serves first, once placed.
 * The order itself is a per-instance setting (which specific buildings exist to serve is only known once this
 * one is on the map), so there is nothing to preview here — just where to find it.
 * @param {string} producerType The producer's catalog id.
 */
export function showClientPriorityNotification(producerType) {
  if (!hasPlacementNotice(producerType)) return;
  if (listClientTypes(producedCategories(producerType)).length === 0) return;
  showInfoToast(`« ${buildingName(producerType)} » : l’ordre des livraisons se règle dans sa fiche.`);
}

/**
 * What the demolition of one building does, in the player's words: the people who lose their place, the buildings that go down with it, the debts that are released
 * and the ones nothing pays. An empty list means none of these concerns it. Names and labels come from the catalog, amounts from the money format.
 * @param {DemolitionConsequences} consequences
 * @returns {string[]}
 */
function demolitionConsequenceLines({ residents, workers, dependents, abandoned, accounts, savingsReturned, dealsLost }) {
  const lines = [];
  if (residents > 0) lines.push(residents === 1 ? '1 habitant part.' : `${residents} habitants partent.`);
  if (workers > 0) lines.push(workers === 1 ? '1 ouvrier perd son poste.' : `${workers} ouvriers perdent leur poste.`);
  for (const dependent of dependents) lines.push(`Détruit avec lui : ${buildingName(dependent.type)} (${dependent.x}, ${dependent.y}).`);
  for (const debt of abandoned) {
    lines.push(`${debt.debtorType ? buildingName(debt.debtorType) : 'Un bâtiment déjà démoli'} lui devait ${formatEuro(debt.amount)} (${debt.label.toLowerCase()}) : dette abandonnée, sans poursuite.`);
  }
  if (savingsReturned > 0) lines.push(`La banque lui rend son épargne : ${formatEuro(savingsReturned)}.`);
  if (dealsLost > 0) lines.push(`Ses marchés en attente à l'entrepôt sont perdus : ${dealsLost === 1 ? '1 unité' : `${dealsLost} unités`}.`);
  // What the liquidation of its accounts does: the stock sold, the creditors paid with its cash by rank, what is left of a debt, the cash given back to the city.
  for (const { stockProceeds, paid, unpaid, surplusToCity, holdingLoss, bankCreditLost, cityLoansRepaid, depositsRepaid, depositsGuaranteed, depositsLost, refinancingLost } of accounts) {
    if (stockProceeds > 0) lines.push(`Son stock est vendu : ${formatEuro(stockProceeds)}.`);
    // A bank's own books: what it collects back, what it owes its depositors and the central bank.
    if (cityLoansRepaid > 0) lines.push(`La ville rembourse d'un coup ce qu'elle doit encore de ses prêts : ${formatEuro(cityLoansRepaid)}.`);
    if (depositsRepaid > 0) lines.push(`${formatEuro(depositsRepaid)} d'épargne sont rendus aux ménages avec sa caisse.`);
    if (depositsGuaranteed > 0) lines.push(`La ville garantit ${formatEuro(depositsGuaranteed)} d'épargne que sa caisse ne couvre pas.`);
    if (depositsLost > 0) lines.push(`Au-delà du plafond de la garantie, les épargnants perdent ${formatEuro(depositsLost)}.`);
    if (refinancingLost > 0) lines.push(`${formatEuro(refinancingLost)} de refinancement ne seront jamais remboursés : le prêteur perd cet argent.`);
    if (bankCreditLost > 0) lines.push(`${formatEuro(bankCreditLost)} de crédit ne seront jamais remboursés : le prêteur perd cet argent.`);
    for (const debt of paid) lines.push(`${formatEuro(debt.amount)} de ${debt.label.toLowerCase()} dus sont payés avec sa caisse.`);
    for (const debt of unpaid) {
      lines.push(debt.advancedByCity
        ? `La ville avance ${formatEuro(debt.amount)} de ${debt.label.toLowerCase()} que sa caisse ne couvre pas.`
        : `${formatEuro(debt.amount)} de ${debt.label.toLowerCase()} dus ne seront jamais payés : le créancier perd cet argent.`);
    }
    if (surplusToCity > 0) lines.push(`${formatEuro(surplusToCity)} de sa caisse reviennent à la ville.`);
    if (holdingLoss > 0) lines.push(`${formatEuro(holdingLoss)} du capital que la ville y avait mis sont perdus.`);
  }
  return lines;
}

/**
 * @typedef {object} DemolitionConsequences
 * @property {number} residents Inhabitants who leave (a house).
 * @property {number} workers Workers who lose their place (a workplace).
 * @property {Array<{ type: string, x: number, y: number }>} dependents Buildings that cannot work without it and go down with it (a hub).
 * @property {Array<{ debtorType: string | null, label: string, amount: number }>} abandoned Debts owed to it, released (`debtorType` is null when that building is gone too).
 * @property {number} savingsReturned The savings the bank gives back to a house, in euros.
 * @property {number} dealsLost The units of merchant deals of a house that wait in the warehouses and leave with it.
 * @property {Array<{ stockProceeds: number, surplusToCity: number, holdingLoss: number, paid: Array<{ label: string, amount: number }>,
 *   unpaid: Array<{ label: string, amount: number, advancedByCity: boolean }>, bankCreditLost: number, cityLoansRepaid: number, depositsRepaid: number,
 *   depositsGuaranteed: number, refinancingLost: number }>} accounts What the liquidation of each of its accounts does (see LiquidateDemolishedBuilding.preview).
 */

/**
 * Asked before the buildings of a selection are demolished, one question for all of them: for each, what it brings down, or that it brings down nothing. The
 * accounting part is the accounting's own preview of what the demolition writes, so the player reads what will really be done. "No" spares the whole selection
 * (the player can draw it again, more carefully).
 * @param {Array<{ type: string, x: number, y: number } & DemolitionConsequences>} entries The buildings about to go, with what each brings down.
 * @returns {Promise<boolean>} true when the player confirms.
 */
export function confirmDemolition(entries) {
  const linesOf = entries.map(demolitionConsequenceLines);
  const single = entries.length === 1;
  const none = 'aucune conséquence pour l\'emploi, la population ni les comptes';
  return confirmModal({
    title: single ? `Démolir « ${buildingName(entries[0].type)} » ?` : `Démolir ${entries.length} bâtiments ?`,
    message: linesOf.some((lines) => lines.length > 0)
      ? 'Voici ce que cette démolition provoque :'
      : `Cette démolition n'a ${none}.`,
    // One building: each consequence is a line. Several: each building is a line with its name in bold, then what it brings down, one consequence per line.
    items: single
      ? linesOf[0]
      : entries.map((entry, index) => ({
        label: `${buildingName(entry.type)} (${entry.x}, ${entry.y})`,
        text: linesOf[index].join('\n') || `${none.charAt(0).toUpperCase()}${none.slice(1)}.`,
      })),
    confirmLabel: 'Démolir',
    cancelLabel: 'Annuler',
  });
}

/**
 * Said when the player tries to demolish a building the catalog forbids to demolish (`undemolishable`: the mayor's house). The words say what it holds for the
 * player, from the catalog (the building's name, the owner skill's name), as the refusals of a placement do.
 * @param {string} buildingType The refused building's catalog id.
 */
export function showDemolitionRefusedNotification(buildingType) {
  const name = getBuildingDisplayName(buildingType);
  showFlashToast('warning', `« ${name} » ne se démolit pas.`, {
    title: `« ${name} » ne se démolit pas`,
    message: `C'est ce qui fait de vous un **${getSkillDisplay(OWNER_SKILL).label.toLowerCase()}** et qui ouvre la construction de toutes les autres maisons.`,
  });
}

/**
 * A hub was demolished and took down the buildings that depended on it.
 * @param {string} hubType The demolished hub's catalog id.
 * @param {Array<{ x: number, y: number }>} destroyed
 */
export function showHubCascadeNotification(hubType, destroyed = []) {
  if (!destroyed.length) return;

  const names = namesOfDependents(hubType).join(', ');
  showFlashToast('warning', `« ${buildingName(hubType)} » démoli, et ${destroyed.length} autre${destroyed.length > 1 ? 's' : ''} avec lui.`, {
    title: `Détruits avec « ${buildingName(hubType)} »`,
    message: `Ils ne pouvaient pas travailler sans lui (${names}) :\n${destroyed.map(({ x, y }) => `- 🏚️ case (${x}, ${y})`).join('\n')}`,
  });
}

/**
 * @param {object} _capabilities
 * @param {number} requestedSize
 * @param {number} maxSafeSize
 */
export function showWebGLResourceWarning(_capabilities, requestedSize, maxSafeSize) {
  const warningKey = `webgl-warning-dismissed-${maxSafeSize}`;
  if (localStorage.getItem(warningKey) === 'true') {
    return;
  }

  const simpleMessage =
    requestedSize > maxSafeSize
      ? `Taille réduite à ${maxSafeSize}×${maxSafeSize} (limite système)`
      : `Taille maximale recommandée : ${maxSafeSize}×${maxSafeSize}`;

  showWarningToast(simpleMessage, { timeout: 6000 });
  try {
    localStorage.setItem(warningKey, 'true');
  } catch {
    /* ignore */
  }
}

/** Why a house lost its standing, by the kind of tier requirement that stopped holding. */
const UNMET_REQUIREMENT_LABELS = {
  demandMet: () => `manque de ${goodLabel(getResourceStockShape().totalKey).toLowerCase()}`,
  goodsVariety: () => 'alimentation trop peu variée',
  roadAccess: () => 'plus de route',
  population: () => 'population insuffisante',
  serviceCoverage: (category) => `plus de ${goodLabel(category).toLowerCase()}`,
};

/**
 * "12 habitants nous quittent car le standing a changé (nourriture insuffisante)".
 * With a `reason` (DepartureCauseCatalog.js), a group moved out: "6 habitants nous quittent : personne n’y avait d’emploi payé".
 * @param {{ count: number, reason?: string, unmet?: Array<{ kind: string, category?: string }> }} departure
 * @returns {string}
 */
export function buildPopulationDepartureMessage({ count, reason, unmet = [] }) {
  const reasons = [
    ...new Set(unmet.map(({ kind, category }) => UNMET_REQUIREMENT_LABELS[kind]?.(category)).filter(Boolean)),
  ];
  const who = count > 1 ? `${count} habitants nous quittent` : '1 habitant nous quitte';
  if (reason) return `${who} : ${reason}`;
  return `${who} car le standing a changé${reasons.length > 0 ? ` (${reasons.join(', ')})` : ''}`;
}

/** @param {{ count: number }} arrival */
export function showPopulationArrivalNotification({ count }) {
  showInfoToast(`${count} habitant${count > 1 ? 's s’installent' : ' s’installe'} en ville`, { timeout: 4000 });
}

/** An explorer has convinced a group: the house they chose says when they come. @param {{ count: number, houseType: string, cityId: string }} booking */
export function showPlaceBookedNotification({ count, houseType, cityId }) {
  const { emoji, words } = originOf({ by: 'explorer', cityId });
  showInfoToast(`${emoji} ${count} habitants, ${words}, réservent une maison « ${buildingName(houseType)} »`, { timeout: 5000 });
}

/** @param {{ count: number, reason?: string, unmet?:Array<{ kind: string, category?: string }> }} departure */
export function showPopulationDepartureNotification(departure) {
  showWarningToast(buildPopulationDepartureMessage(departure), { timeout: 6000 });
}
