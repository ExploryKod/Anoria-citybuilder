/**
 * The stock grid — view layer (DOM only): how full the stock is, its cells, then the goods it holds and the ones it has none of. See stockGridFormat.js.
 */

import '../../styles/modals/stock-grid.css';

/** @typedef {import('../presenters/formats/stockGridFormat.js').StockSection} StockSection */

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** @param {{ total: number, capacity: number | null }} section @returns {string} */
export const fillText = ({ total, capacity }) => (capacity === null ? String(total) : `${total} / ${capacity}`);

/**
 * The bar of how full a stock is.
 * @param {{ total: number, capacity: number }} section
 */
export function stockFillBar({ total, capacity }) {
  const bar = el('span', 'stock-fill');
  bar.setAttribute('aria-hidden', 'true');
  const held = el('span', 'stock-fill__held');
  held.style.width = `${Math.min(100, (total / capacity) * 100)}%`;
  bar.append(held);
  return bar;
}

function cellElement(cell, cellSize) {
  const node = el('span', `stock-cell stock-cell--${cell.kind}`);
  if (cell.kind !== 'good') return node;
  const level = el('span', 'stock-cell__level');
  level.style.height = `${cell.fill * 100}%`;
  level.style.background = cell.color;
  node.append(level, el('span', 'stock-cell__icon', cell.icon), el('span', 'stock-cell__amount', cellSize === null ? String(cell.amount) : `${cell.amount}/${cellSize}`));
  return node;
}

/** @param {StockSection['held']} held @returns {HTMLElement} */
function heldGoodsElement(held) {
  const goods = el('ul', 'stock-goods');
  goods.setAttribute('aria-label', 'En stock');
  for (const good of held) {
    const item = el('li', good.overMax ? 'stock-good stock-good--over' : 'stock-good');
    const icon = el('span', 'stock-good__icon', good.icon);
    icon.setAttribute('aria-hidden', 'true');
    const words = el('span', 'stock-good__words');
    words.append(el('strong', 'stock-good__label', good.label), el('span', 'stock-good__amount', good.amountText));
    if (good.overMax) words.append(el('span', 'stock-good__origin', 'Au-dessus de son plafond'));
    words.append(...good.origins.map((origin) => el('span', 'stock-good__origin', origin)));
    item.append(icon, words);
    goods.append(item);
  }
  return goods;
}

function placeElement(cell) {
  const node = el('span', `stock-place stock-place--${cell.kind}`);
  if (cell.kind === 'free') return node;
  node.classList.toggle('is-reserved', cell.reserved);
  node.classList.toggle('is-leaving', cell.leaving);
  node.classList.toggle('is-dimmed', cell.dimmed);
  node.style.setProperty('--good', cell.color);
  node.style.setProperty('--edge', cell.edge);
  node.title = cell.title;
  node.textContent = cell.icon;
  return node;
}

/**
 * A hub as a grid of equal places seen from above, then what it holds in words.
 * @param {import('../presenters/formats/stockGridFormat.js').HubStockPlan} plan
 * @returns {HTMLElement}
 */
