/**
 * The Résumé tab — view layer (DOM only): what is wrong (or that nothing is), the figures to know as cards that open their tab, and the goods that are missing.
 */

import { BUILDING_INFO_TAB_IDS } from '../buildingInfoTabCatalog.js';
import { activateBuildingInfoTab } from '../layout/buildingInfoLayout.js';
import { renderProblemsView } from './problemsInfoView.js';
import { fillText, missingGoodsElement, stockFillBar } from './stockGridView.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** Opens a tab and moves the keyboard focus to it: the button pressed goes out of sight with the summary. */
function openTab(tabId) {
  activateBuildingInfoTab(tabId);
  document.getElementById(`tab-${tabId}`)?.focus({ preventScroll: true });
}

/** @param {import('../presenters/formats/buildingSummaryFormat.js').SummaryCard} card */
function cardElement(card) {
  const node = el('button', `building-summary__card building-summary__card--${card.tone}`);
  node.type = 'button';
  node.append(
    el('span', 'building-summary__card-label', `${card.icon} ${card.label}`.trim()),
    el('strong', 'building-summary__card-value', card.fill ? fillText(card.fill) : card.value),
  );
  if (card.note) node.append(el('span', 'building-summary__card-note', card.note));
  if (card.fill && card.fill.capacity !== null) node.append(stockFillBar(card.fill));
  node.addEventListener('click', () => openTab(card.tabId));
  return node;
}

/** The first line: all is well, or what is not. Messages alone are not a problem, but they are not silence either. */
function verdictText({ problems, moreProblems, messages }) {
  const count = problems.length + moreProblems;
  if (count > 0) return `⚠️ ${count} problème${count > 1 ? 's' : ''}`;
  return messages > 0 ? '💬 Aucun problème, mais un message à lire' : '✅ Tout va bien';
}

/**
 * @param {HTMLElement} container
 * @param {ReturnType<typeof import('../presenters/formats/buildingSummaryFormat.js').formatBuildingSummaryModel> | null} model
 */
export function renderBuildingSummaryView(container, model) {
  container.replaceChildren();
  if (!model) return;
  const root = el('div', 'building-summary');

  const verdict = el('section');
  verdict.append(el('h3', 'building-summary__verdict', verdictText(model)));
  if (model.problems.length > 0) {
    const problems = el('div');
    // The same lines as the Problèmes tab, without the headings of its groups.
    renderProblemsView(problems, { groups: [{ title: null, lines: model.problems }] });
    const more = el('button', 'building-summary__more', model.moreProblems > 0 ? `Voir les ${model.moreProblems} autres` : 'Voir le détail');
    more.type = 'button';
    more.addEventListener('click', () => openTab(BUILDING_INFO_TAB_IDS.problems));
    verdict.append(problems, more);
  }
  root.append(verdict);

  if (model.cards.length > 0) {
    const cards = el('div', 'building-summary__cards');
    cards.append(...model.cards.map(cardElement));
    root.append(cards);
  }
  if (model.missing.length > 0) root.append(missingGoodsElement(model.missing, 'En rupture'));
  container.append(root);
}
