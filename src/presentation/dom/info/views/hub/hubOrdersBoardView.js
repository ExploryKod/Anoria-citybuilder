/**
 * The orders of a hub, DOM only: the ranked lines on top, whose place is kept in their order, the others under them. A line is moved by its grip, with the mouse or a
 * finger (pointer events), or with the up and down arrows once the grip is focused.
 *
 * @typedef {import('../../presenters/formats/hubOrdersFormat.js').HubOrderRow} HubOrderRow
 * @typedef {{ onRank: (ids: string[]) => void, onMode: (id: string) => void, onCeiling: (id: string, steps: number) => void, onSurplus: (id: string) => void, onStop: (good: string) => void }} HubOrderActions
 */

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function button(className, text, label, key, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  // What is focused is found again after the board is drawn anew.
  node.dataset.key = key;
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

/** The ranked ids once `id` stands at `index` among them, or is no longer ranked (null). */
export function rankedWith(ids, id, index) {
  const others = ids.filter((one) => one !== id);
  return index === null ? others : [...others.slice(0, index), id, ...others.slice(index)];
}

/** The signs of what happens to a line: its state, what leaves. @param {HubOrderRow} row @param {HubOrderActions} actions */
function notesElement(row, actions) {
  const notes = el('div', 'hub-order__notes');
  if (row.state) {
    const state = el('span', `hub-order__state is-${row.state.tone}`);
    if (row.state.icon) {
      const sign = el('span', null, row.state.icon);
      sign.setAttribute('aria-hidden', 'true');
      state.append(sign, ' ');
    }
    state.append(row.state.text);
    notes.append(state);
  }
  if (row.moving) {
    const { units, state, good } = row.moving;
    const said = { moving: `🚚 ${units} en route`, blocked: `⚠️ ${units} bloqués : l’autre entrepôt est plein`, unpaid: `💰 ${units} bloqués : l’autre entrepôt ne peut pas payer` }[state];
    notes.append(
      el('span', `hub-order__state ${state === 'moving' ? 'is-wait' : 'is-none'}`, said),
      button('hub-order__action', 'Arrêter', `${row.name} : arrêter le déplacement`, `${row.id}:stop`, () => actions.onStop(good))
    );
  }
  if (row.surplus) {
    const send = button('hub-order__action hub-order__action--main', row.surplus.possible ? 'Vider le surplus' : 'Aucun entrepôt n’a de place', null, `${row.id}:surplus`, () => actions.onSurplus(row.id));
    send.disabled = !row.surplus.possible;
    notes.append(send);
  }
  return notes;
}

/** @param {HubOrderRow} row @param {string[]} ranked @param {HubOrderActions} actions */
function rowElement(row, ranked, actions) {
  const node = el('div', 'hub-order');
  node.dataset.line = row.id;

  const grip = button('hub-order__grip', '⠿', `${row.name}${row.rank ? `, priorité ${row.rank}` : ', sans priorité'} : glisser, ou flèches haut et bas`, `${row.id}:grip`);
  grip.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const at = ranked.indexOf(row.id);
    if (event.key === 'ArrowUp' && at !== 0) actions.onRank(rankedWith(ranked, row.id, at < 0 ? ranked.length : at - 1));
    if (event.key === 'ArrowDown' && at >= 0) actions.onRank(rankedWith(ranked, row.id, at === ranked.length - 1 ? null : at + 1));
  });

  const name = el('span', 'hub-order__name');
  if (row.rank) name.append(el('span', 'hub-order__rank', String(row.rank)));
  const icon = el('span', 'hub-order__icon', row.icon);
  icon.setAttribute('aria-hidden', 'true');
  name.append(icon, el('span', 'hub-order__label', row.name));

  const bar = el('span', 'hub-order__bar');
  bar.setAttribute('aria-hidden', 'true');
  bar.style.setProperty('--good', row.bar.color);
  const piece = (kind, width, left = 0) => {
    const span = el('span', `hub-order__${kind}`);
    span.style.left = `${left}%`;
    span.style.width = `${width}%`;
    return span;
  };
  bar.append(piece('share', row.bar.share), piece('held', row.bar.held), piece('leaving', row.bar.leaving, row.bar.held));

  const less = button('hub-order__step', '−', `${row.name} : baisser le plafond`, `${row.id}:less`, () => actions.onCeiling(row.id, -1));
  const more = button('hub-order__step', '+', `${row.name} : monter le plafond`, `${row.id}:more`, () => actions.onCeiling(row.id, 1));
  less.disabled = row.percent <= 10;
  more.disabled = row.percent >= 100;
  const percent = el('span', 'hub-order__percent', `${row.percent} %`);
  percent.title = 'Plafond : la part de l’entrepôt que ce bien peut remplir';
  const ceiling = el('span', 'hub-order__ceiling');
  ceiling.append(less, percent, more);
  const mode = button(`hub-order__mode hub-order__mode--${row.mode}`, row.modeLabel, `${row.name} : ${row.modeLabel}, changer`, `${row.id}:mode`, () => actions.onMode(row.id));

  node.append(grip, name, el('span', 'hub-order__figures', row.figures), bar, ceiling, mode);
  const notes = notesElement(row, actions);
  if (notes.childElementCount > 0) node.append(notes);
  return node;
}

