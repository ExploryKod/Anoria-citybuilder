import { buildingName, goodAmount, goodIcon, goodLabel } from '../../../shell/CatalogVocabulary.js';
import { confirmModal } from '../../../shell/ConfirmModal.js';
import { getResourceCategoryColors } from '../../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { surplusCells, surplusChoices, surplusFigures } from '../../presenters/formats/hubOrdersFormat.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** The figures of one company, a label over its value. @param {HTMLElement} list @param {ReadonlyArray<{ label: string, value: string, tone?: 'up' | 'down' }>} figures */
function drawFigures(list, figures) {
  list.replaceChildren(...figures.map(({ label, value, tone }) => {
    const pair = el('div', 'surplus-figure');
    pair.append(el('dt', null, label), el('dd', tone ? `is-${tone}` : null, value));
    return pair;
  }));
}

/**
 * Where the surplus of a good goes: its cells on top, the free cells of each other hub under them, to tick. A ticked cell fills with the good and one leaves the top.
 * The hubs are companies: under each, what the sale brings or costs it, and what the good will sell for next. A cell its hub cannot pay for cannot be ticked.
 * @param {object} params
 * @param {{ good: string, units: number, perDay: number, hubs: ReadonlyArray<object> }} params.move
 * @param {number} params.cellSize
 * @param {{ cash: Record<string, number>, forecast: Function } | null} params.quote QuoteHubTransfer's; null for a deal, which has no price
 * @returns {Promise<Array<{ toId: string, units: number }> | null>} null when the player gives up
 */
export async function askWhereSurplusGoes({ move, cellSize, quote }) {
  const { good, units, perDay } = move;
  const { source, hubs } = surplusCells(move, cellSize);
  const icon = goodIcon(good);
  const colors = getResourceCategoryColors(good);
  const ticked = new Map(hubs.map((hub) => [hub.id, new Set()]));
  /** What the ticked cells carry, with one more when it is given. */
  const choices = (more = null) =>
    surplusChoices(units, hubs.map((hub) => {
      const own = more?.hubId === hub.id ? [...ticked.get(hub.id), more.index] : [...ticked.get(hub.id)];
      return { toId: hub.id, units: own.reduce((sum, index) => sum + hub.cells[index], 0) };
    }));
  const sentUnits = () => choices().reduce((sum, choice) => sum + choice.units, 0);
  const canPay = (hubId, index) => quote === null || quote.forecast(choices({ hubId, index })).affordable;

  const root = el('div', 'surplus');
  root.style.setProperty('--good', colors.pale);
  root.style.setProperty('--edge', colors.dark);

  const from = el('section', 'surplus-hub');
  const fromHead = el('div', 'surplus-hub__head');
  const count = el('strong', 'surplus-hub__count');
  count.setAttribute('aria-live', 'polite');
  fromHead.append(el('h3', 'surplus-hub__name', quote ? 'À vendre' : 'À déplacer'), count);
  const sourceGrid = el('div', 'surplus-cells');
  sourceGrid.setAttribute('aria-hidden', 'true');
  sourceGrid.append(...source.map(() => el('span', 'surplus-cell is-full', icon)));
  const sellerFigures = el('dl', 'surplus-figures');
  from.append(fromHead, sourceGrid);
  if (quote) from.append(sellerFigures);
  const arrow = el('div', 'surplus-arrow', '↓');
  arrow.setAttribute('aria-hidden', 'true');
  root.append(from, arrow);

  const verb = quote ? 'Vendre' : 'Déplacer';
  let confirmButton = null;
  const buttons = [];
  const buyerParts = new Map();
  const draw = () => {
    const sent = sentUnits();
    const all = sent >= units;
    const short = new Set();
    for (const { hubId, index, button } of buttons) {
      const on = ticked.get(hubId).has(index);
      const paid = on || all || canPay(hubId, index);
      if (!paid) short.add(hubId);
      button.classList.toggle('is-full', on);
      button.setAttribute('aria-pressed', String(on));
      button.textContent = on ? icon : '';
      button.disabled = !on && (all || !paid);
    }
    const gone = all ? source.length : Math.floor(sent / cellSize);
    [...sourceGrid.children].forEach((cell, index) => cell.classList.toggle('is-gone', index >= source.length - gone));
    count.textContent = `${sent} / ${units}`;
    if (quote) {
      const figures = surplusFigures(quote, choices());
      drawFigures(sellerFigures, figures.seller);
      for (const [hubId, { list, poor }] of buyerParts) {
        drawFigures(list, figures.buyers[hubId]);
        poor.hidden = !short.has(hubId);
      }
    }
    if (!confirmButton) return;
    confirmButton.disabled = sent === 0;
    const days = Math.ceil(sent / perDay);
    confirmButton.textContent = sent === 0 ? verb : `🚚 ${verb} ${sent} · ${days} jour${days > 1 ? 's' : ''}`;
  };

  for (const hub of hubs) {
    const block = el('section', 'surplus-hub');
    const head = el('div', 'surplus-hub__head');
    const name = el('h3', 'surplus-hub__name', buildingName(hub.type));
    name.append(el('span', 'surplus-hub__far', `distance ${hub.distance}`));
    const fill = el('button', 'surplus-hub__all', 'Remplir');
    fill.type = 'button';
    fill.setAttribute('aria-label', `Remplir ${buildingName(hub.type)}, distance ${hub.distance}, ou tout enlever`);
    fill.addEventListener('click', () => {
      const own = ticked.get(hub.id);
      if (own.size > 0) own.clear();
      else for (let index = 0; index < hub.cells.length && sentUnits() < units && canPay(hub.id, index); index += 1) own.add(index);
      draw();
    });
    head.append(name, fill);
    const grid = el('div', 'surplus-cells');
    hub.cells.forEach((amount, index) => {
      const button = el('button', 'surplus-cell');
      button.type = 'button';
      button.setAttribute('aria-label', `${goodAmount(good, amount)}, case ${index + 1}`);
      button.addEventListener('click', () => {
        const own = ticked.get(hub.id);
        if (!own.delete(index)) own.add(index);
        draw();
      });
      buttons.push({ hubId: hub.id, index, button });
      grid.append(button);
    });
    block.append(head, grid);
    if (quote) {
      const list = el('dl', 'surplus-figures');
      const poor = el('p', 'surplus-hub__poor', '💰 Pas assez d’argent pour plus');
      buyerParts.set(hub.id, { list, poor });
      block.append(list, poor);
    }
    root.append(block);
  }
  if (quote) root.append(el('p', 'surplus-note', 'Prévision aux prix du jour. Payé à la fin du mois.'));

  const agreed = await confirmModal({
    title: `${icon} ${goodLabel(good)} : vider le surplus`,
    message: '',
    content: root,
    confirmLabel: verb,
    cancelLabel: 'Annuler',
    onOpen: ({ confirm }) => {
      confirmButton = confirm;
      draw();
    },
  });
  return agreed ? choices() : null;
}
