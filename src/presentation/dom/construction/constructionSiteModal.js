import { billedOf, needsOfSite, sitePercent, subsidyOf } from '../../../contexts/construction/application/queries/ReadConstructionSite.js';
import { formatEuro } from '../../../contexts/accounting/presentation/formatMoney.js';
import { siteCompanyTypes } from '../../../shared/building-catalog/siteCrewQueries.js';
import { DEFAULT_SITE_PRIORITY, TENT_SITE_KIND, SITE_GATHERING_RANGE, SITE_WAITS } from '../../../shared/construction-catalog/ConstructionSiteCatalog.js';
import { companyCanBuild, foundersCanBuild, kindOfSite, skillsToBuild } from '../../../shared/construction-catalog/constructionSiteQueries.js';
import { BUILDER_POST, FOUNDER_POSTS } from '../../../shared/population/FounderPostCatalog.js';
import { getSkillDisplay } from '../../../shared/population/skillCatalog.js';
import { FIRST_HOUSES_SKILL } from '../../../shared/population/socialCategoryCatalog.js';
import { howToHoldSkill } from '../shell/BuildingNotifications.js';
import { buildingName, goodIcon, goodLabel, namesOfBuildings } from '../shell/CatalogVocabulary.js';
import { confirmModal } from '../shell/ConfirmModal.js';
import { capitalNote, companyCanJoin } from './siteCost.js';

/** @typedef {import('../../../contexts/construction/domain/policies/SiteWorkPolicy.js').ConstructionSite} ConstructionSite */

/** What a site builds, in the player's words. @param {{ type: string, replaces: string | null }} site */
export const siteName = (site) => (kindOfSite(site) === TENT_SITE_KIND ? `${buildingName(site.type)} (tente)` : buildingName(site.type));

function howToFind(skill) {
  if (skill === FIRST_HOUSES_SKILL) {
    return `## Sans salaire\nMettez des **fondateurs** au poste « ${FOUNDER_POSTS[BUILDER_POST].plural} », ou des habitants **sans emploi** à cette activité.\n> administrator > work`;
  }
  const { label, emoji } = getSkillDisplay(skill);
  return [
    `## Avec une entreprise\nIl faut un ${siteCompanyTypes(skill).map((type) => `« **${buildingName(type)}** »`).join(' ou ')} et :`,
    '- 🛣️ une **route** qui y mène',
    '- 👷 un **organisateur** au travail',
    `- ${emoji} la compétence « **${label}** » : ${howToHoldSkill(skill)}`,
  ].join('\n');
}

/** How a site finds its builders: a part of a modal's text for each trade that can build it. @param {ConstructionSite} site */
export function howToFindBuilders(site) {
  if (!site.withCompany && companyCanJoin(kindOfSite(site))) return `${howToFind(FIRST_HOUSES_SKILL)}\n\n## Avec l’entreprise\nElle peut venir si vous l’autorisez sur la **fiche du chantier**. Elle facture son travail.`;
  return skillsToBuild(kindOfSite(site)).map(howToFind).join('\n\n');
}

function stateOf(site, { goods }) {
  if (site.workedTurn === site.orderedTurn) return 'Les travaux commencent **demain**.';
  switch (site.waiting) {
    case null:
      return `**${site.builders} bâtisseur${site.builders > 1 ? 's' : ''}** au travail aujourd’hui.`;
    case SITE_WAITS.builders:
      return `**Personne pour bâtir.**\n\n${howToFindBuilders(site)}`;
    case SITE_WAITS.goods: {
      const hubs = Object.keys(goods).map((good) => namesOfBuildings('hub', [good]).join(', '));
      return `**Matériaux introuvables** : il n’en reste pas dans la nature à moins de ${SITE_GATHERING_RANGE} cases, et celui qui bâtit ne peut pas en acheter (${[...new Set(hubs)].join(', ')}).`;
    }
    case SITE_WAITS.money:
      return site.payer === null
        ? '**Travaux arrêtés** : la ville n’a pas de quoi payer la journée de l’entreprise.'
        : '**Travaux arrêtés** : il manque de quoi payer la journée de l’entreprise, à celui qui fait bâtir ou à la ville pour son aide.';
    default:
      throw new Error(`[sites] a site waits for "${site.waiting}", which the screen cannot say`);
  }
}

