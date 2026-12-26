import { freeActivityOf } from '../../../../shared/population/FreeActivityCatalog.js';
import { FOUNDER_POSTS } from '../../../../shared/population/FounderPostCatalog.js';
import { SITE_WAITS } from '../../../../shared/construction-catalog/ConstructionSiteCatalog.js';
import { buildingIconHtml, buildingName } from '../../shell/CatalogVocabulary.js';
import { html, raw } from '../../shell/safeHtml.js';

/**
 * The staffing board, DOM only: the priority boxes one under the other, and in each the blocks of its types of workplace. A block is moved by its grip, with the
 * mouse or a finger (pointer events), or with the up and down arrows once the grip is focused; its two buttons open and close posts.
 *
 * After the workplaces of a social category come its free activities (FreeActivityCatalog.js): the same blocks, for those who find no job.
 *
 * The founders' tab has their posts in place of the types of workplace: same blocks, named by FounderPostCatalog.js. The sites' tab has the construction sites, which have no
 * posts to open: how far each is stands there instead.
 *
 * @typedef {'workplaces' | 'founders' | 'sites'} BoardKind
 * @typedef {{ type: string, priority: number, buildingType: string, percent: number, builders: number, waiting: string | null }} SiteBlock `type`: the id of the site
 * @typedef {{ type: string, priority: number, limit: number | null, buildings: number | null, workerNeed: number, open: number, workers: number }} StaffingBlock
 */

/** The tab of the construction sites: who builds them is shared out by their boxes, as the workers are by the workplaces'. */
export const SITES_TAB = 'sites';

/** How close to the edge of the scrolled panel a dragged block makes it scroll, and by how much at each move. */
const SCROLL_EDGE = 48;
const SCROLL_STEP = 14;

/** @param {string} tag @param {string} className @param {string} [text] */
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, label, key) {
  const node = element('button', className, text);
  node.type = 'button';
  node.setAttribute('aria-label', label);
  // What is focused is found again after the board is drawn anew.
  node.dataset.key = key;
  return node;
}

const plural = (count) => (count > 1 ? 's' : '');

const SITE_WAIT_LABELS = Object.freeze({
  [SITE_WAITS.builders]: 'Attend des bâtisseurs',
  [SITE_WAITS.goods]: 'Attend des matériaux',
  [SITE_WAITS.money]: 'Attend de l’argent',
});

function siteState({ waiting, builders }) {
  if (waiting === null) return builders > 0 ? `${builders} bâtisseur${plural(builders)} au travail` : 'Commence demain';
  const label = SITE_WAIT_LABELS[waiting];
  if (!label) throw new Error(`[staffing] a site waits for "${waiting}", which the board cannot say`);
  return label;
}

/** What a block says of itself: a founders' post, a construction site, or the buildings of a type. */
function wordsOf(block, kind) {
  if (kind === 'sites') return { name: buildingName(block.buildingType), icon: html`${raw(buildingIconHtml(block.buildingType))}`, need: `${block.percent} %`, detail: siteState(block) };
  if (kind === 'founders') {
    const post = FOUNDER_POSTS[block.type];
    if (!post) throw new Error(`[staffing] ${block.type} is not a founders' post of the catalog`);
    return { name: post.label, icon: html`${post.emoji}`, need: `${block.workerNeed} au plus`, detail: post.detail };
  }
  const activity = freeActivityOf(block.type);
  if (activity) return { name: activity.label, icon: html`${activity.emoji}`, need: 'sans salaire', detail: activity.detail };
  return { name: buildingName(block.type), icon: html`${raw(buildingIconHtml(block.type))}`, need: `${block.workerNeed} requis`, detail: `${block.buildings} bâtiment${plural(block.buildings)}` };
}

/**
 * @param {StaffingBlock | SiteBlock} block
 * @param {{ onMove: (type: string, box: number) => void, onLimit: (type: string, limit: number | null) => void }} actions
 */
function blockElement(block, actions, boxes, kind) {
  const { name, icon: iconMarkup, need, detail } = wordsOf(block, kind);
  // Nobody is missing at a post that is no job.
  const unpaid = kind === 'founders' || block.buildings === null;
  const node = element('div', 'staffing-block');
  node.dataset.type = block.type;

  const grip = button('staffing-block__grip', '⠿', `${name}, priorité ${block.priority} : glisser, ou flèches haut et bas, pour changer de priorité`, `${block.type}:grip`);
  grip.addEventListener('keydown', (event) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const box = block.priority + step;
    if (box >= 1 && box <= boxes) actions.onMove(block.type, box);
  });

  const icon = element('span', 'staffing-block__icon');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = html`${raw(iconMarkup)}`;

  // All the posts of the type, whatever the player opens: beside the open ones, it tells a limited type from a fully open one.
  const title = element('div', 'staffing-block__title');
  title.append(element('span', 'staffing-block__name', name), element('span', 'staffing-block__need', need));
  const count = element('span', 'staffing-block__count', detail);

  if (kind === 'sites') {
    node.append(grip, icon, title, count);
    return node;
  }

  const hired = element('span', `staffing-block__hired${!unpaid && block.workers < block.open ? ' is-short' : ''}`, `${block.workers} / ${block.open}`);
  hired.title = `${block.workers} ${kind === 'founders' ? 'fondateur' : unpaid ? 'habitant' : 'embauché'}${plural(block.workers)} pour ${block.open} place${plural(block.open)}`;

  const less = button('staffing-block__step', '−', `${name} : fermer un poste`, `${block.type}:less`);
  less.disabled = block.open === 0;
  less.addEventListener('click', () => actions.onLimit(block.type, block.open - 1));
  const more = button('staffing-block__step', '+', `${name} : ouvrir un poste`, `${block.type}:more`);
  more.disabled = block.open === block.workerNeed;
  // Every post open again is "no limit": the posts of the buildings built later are open too.
  more.addEventListener('click', () => actions.onLimit(block.type, block.open + 1 === block.workerNeed ? null : block.open + 1));
  const posts = element('div', 'staffing-block__posts');
  posts.append(hired, less, more);

  node.append(grip, icon, title, count, posts);
  return node;
}

