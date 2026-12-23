import { buildingName, goodAmount, goodIcon, goodLabel } from '../../../shell/CatalogVocabulary.js';
import { confirmModal } from '../../../shell/ConfirmModal.js';
import { getResourceCategoryColors } from '../../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { surplusCells, surplusChoices } from '../../presenters/formats/hubOrdersFormat.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * Where the surplus of a good goes: its cells on top, the free cells of each other hub under them, to tick. A ticked cell fills with the good and one leaves the top.
 * @param {{ move: { good: string, units: number, perDay: number, hubs: ReadonlyArray<object> }, cellSize: number }} params
 * @returns {Promise<Array<{ toId: string, units: number }> | null>} null when the player gives up
 */
export async function askWhereSurplusGoes({ move, cellSize }) {
  const { good, units, perDay } = move;
  const { source, hubs } = surplusCells(move, cellSize);
  const icon = goodIcon(good);
  const colors = getResourceCategoryColors(good);
  const ticked = new Map(hubs.map((hub) => [hub.id, new Set()]));
  const choices = () => surplusChoices(units, hubs.map((hub) => ({ toId: hub.id, units: [...ticked.get(hub.id)].reduce((sum, index) => sum + hub.cells[index], 0) })));
  const sentUnits = () => choices().reduce((sum, choice) => sum + choice.units, 0);

  const root = el('div', 'surplus');
  root.style.setProperty('--good', colors.pale);
  root.style.setProperty('--edge', colors.dark);

  const from = el('section', 'surplus-hub');
  const fromHead = el('div', 'surplus-hub__head');
  const count = el('strong', 'surplus-hub__count');
  count.setAttribute('aria-live', 'polite');
  fromHead.append(el('h3', 'surplus-hub__name', 'À déplacer'), count);
  const sourceGrid = el('div', 'surplus-cells');
  sourceGrid.setAttribute('aria-hidden', 'true');
  sourceGrid.append(...source.map(() => el('span', 'surplus-cell is-full', icon)));
  from.append(fromHead, sourceGrid);
  const arrow = el('div', 'surplus-arrow', '↓');
  arrow.setAttribute('aria-hidden', 'true');
  root.append(from, arrow);

  let confirmButton = null;
  const buttons = [];
  const draw = () => {
    const sent = sentUnits();
    const all = sent >= units;
    for (const { hubId, index, button } of buttons) {
      const on = ticked.get(hubId).has(index);
      button.classList.toggle('is-full', on);
      button.setAttribute('aria-pressed', String(on));
      button.textContent = on ? icon : '';
      button.disabled = !on && all;
    }
    const gone = all ? source.length : Math.floor(sent / cellSize);
    [...sourceGrid.children].forEach((cell, index) => cell.classList.toggle('is-gone', index >= source.length - gone));
    count.textContent = `${sent} / ${units}`;
    if (!confirmButton) return;
    confirmButton.disabled = sent === 0;
    const days = Math.ceil(sent / perDay);
    confirmButton.textContent = sent === 0 ? 'Déplacer' : `🚚 Déplacer ${sent} · ${days} jour${days > 1 ? 's' : ''}`;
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
      else for (let index = 0; index < hub.cells.length && sentUnits() < units; index += 1) own.add(index);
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
    root.append(block);
  }

  const agreed = await confirmModal({
    title: `${icon} ${goodLabel(good)} : vider le surplus`,
    message: '',
    content: root,
    confirmLabel: 'Déplacer',
    cancelLabel: 'Annuler',
    onOpen: ({ confirm }) => {
      confirmButton = confirm;
      draw();
    },
  });
  return agreed ? choices() : null;
}