export function hubStockPlanElement(plan) {
  const root = el('section', 'stock-section');
  const free = plan.capacity - plan.total - plan.kept;
  const plural = (count) => (count > 1 ? 's' : '');
  const parts = [[free, 'libre'], [plan.kept, 'gardée']].filter(([count]) => count > 0);
  const room = parts.length === 0 ? 'Plein' : parts.map(([count, word], index) => `${count}${index === 0 ? ` place${plural(count)}` : ''} ${word}${plural(count)}`).join(' · ');
  const head = el('div', 'stock-section__head');
  head.append(el('h3', 'stock-section__title', room), el('strong', 'stock-section__total', fillText(plan)));

  // The places are the picture; the goods listed under them say the same in words.
  const places = el('div', 'stock-places');
  places.setAttribute('aria-hidden', 'true');
  places.style.setProperty('--columns', String(plan.columns));
  places.append(...plan.cells.map(placeElement));
  const picture = el('div', 'stock-plan');
  picture.append(places);
  root.append(head, picture);
  const key = el('ul', 'stock-key');
  const entry = (look, text) => {
    const item = el('li', 'stock-key__entry');
    if (look) item.append(el('span', `stock-key__sample stock-key__sample--${look}`));
    item.append(text);
    key.append(item);
  };
  entry('held', 'En stock');
  if (plan.cells.some((cell) => cell.reserved)) entry('reserved', 'En devenir : import attendu');
  if (plan.cells.some((cell) => cell.leaving)) entry('leaving', 'En trop : à libérer');
  if (plan.kept > 0) entry('kept', 'Place gardée');
  entry('free', 'Libre');
  entry(null, `Une case ≈ ${plan.cellSize} places`);
  root.append(key);

  for (const group of plan.groups) {
    const block = el('div', 'stock-group');
    if (group.title) {
      const title = el('div', 'stock-section__head');
      title.append(el('h4', `stock-group__title stock-group__title--${group.id}`, group.title), el('strong', 'stock-section__total', String(group.total)));
      block.append(title);
    }
    if (group.note) block.append(el('p', 'stock-section__note', group.note));
    if (group.held.length > 0) block.append(heldGoodsElement(group.held));
    root.append(block);
  }
  if (plan.missing.length > 0) root.append(missingGoodsElement(plan.missing, 'Rien en stock'));
  if (plan.lines.length > 0) {
    const lines = el('ul', 'stock-section__lines');
    lines.append(...plan.lines.map((line) => el('li', null, line)));
    root.append(lines);
  }
  return root;
}

/** @param {StockSection} section @returns {HTMLElement} */
export function stockSectionElement(section) {
  const root = el('section', 'stock-section');

  const head = el('div', 'stock-section__head');
  head.append(el('h3', 'stock-section__title', section.title), el('strong', 'stock-section__total', fillText(section)));
  root.append(head);
  if (section.capacity !== null) root.append(stockFillBar(section));

  if (section.cells.length > 0) {
    // The cells are the picture; the goods listed under them say the same in words.
    const grid = el('div', 'stock-grid');
    grid.setAttribute('aria-hidden', 'true');
    grid.append(...section.cells.map((cell) => cellElement(cell, section.cellSize)));
    root.append(grid);
  }

  if (section.held.length > 0) root.append(heldGoodsElement(section.held));

  if (section.missing.length > 0) root.append(missingGoodsElement(section.missing, 'Rien en stock'));

  return root;
}

/** @param {ReadonlyArray<{ icon: string, label: string }>} missing @param {string} title @returns {HTMLElement} */
export function missingGoodsElement(missing, title) {
  const wrap = el('div', 'stock-missing');
  const list = el('ul', 'stock-missing__list');
  list.setAttribute('aria-label', title);
  list.append(...missing.map((good) => el('li', 'stock-missing__good', `${good.icon} ${good.label}`)));
  wrap.append(el('h4', 'stock-missing__title', title), list);
  return wrap;
}

/**
 * The Stocks tab of a building: its sections one under the other, with a row of pills to keep one only when there are several.
 * @param {HTMLElement} container
 * @param {ReadonlyArray<StockSection> | null} sections
 */
export function renderStockTab(container, sections) {
  container.replaceChildren();
  if (!sections?.length) return;
  const body = el('div', 'stock-sections');
  const show = (sectionId) => body.replaceChildren(...sections.filter((section) => sectionId === null || section.id === sectionId).map(stockSectionElement));

  if (sections.length > 1) {
    const pills = el('div', 'building-info-view-pills');
    pills.setAttribute('role', 'group');
    pills.setAttribute('aria-label', 'Filtrer le stock');
    for (const { id, title } of [{ id: null, title: 'Tout' }, ...sections]) {
      const pill = el('button', 'building-info-view-pill', title);
      pill.type = 'button';
      pill.addEventListener('click', () => {
        for (const other of pills.children) {
          other.classList.toggle('is-active', other === pill);
          other.setAttribute('aria-pressed', String(other === pill));
        }
        show(id);
      });
      pills.append(pill);
    }
    container.append(pills, body);
    pills.firstElementChild.click();
    return;
  }
  container.append(body);
  show(null);
}