function boxLabel(box, boxes) {
  if (box === 1) return 'Servie en premier';
  if (box === boxes) return 'Servie en dernier';
  return '';
}

/**
 * @param {HTMLElement} container
 * @param {{ boxes: number, blocks: ReadonlyArray<StaffingBlock | SiteBlock>, kind: BoardKind }} board the blocks of the tab on screen, and what they are
 * @param {Parameters<typeof blockElement>[1]} actions
 */
export function renderStaffingBoard(container, { boxes, blocks, kind }, actions) {
  const focused = container.contains(document.activeElement) ? document.activeElement.dataset.key : null;

  if (blocks.length === 0) {
    container.replaceChildren(element('p', 'staffing-empty', kind === 'sites' ? 'Aucun chantier ouvert dans ce hameau.' : 'Aucun bâtiment de ce groupe à pourvoir dans ce hameau.'));
    return;
  }
  container.replaceChildren(...Array.from({ length: boxes }, (_, index) => {
    const box = index + 1;
    const node = element('section', 'staffing-box');
    node.dataset.box = String(box);
    node.setAttribute('aria-label', `Priorité ${box}`);
    const head = element('div', 'staffing-box__head');
    head.append(element('span', 'staffing-box__rank', String(box)), element('span', 'staffing-box__label', boxLabel(box, boxes)));
    const content = element('div', 'staffing-box__blocks');
    content.append(...blocks.filter((block) => block.priority === box).map((block) => blockElement(block, actions, boxes, kind)));
    node.append(head, content);
    return node;
  }));

  if (focused) container.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}

/**
 * Makes the blocks movable from box to box. Set once on the board's container: it outlives each drawing.
 * @param {HTMLElement} container
 * @param {{ onDrop: (type: string, box: number) => void, onEnd: () => void }} handlers `onEnd` runs when a drag ends without moving the block to another box
 * @returns {{ held: () => boolean }} whether a block is dragged or a button pressed: the board must not be drawn anew under the pointer (a click would be lost)
 */
export function makeBlocksDraggable(container, { onDrop, onEnd }) {
  let drag = null;
  let pressed = false;
  container.addEventListener('pointerdown', () => { pressed = true; });
  for (const end of ['pointerup', 'pointercancel']) {
    // The click comes after the pointer is lifted.
    window.addEventListener(end, () => { setTimeout(() => { pressed = false; }); });
  }

  const boxUnder = (x, y) => document.elementsFromPoint(x, y).find((node) => node.classList.contains('staffing-box') && container.contains(node)) ?? null;
  const target = (box) => {
    if (drag.box === box) return;
    drag.box?.classList.remove('is-target');
    box?.classList.add('is-target');
    drag.box = box;
  };
  const finish = (dropped) => {
    const { block, box, from } = drag;
    target(null);
    block.classList.remove('is-dragged');
    block.style.transform = '';
    drag = null;
    pressed = false;
    if (dropped && box && box.dataset.box !== from) onDrop(block.dataset.type, Number(box.dataset.box));
    else onEnd();
  };

  container.addEventListener('pointerdown', (event) => {
    const grip = event.target.closest('.staffing-block__grip');
    if (!grip || drag || event.button !== 0) return;
    const block = grip.closest('.staffing-block');
    const scroller = container.closest('.administrator-panel-content');
    if (!scroller) throw new Error('[staffing] the board is not in the administrator panel: nothing scrolls while a block is dragged');
    drag = { pointer: event.pointerId, block, scroller, x: event.clientX, y: event.clientY + scroller.scrollTop, from: block.closest('.staffing-box').dataset.box, box: null };
    container.setPointerCapture(event.pointerId);
    block.classList.add('is-dragged');
  });
  container.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.pointer) return;
    const { block, scroller } = drag;
    const edges = scroller.getBoundingClientRect();
    if (event.clientY < edges.top + SCROLL_EDGE) scroller.scrollTop -= SCROLL_STEP;
    else if (event.clientY > edges.bottom - SCROLL_EDGE) scroller.scrollTop += SCROLL_STEP;
    // The block follows the pointer, the scroll made meanwhile included.
    block.style.transform = `translate(${event.clientX - drag.x}px, ${event.clientY + scroller.scrollTop - drag.y}px)`;
    target(boxUnder(event.clientX, event.clientY));
  });
  container.addEventListener('pointerup', (event) => {
    if (event.pointerId === drag?.pointer) finish(true);
  });
  container.addEventListener('pointercancel', (event) => {
    if (event.pointerId === drag?.pointer) finish(false);
  });

  return { held: () => pressed || drag !== null };
}