/** What the works cost, and the capital the city leaves in the building once it stands. @param {ConstructionSite} site */
function costOf(site) {
  const kind = kindOfSite(site);
  const billed = `- 🧾 Déjà facturé : **${formatEuro(billedOf(site) / 100)}**`;
  const works = [];
  if (site.payer !== null) {
    const payer = site.payer.accountKind === 'particulier' ? 'Le **foyer** paie, avec le prêt de la ville.' : 'La **SCI des fondateurs** paie sur ses fonds.';
    const aid = site.subsidyPercent > 0 ? `\n- 🏛️ Part de la ville (**${site.subsidyPercent} %**) : **${formatEuro(subsidyOf(site) / 100)}** versés` : '';
    works.push(`- 📜 Devis : **${formatEuro(site.quote)}**\n${billed}${aid}`, `${payer} L’entreprise facture **jour après jour**.`);
  } else if (!foundersCanBuild(kind)) {
    works.push(`- 📜 Devis : **${formatEuro(site.quote)}**\n${billed}`, 'L’entreprise facture la ville **jour après jour**, selon le travail fait.');
  } else if (!site.withCompany) {
    if (site.companyWork > 0) works.push(billed, 'L’entreprise ne vient plus : le reste est **gratuit**.');
    else works.push('**Gratuit** : ceux qui bâtissent le font sans salaire, avec le bois et la pierre de la nature.');
    if (companyCanJoin(kind)) works.push(`Avec l’entreprise, ce serait **plus rapide**, pour **${formatEuro(site.quote)}** au plus.`);
  } else {
    works.push(`${billed}\n- 📜 Si l’entreprise faisait tout : **${formatEuro(site.quote)}**`, '**Gratuit** pour la part de ceux qui bâtissent sans salaire. L’entreprise facture la sienne **jour après jour**.');
  }
  const capital = capitalNote(site.type, kind);
  return ['## Prix des travaux', ...works, ...(capital ? ['## Capital de départ', `${capital} Il est versé **une seule fois**, quand le bâtiment est debout.`] : [])];
}

/** @param {ConstructionSite} site */
function textOf(site) {
  const needs = needsOfSite(site);
  const goods = Object.entries(needs.goods).map(([good, wanted]) => `- ${goodIcon(good)} ${goodLabel(good)} : ${site.goods[good] ?? 0} sur ${wanted}`);
  const builders = needs.skills.map((skill) => (skill === FIRST_HOUSES_SKILL
    ? 'Les **fondateurs** et les habitants **sans emploi** bâtissent sans salaire, si vous les y mettez. Qui a faim travaille moins.'
    : `« **${getSkillDisplay(skill).label}** » : les salariés de l’entreprise de chantier.`)).join('\n\n');
  return [
    stateOf(site, needs), ...costOf(site), '## Matériaux apportés', goods.join('\n'), `## Bâtisseurs (${needs.maxBuilders} au plus)`, builders,
  ].join('\n\n');
}

function progressBar(percent) {
  const row = document.createElement('div');
  row.className = 'construction-site-progress';
  const bar = document.createElement('progress');
  bar.max = 100;
  bar.value = percent;
  bar.setAttribute('aria-label', 'Avancement du chantier');
  const figure = document.createElement('strong');
  figure.textContent = `${percent} %`;
  row.append(bar, figure);
  return row;
}

/**
 * The sheet of a construction site: how far it is, what it lacks, and what the player can ask.
 * @param {ConstructionSite} site
 * @returns {Promise<'first' | 'company' | 'all' | 'cancel' | null>} what was asked: to put it in the first box (or back in the usual one), to call the company in (or keep it out), to see them all, to give it up
 */
export async function showConstructionSite(site) {
  let asked = null;
  const content = document.createElement('div');
  content.className = 'construction-site';
  const actions = document.createElement('div');
  actions.className = 'construction-site-actions';
  const buttons = [
    { action: 'first', label: site.priority === 1 ? `Remettre en priorité ${DEFAULT_SITE_PRIORITY}` : 'Mettre en priorité 1' },
    ...(foundersCanBuild(kindOfSite(site)) && companyCanBuild(kindOfSite(site)) && (site.withCompany || companyCanJoin(kindOfSite(site)))
      ? [{ action: 'company', label: site.withCompany ? 'Fondateurs seulement (gratuit)' : 'Faire venir l’entreprise (payant)' }]
      : []),
    { action: 'all', label: 'Ordonner les chantiers' },
    { action: 'cancel', label: 'Annuler le chantier' },
  ].map(({ action, label }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'modal-btn secondary';
    button.dataset.action = action;
    button.textContent = label;
    return button;
  });
  actions.append(...buttons);
  content.append(progressBar(sitePercent(site)), actions);
  await confirmModal({
    title: `Chantier : ${siteName(site)}`,
    message: textOf(site),
    content,
    confirmLabel: 'Fermer',
    cancelLabel: null,
    onOpen: ({ confirm }) => {
      for (const button of buttons) {
        button.addEventListener('click', () => {
          asked = button.dataset.action;
          confirm.click();
        });
      }
    },
  });
  return asked;
}

/** @param {ReadonlyArray<ConstructionSite>} sites @returns {Promise<boolean>} */
export function confirmSiteCancellation(sites) {
  const billed = sites.reduce((sum, site) => sum + billedOf(site), 0) / 100;
  return confirmModal({
    title: sites.length > 1 ? `Annuler ${sites.length} chantiers ?` : 'Annuler ce chantier ?',
    message: `${billed > 0 ? `Le travail déjà facturé est **perdu** : **${formatEuro(billed)}**. Le reste du devis ne sera pas demandé.\n\n` : ''}Les matériaux pas encore utilisés vont aux autres chantiers qui en manquent ; sans autre chantier, ils sont **perdus**.`,
    items: sites.length > 1 ? sites.map((site) => `${siteName(site)} (${sitePercent(site)} %)`) : [],
    confirmLabel: 'Annuler le chantier',
    cancelLabel: 'Continuer les travaux',
  });
}