/**
 * @param {HTMLElement} container
 * @param {ReturnType<typeof import('../../presenters/formats/hubOrdersFormat.js').formatHubOrders>} board
 * @param {HubOrderActions} actions
 */
export function renderHubOrdersBoard(container, { ranked, others, idle, blockers }, actions) {
  const focused = container.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const idleOpen = container.querySelector('.hub-orders__idle')?.open ?? false;
  const ids = ranked.map((row) => row.id);
  const rows = (list) => list.map((row) => rowElement(row, ids, actions));

  const first = el('section', 'hub-orders__zone');
  first.dataset.zone = 'ranked';
  first.append(el('h3', 'hub-orders__title', 'Prioritaires'));
  first.append(...(ranked.length > 0 ? rows(ranked) : [el('p', 'hub-orders__drop', 'Glissez un bien ici : sa place est gardée')]));
  if (blockers.length > 0) {
    const holding = el('p', 'hub-orders__blockers', '⏳ Places encore prises par ');
    holding.append(...blockers.map(({ icon, name, units }) => {
      const blocker = el('span', 'hub-orders__blocker', `${icon} ${units}`);
      blocker.title = `${name} : ${units}`;
      blocker.setAttribute('role', 'img');
      blocker.setAttribute('aria-label', blocker.title);
      return blocker;
    }));
    first.append(holding);
  }

  const rest = el('section', 'hub-orders__zone');
  rest.dataset.zone = 'others';
  rest.append(el('h3', 'hub-orders__title', 'Les autres'), el('p', 'hub-orders__hint', 'Se partagent le reste : premier arrivé, premier servi'), ...rows(others));
  if (idle.length > 0) {
    const more = el('details', 'hub-orders__idle');
    more.open = idleOpen;
    const summary = el('summary', null, `Pas en stock (${idle.length})`);
    summary.dataset.key = 'idle';
    more.append(summary, ...rows(idle));
    rest.append(more);
  }
  container.replaceChildren(first, rest);
  if (focused) container.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}

/** How close to the edge of the scrolled panel a dragged line makes it scroll, and by how much at each move. */
const SCROLL_EDGE = 48;
const SCROLL_STEP = 14;

function scrollerOf(node) {
  for (let up = node.parentElement; up; up = up.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(up).overflowY)) return up;
  }
  return document.scrollingElement;
}

/**
 * Makes the lines movable. Set once on the board's container: it outlives each drawing.
 * @param {HTMLElement} container
 * @param {(ids: string[]) => void} onRank the ranked ids once the line is dropped
 */
export function makeHubOrdersDraggable(container, onRank) {
  let drag = null;
  const rankedRows = () => [...container.querySelectorAll('[data-zone="ranked"] .hub-order')];
  const standing = () => rankedRows().filter((row) => row !== drag.row);

  /** Where the line would stand: its index among the ranked ones, or null among the others. */
  const place = (y) => {
    if (y > container.querySelector('[data-zone="ranked"]').getBoundingClientRect().bottom) return null;
    const rows = standing();
    const after = rows.findIndex((row) => {
      const box = row.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    return after < 0 ? rows.length : after;
  };
  const mark = (index) => {
    container.querySelectorAll('.is-target, .is-before, .is-after').forEach((node) => node.classList.remove('is-target', 'is-before', 'is-after'));
    if (index === undefined) return;
    container.querySelector(`[data-zone="${index === null ? 'others' : 'ranked'}"]`).classList.add('is-target');
    if (index === null) return;
    const rows = standing();
    if (rows[index]) rows[index].classList.add('is-before');
    else rows.at(-1)?.classList.add('is-after');
  };
  const finish = (dropped) => {
    const { row, index } = drag;
    mark(undefined);
    row.classList.remove('is-dragged');
    row.style.transform = '';
    drag = null;
    if (!dropped || index === undefined) return;
    const ids = rankedRows().map((one) => one.dataset.line);
    const next = rankedWith(ids, row.dataset.line, index);
    if (next.join() !== ids.join()) onRank(next);
  };

  container.addEventListener('pointerdown', (event) => {
    const grip = event.target.closest('.hub-order__grip');
    if (!grip || drag || event.button !== 0) return;
    const scroller = scrollerOf(container);
    drag = { pointer: event.pointerId, row: grip.closest('.hub-order'), scroller, x: event.clientX, y: event.clientY + scroller.scrollTop, index: undefined };
    container.setPointerCapture(event.pointerId);
    drag.row.classList.add('is-dragged');
  });
  container.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.pointer) return;
    const { row, scroller } = drag;
    const edges = scroller.getBoundingClientRect();
    if (event.clientY < edges.top + SCROLL_EDGE) scroller.scrollTop -= SCROLL_STEP;
    else if (event.clientY > edges.bottom - SCROLL_EDGE) scroller.scrollTop += SCROLL_STEP;
    row.style.transform = `translate(${event.clientX - drag.x}px, ${event.clientY + scroller.scrollTop - drag.y}px)`;
    drag.index = place(event.clientY);
    mark(drag.index);
  });
  container.addEventListener('pointerup', (event) => { if (event.pointerId === drag?.pointer) finish(true); });
  container.addEventListener('pointercancel', (event) => { if (event.pointerId === drag?.pointer) finish(false); });
}
