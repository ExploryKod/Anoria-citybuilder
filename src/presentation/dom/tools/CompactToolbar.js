import {
  createToolButton,
  getDirectToolForCategory,
  getToolButtonInfosForCategory,
  getToolButtonInfoClustersForCategory,
  getButtonsUnactive,
  resolveIcon,
} from './ToolPanel.js';
import { attachBuildToolHoverPreview, hideBuildToolHoverPreview } from './BuildToolHoverPreview.js';
import { MOBILE_TOOLBAR_CATEGORIES } from './mobileToolbarCategories.js';
import { parsePlotTool, PLOT_ACTIONS } from '../../../shared/land-catalog/plotTools.js';
import { getLandUse } from '../../../shared/land-catalog/LandUseCatalog.js';
import { createModalFocusSession } from '../shell/modalFocus.js';
import { unfoldGroupOf } from '../shell/hudFoldGroup.js';
import { buildingIconHtml, buildingName } from '../shell/CatalogVocabulary.js';
import { getSessionGame } from '../../../composition/sessionRuntime.js';
import { getRequiredSkillForBuilding, getRequiredSkillLevelForBuilding, isAppointedWorkplace } from '../../../composition/employmentCatalog.js';
import { lowestHouseTierForWorkers } from '../../../shared/population/workforceQueries.js';
import { BUILDING_ASSETS, BUILDING_THEME_COLORS, BUILDING_THEME_LABELS, STAFF_LEVEL_COLORS } from '../../three/assets/buildingAssets.js';
import { raw } from '../shell/safeHtml.js';

/** Gap between build bar bottom edge and top of the round FAB container. */
const BUILD_BAR_GAP_PX = 8;
/**
 * A screen with no room for the open build bar AND the map to place on (it is the size that decides, not the touch): narrow, or very short. The bar steps
 * aside once a tool is chosen (see `closeForPlacement`); on a wider screen it stays open while the player builds.
 */
const NO_ROOM_FOR_BAR_QUERY = '(max-width: 1024px), (max-height: 500px)';
/** What a paging arrow moves its row by: most of what is in view, so that the last card seen stays in sight. */
const PAGE_SHARE = 0.75;
/** How the buildings of a pill are ordered: by theme (`button.theme`), or by the level that staffs them. A preference of the device. */
const SORTS = Object.freeze(['theme', 'level']);
const SORT_KEY = 'anoria.buildBarSort';
/** Over the house of the class, in both orders. */
const HOUSE_HEADING = 'Maison';
/** The pill the bar opens on. */
const FIRST_CATEGORY_ID = MOBILE_TOOLBAR_CATEGORIES[0].id;

/** @type {{
 *   invokeSetActiveTool?: (e: Event) => void,
 *   buttonStateManager?: { isEnabled?: (id: string) => boolean },
 * } | null} */
let deps = null;

/** @type {ResizeObserver | null} */
let fabResizeObserver = null;

let buildBarEl = null;
let fabsEl = null;
let pillsEl = null;
let listEl = null;
let sortEl = null;
let legendEl = null;
let closeBtn = null;
let activeCategoryId = FIRST_CATEGORY_ID;
let sort = SORTS[0];
/** One per row that scrolls sideways (the pills, the tools): sets its arrows to what is left to see on each side. */
const syncArrows = [];
let isOpen = false;
let keyboardHandlerBound = false;

/** @type {ReturnType<typeof createModalFocusSession> | null} */
let buildBarFocusSession = null;

/**
 * @param {boolean} open
 */
function setBuildBarDocumentState(open) {
  document.documentElement.classList.toggle('mobile-build-bar-open', open);
  window.dispatchEvent(new CustomEvent('anoria:mobile-build-bar-change', { detail: { open } }));
}

/**
 * @param {{
 *   invokeSetActiveTool?: (e: Event) => void,
 *   buttonStateManager?: object,
 * }} toolbarDeps
 */
export function initCompactToolbar(toolbarDeps) {
  deps = toolbarDeps;

  buildBarEl = document.getElementById('mobile-build-bar');
  fabsEl = document.querySelector('.legend-btns-container--mobile');
  pillsEl = buildBarEl?.querySelector('.mobile-build-bar__pills');
  listEl = buildBarEl?.querySelector('.mobile-build-bar__tools');
  sortEl = document.getElementById('mobile-build-bar-sort');
  legendEl = document.getElementById('mobile-build-bar-legend');
  closeBtn = document.getElementById('mobile-build-bar-close');

  mountRoadButton();

  if (!buildBarEl || !pillsEl || !listEl || !sortEl || !legendEl) {
    return { open, close, toggle, isOpen: () => isOpen };
  }

  buildPills();
  initSort();
  selectCategory(activeCategoryId);
  initPagingArrows(pillsEl);
  initPagingArrows(listEl);
  initBuildBarKeyboard();
  syncBuildBarAnchor();

  closeBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    close();
  });

  window.addEventListener('resize', () => {
    syncBuildBarAnchor();
    syncAllArrows();
  });
  window.addEventListener('orientationchange', () => {
    requestAnimationFrame(() => {
      syncBuildBarAnchor();
      syncAllArrows();
    });
  });

  if (typeof ResizeObserver !== 'undefined' && fabsEl) {
    fabResizeObserver = new ResizeObserver(() => {
      syncBuildBarAnchor();
    });
    fabResizeObserver.observe(fabsEl);
  }
}

/**
 * The road tool has its own button next to the house button (roads are placed all the time): the tool is the one the catalog gives the 'roads'
 * pill (`button.pillCategory`), its name and icon are the catalog's.
 */
function mountRoadButton() {
  const button = document.getElementById('toolbar-road-btn');
  if (!button) throw new Error('[CompactToolbar] #toolbar-road-btn is missing from game.html');
  const toolId = getDirectToolForCategory('roads');
  if (!toolId) throw new Error("[CompactToolbar] the catalog gives no tool to the 'roads' button (button.pillCategory)");
  const name = buildingName(toolId);
  button.dataset.toolid = toolId;
  button.title = name;
  button.setAttribute('aria-label', name);
  button.querySelector('.toolbar-toggle-icon').innerHTML = raw(buildingIconHtml(toolId));
  button.querySelector('.sr-only').textContent = name;
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    if (deps?.buttonStateManager?.isEnabled && !deps.buttonStateManager.isEnabled(toolId)) return;
    hideBuildToolHoverPreview();
    getButtonsUnactive();
    button.classList.add('selected');
    deps?.invokeSetActiveTool?.(e);
    closeForPlacement();
  });
  deps?.buttonStateManager?.registerButton?.(toolId, button);
}

/** @deprecated Kept for callers; build bar is available at all breakpoints. */
export function isPortraitMode() {
  return true;
}

export function isOpenState() {
  return isOpen;
}

/**
 * Place the build bar centered above `.legend-btns-container--mobile`.
 * FABs stay visible and do not move.
 */
function syncBuildBarAnchor() {
  if (!buildBarEl) return;

  const fabs = fabsEl || document.querySelector('.legend-btns-container--mobile');
  fabsEl = fabs;

  if (fabs) {
    const rect = fabs.getBoundingClientRect();
    const bottomPx = Math.max(0, window.innerHeight - rect.top + BUILD_BAR_GAP_PX);
    const centerX = rect.left + rect.width / 2;
    const maxWidth = Math.min(720, window.innerWidth - 24);
    const width = Math.max(rect.width, Math.min(maxWidth, Math.max(280, rect.width * 2.2)));

    // What the bar asks for. Keeping it inside the screen is the CSS's job (compact-toolbar.css, .mobile-build-bar), at every width.
    document.documentElement.style.setProperty('--mobile-build-bar-bottom', `${bottomPx}px`);
    document.documentElement.style.setProperty('--mobile-build-bar-center-x', `${centerX}px`);
    document.documentElement.style.setProperty('--mobile-build-bar-width', `${Math.min(maxWidth, width)}px`);
  }

  if (isOpen) {
    document.documentElement.style.setProperty('--mobile-build-bar-offset', `${buildBarEl.offsetHeight}px`);
  }
}

export function open() {
  if (!buildBarEl) return;
  // The bar is anchored on the row of buttons it opens from: a folded row has no place on screen to anchor on
  unfoldGroupOf(document.getElementById('toolbar-mobile-toggle'));
  isOpen = true;
  buildBarEl.hidden = false;
  buildBarEl.classList.add('mobile-build-bar--open');
  buildBarEl.setAttribute('aria-hidden', 'false');
  setBuildBarDocumentState(true);
  syncConstructionOpenButton();
  // Always land on the first pill when opening the bar.
  selectCategory(FIRST_CATEGORY_ID);
  pillsEl?.scrollTo({ left: 0, behavior: 'auto' });
  buildBarFocusSession?.release({ restoreFocus: false });
  buildBarFocusSession = createModalFocusSession({
    panel: buildBarEl,
    onEscape: () => {
      close();
      const scene = getSessionGame()?.scene;
      if (
        typeof scene?.shouldEscapeToSelectMode === 'function'
        && scene.shouldEscapeToSelectMode()
        && typeof scene.onEnterSelectMode === 'function'
      ) {
        scene.onEnterSelectMode();
      }
      document.getElementById('toolbar-mobile-toggle')?.focus();
    },
    initialFocus: () => {
      const activePill = pillsEl?.querySelector('.mobile-build-bar__pill[aria-selected="true"]');
      if (activePill instanceof HTMLElement) return activePill;
      return closeBtn;
    },
    ensureDialogAttributes: false,
  });
  requestAnimationFrame(() => {
    syncBuildBarAnchor();
    syncAllArrows();
  });
}

/** Closes the bar only: the construction mode (the hammer's) goes on. */
export function close() {
  if (!buildBarEl) return;
  hideBuildToolHoverPreview();
  isOpen = false;
  buildBarFocusSession?.release({ restoreFocus: false });
  buildBarFocusSession = null;
  // A bar hidden from assistive technology cannot keep the focus inside it (the browser refuses `aria-hidden` on a focused element)
  if (buildBarEl.contains(document.activeElement)) document.activeElement.blur();
  buildBarEl.hidden = true;
  buildBarEl.classList.remove('mobile-build-bar--open');
  buildBarEl.setAttribute('aria-hidden', 'true');
  document.documentElement.style.setProperty('--mobile-build-bar-offset', '0px');
  setBuildBarDocumentState(false);
  syncConstructionOpenButton();
}

/**
 * A tool has just been put in hand: on a screen too small for the bar and the map together (see `NO_ROOM_FOR_BAR_QUERY`) the bar closes, so that the
 * map under it can be used to place the building or the road. The tool stays armed; the house button opens the bar again.
 */
function closeForPlacement() {
  if (isOpen && window.matchMedia(NO_ROOM_FOR_BAR_QUERY).matches) close();
}

function syncConstructionOpenButton() {
  const toggle = document.getElementById('toolbar-mobile-toggle');
  if (!toggle) return;
  toggle.classList.toggle('active', isOpen);
  toggle.setAttribute('aria-pressed', isOpen ? 'true' : 'false');
  toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
}

export function toggle() {
  if (isOpen) {
    close();
  } else {
    open();
  }
  return isOpen;
}

/** The switch of the header: by level or by theme. */
function initSort() {
  const stored = localStorage.getItem(SORT_KEY);
  if (stored !== null && !SORTS.includes(stored)) throw new Error(`[CompactToolbar] "${stored}" (${SORT_KEY}) is no order of the build bar (${SORTS.join(', ')})`);
  if (stored !== null) sort = stored;
  const buttons = [...sortEl.querySelectorAll('[data-sort]')];
  const show = () => buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.sort === sort)));
  for (const button of buttons) {
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      sort = button.dataset.sort;
      localStorage.setItem(SORT_KEY, sort);
      show();
      renderTools(activeCategoryId);
    });
  }
  show();
}

/**
 * @returns {number}
 */
function getCarouselFocusIndex() {
  const tools = getCarouselToolButtons();
  if (!tools.length) return -1;

  const activeIndex = tools.indexOf(document.activeElement);
  if (activeIndex >= 0) return activeIndex;

  return 0;
}

/**
 * Move keyboard focus across tool buttons (the browser scrolls the row to the one focused).
 * @param {number} direction -1 = previous tool, 1 = next tool
 */
function navigateCarouselTools(direction) {
  const tools = getCarouselToolButtons();
  if (!tools.length) return;

  const currentIndex = getCarouselFocusIndex();
  const startIndex = currentIndex >= 0 ? currentIndex : (direction > 0 ? -1 : tools.length);
  const nextIndex = Math.max(0, Math.min(tools.length - 1, startIndex + direction));

  syncCarouselToolRovingTabIndex(nextIndex);
  tools[nextIndex]?.focus();
}

/**
 * Roving tabindex for carousel tools (APG toolbar pattern).
 * @param {number} [activeIndex]
 * @returns {HTMLButtonElement | undefined}
 */
function syncCarouselToolRovingTabIndex(activeIndex = -1) {
  const tools = getCarouselToolButtons();
  if (!tools.length) return undefined;

  let index = activeIndex;
  if (index < 0 || index >= tools.length) {
    const selectedIndex = tools.findIndex((tool) => tool.classList.contains('selected'));
    index = selectedIndex >= 0 ? selectedIndex : 0;
  }

  tools.forEach((tool, i) => {
    tool.tabIndex = i === index ? 0 : -1;
  });
  return tools[index];
}

function initBuildBarKeyboard() {
  if (keyboardHandlerBound || !buildBarEl) return;
  keyboardHandlerBound = true;
  // Only keys typed inside the bar: with the bar open and a tool armed, arrows on the map
  // belong to the map (pan, nudging the ghost), not to the carousel.
  buildBarEl.addEventListener('keydown', handleBuildBarKeyDown);
}

function focusInitialBuildBarControl() {
  const activePill = pillsEl?.querySelector('.mobile-build-bar__pill--active');
  if (activePill instanceof HTMLElement) {
    activePill.focus();
    return;
  }
  closeBtn?.focus();
}

/**
 * @returns {HTMLButtonElement[]}
 */
function getCarouselToolButtons() {
  if (!listEl) return [];
  return [...listEl.querySelectorAll('.mobile-tool-btn')].filter(
    (el) => el instanceof HTMLButtonElement && !el.disabled,
  );
}

function focusActivePill() {
  const activePill = pillsEl?.querySelector('.mobile-build-bar__pill--active');
  if (activePill instanceof HTMLElement) {
    activePill.focus();
    return;
  }
  getVisibleCategoryPills()[0]?.focus();
}

/**
 * @param {boolean} [preferSelected]
 */
function focusCarouselTool(preferSelected = true) {
  const tools = getCarouselToolButtons();
  if (!tools.length) {
    return;
  }

  let index = 0;
  if (preferSelected) {
    const selectedIndex = tools.findIndex((tool) => tool.classList.contains('selected'));
    if (selectedIndex >= 0) {
      index = selectedIndex;
    }
  }

  syncCarouselToolRovingTabIndex(index);
  tools[index]?.focus();
}

/**
 * @param {EventTarget | null} target
 */
function isInPillsRegion(target) {
  return target instanceof Element && Boolean(target.closest('.mobile-build-bar__pills-row'));
}

/**
 * @param {EventTarget | null} target
 */
function isInCarouselRegion(target) {
  return target instanceof Element && Boolean(target.closest('.mobile-build-bar__tools-row'));
}

/**
 * @param {EventTarget | null} target
 */
function isInBuildBarHeader(target) {
  return target instanceof Element && Boolean(target.closest('.mobile-build-bar__header'));
}

/**
 * @returns {HTMLElement[]}
 */
function getVisibleCategoryPills() {
  if (!pillsEl) return [];
  return [...pillsEl.querySelectorAll('.mobile-build-bar__pill')].filter(
    (el) => el instanceof HTMLElement,
  );
}

/**
 * @param {number} direction -1 = previous, 1 = next
 */
function navigateCategories(direction) {
  const pills = getVisibleCategoryPills();
  if (!pills.length) return;

  const currentIndex = pills.findIndex((pill) => pill.dataset.category === activeCategoryId);
  const startIndex = currentIndex >= 0 ? currentIndex : 0;
  const nextIndex = (startIndex + direction + pills.length) % pills.length;
  const nextCategoryId = pills[nextIndex]?.dataset.category;
  if (!nextCategoryId) return;

  selectCategory(nextCategoryId);
  requestAnimationFrame(() => {
    focusCarouselTool(true);
  });
}

/**
 * @param {KeyboardEvent} event
 */
function handleBuildBarKeyDown(event) {
  if (!isOpen) return;

  const target = event.target;
  const onPill = target instanceof Element && target.closest('.mobile-build-bar__pill');

  if (event.key === 'Escape') {
    event.preventDefault();
    close();
    document.getElementById('toolbar-mobile-toggle')?.focus();
    return;
  }

  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    if (onPill) {
      event.preventDefault();
      navigateCategories(event.key === 'ArrowLeft' ? -1 : 1);
      return;
    }

    if (isInCarouselRegion(target)) {
      event.preventDefault();
      navigateCarouselTools(event.key === 'ArrowLeft' ? -1 : 1);
    }
  }

  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    if (event.key === 'ArrowDown') {
      if (isInBuildBarHeader(target)) {
        event.preventDefault();
        focusActivePill();
        return;
      }
      if (isInPillsRegion(target)) {
        event.preventDefault();
        focusCarouselTool(true);
        return;
      }
    }

    if (event.key === 'ArrowUp') {
      if (isInCarouselRegion(target)) {
        event.preventDefault();
        focusActivePill();
        return;
      }
      if (isInPillsRegion(target)) {
        event.preventDefault();
        closeBtn?.focus();
        return;
      }
    }
  }

  if (event.key === 'Home' && onPill) {
    event.preventDefault();
    const pills = getVisibleCategoryPills();
    const firstCategory = pills[0]?.dataset.category;
    if (firstCategory) {
      selectCategory(firstCategory);
      pills[0]?.focus();
    }
    return;
  }

  if (event.key === 'End' && onPill) {
    event.preventDefault();
    const pills = getVisibleCategoryPills();
    const lastPill = pills[pills.length - 1];
    const lastCategory = lastPill?.dataset.category;
    if (lastCategory) {
      selectCategory(lastCategory);
      lastPill?.focus();
    }
  }
}

/** The two arrows of a row that scrolls sideways: the row names them (`data-page-arrow`, `data-page-prev-arrow`), for the tutorial too. @param {HTMLElement} row */
function initPagingArrows(row) {
  const prev = document.getElementById(row.dataset.pagePrevArrow);
  const next = document.getElementById(row.dataset.pageArrow);
  if (!prev || !next) throw new Error(`[CompactToolbar] a row of the build bar has no arrow #${prev ? row.dataset.pageArrow : row.dataset.pagePrevArrow}`);
  const page = (direction) => (e) => {
    e.stopPropagation();
    row.scrollBy({ left: direction * row.clientWidth * PAGE_SHARE, behavior: 'smooth' });
  };
  prev.addEventListener('click', page(-1));
  next.addEventListener('click', page(1));

  const sync = () => {
    const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
    prev.disabled = row.scrollLeft <= 2;
    next.disabled = row.scrollLeft >= maxScroll - 2;
  };
  syncArrows.push(sync);
  row.addEventListener('scroll', sync, { passive: true });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(sync).observe(row);
  sync();
}

function syncAllArrows() {
  syncArrows.forEach((sync) => sync());
}

/**
 * @param {string} sourceBtnId
 * @returns {string}
 */
function getCategoryIconHtml(sourceBtnId) {
  const sourceBtn = document.getElementById(sourceBtnId);
  return sourceBtn?.innerHTML?.trim() || '';
}

function buildPills() {
  if (!pillsEl) return;
  pillsEl.innerHTML = '';

  MOBILE_TOOLBAR_CATEGORIES.forEach((category) => {
    if (category.gateKey && deps?.buttonStateManager?.isEnabled
      && !deps.buttonStateManager.isEnabled(category.gateKey)) {
      return;
    }

    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'mobile-build-bar__pill';
    pill.dataset.category = category.id;
    pill.setAttribute('role', 'tab');
    pill.setAttribute('aria-selected', category.id === activeCategoryId ? 'true' : 'false');
    pill.setAttribute('aria-label', category.label);
    pill.setAttribute('tabindex', category.id === activeCategoryId ? '0' : '-1');
    pill.setAttribute('aria-controls', 'mobile-build-bar-tools');
    pill.title = category.label;

    // A category whose pill IS a tool (catalog: button.pillCategory) — the pill is the tool's
    // own button, so no carousel is shown for it
    const directTool = getDirectToolForCategory(category.id);
    if (directTool) {
      const [toolInfo] = getToolButtonInfosForCategory(category.id);
      pill.dataset.toolid = directTool;
      pill.dataset.direct = 'true';
      pill.title = toolInfo?.title || category.label;
      // A button, not a tab: it controls no panel and reads as pressed while it is the active category
      pill.setAttribute('role', 'button');
      pill.removeAttribute('aria-controls');
      pill.removeAttribute('aria-selected');
      pill.setAttribute('aria-pressed', category.id === activeCategoryId ? 'true' : 'false');
      if (toolInfo?.stonePathTool) pill.dataset.stonePathTool = '1';
    }
    if (category.id === activeCategoryId) {
      pill.classList.add('mobile-build-bar__pill--active');
    }

    // A pill that IS a tool wears that tool's own icon (the one the dépêches show for it), not a generic one that could be taken for another tool's
    // (the range button wears the same route glyph).
    const iconHtml = directTool ? buildingIconHtml(directTool) : (category.iconHtml ?? getCategoryIconHtml(category.sourceBtnId));
    if (iconHtml) {
      const iconWrap = document.createElement('span');
      iconWrap.className = 'mobile-build-bar__pill-icon';
      iconWrap.setAttribute('aria-hidden', 'true');
      iconWrap.innerHTML = raw(iconHtml);
      pill.appendChild(iconWrap);
    }

    const label = document.createElement('span');
    label.className = 'mobile-build-bar__pill-label';
    label.textContent = category.label;
    pill.appendChild(label);

    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      selectCategory(category.id);
      if (directTool) activateDirectTool(pill, directTool, e);
      pill.focus();
    });

    pill.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectCategory(category.id);
        if (directTool) {
          activateDirectTool(pill, directTool, e);
        } else {
          requestAnimationFrame(() => focusCarouselTool(true));
        }
      }
    });

    pillsEl.appendChild(pill);
    if (directTool) {
      attachBuildToolHoverPreview(pill, directTool);
      deps?.buttonStateManager?.registerButton?.(directTool, pill);
    }
  });

  requestAnimationFrame(syncAllArrows);
}

function selectCategory(categoryId) {
  activeCategoryId = categoryId;

  pillsEl?.querySelectorAll('.mobile-build-bar__pill').forEach((pill) => {
    const isActive = pill.dataset.category === categoryId;
    pill.classList.toggle('mobile-build-bar__pill--active', isActive);
    pill.setAttribute(pill.dataset.direct ? 'aria-pressed' : 'aria-selected', isActive ? 'true' : 'false');
    pill.setAttribute('tabindex', isActive ? '0' : '-1');
  });

  // A direct category (its pill is the tool) has nothing to show under the pills
  buildBarEl?.classList.toggle('mobile-build-bar--direct', Boolean(getDirectToolForCategory(categoryId)));

  renderTools(categoryId);

  if (isOpen) {
    requestAnimationFrame(() => {
      syncBuildBarAnchor();
    });
  }
}

/**
 * Activate the tool a pill stands for, exactly as its carousel button would.
 * @param {HTMLElement} pill
 * @param {string} toolId
 * @param {Event} event
 */
function activateDirectTool(pill, toolId, event) {
  hideBuildToolHoverPreview();
  if (deps?.buttonStateManager?.isEnabled && !deps.buttonStateManager.isEnabled(toolId)) {
    return;
  }
  getButtonsUnactive();
  pill.classList.add('selected');
  deps?.invokeSetActiveTool?.(event);
  closeForPlacement();
}

/** One group of the row: what stands over it, then its tools. @typedef {{ heading: HTMLElement, tools: Array<object> }} ToolGroup */

/**
 * The groups of a category, in order: the class's house first, then one group per theme (the catalog's clusters) or per level.
 * The land to sell has no level: one group per use, whatever the order chosen.
 * @param {string} categoryId
 * @returns {ToolGroup[]}
 */
function toolGroupsOf(categoryId) {
  const clusters = getToolButtonInfoClustersForCategory(categoryId);
  if (categoryId === 'plots') {
    return clusters.map((cluster) => ({
      heading: headingOf(getLandUse(parsePlotTool(cluster[0].tool).use).label),
      tools: cluster.map((info) => ({ ...info, text: PLOT_ACTIONS[parsePlotTool(info.tool).action].label })),
    }));
  }
  if (sort === 'theme') return clusters.map((tools) => ({ heading: themeHeading(tools[0].tool), tools }));
  const byLevel = new Map();
  for (const info of clusters.flat()) {
    const level = staffLevelOf(info.tool);
    byLevel.set(level, [...(byLevel.get(level) ?? []), info]);
  }
  return [...byLevel.keys()].sort((a, b) => a - b).map((level) => ({ heading: level === null ? headingOf(HOUSE_HEADING) : levelHeading(level), tools: byLevel.get(level) }));
}

function renderTools(categoryId) {
  if (!listEl) return;
  sortEl.hidden = categoryId === 'plots';
  // A direct category (its pill is the tool) has nothing to list
  const groups = getDirectToolForCategory(categoryId) ? [] : toolGroupsOf(categoryId);

  listEl.replaceChildren(...groups.map(({ heading, tools }) => {
    const group = document.createElement('li');
    group.className = 'mobile-build-bar__group';
    group.append(heading);
    const cards = document.createElement('div');
    cards.className = 'mobile-build-bar__cards';
    group.append(cards);
    for (const info of tools) cards.append(toolCard(info, categoryId));
    return group;
  }));

  renderLegend(groups);
  syncCarouselToolRovingTabIndex(0);
  listEl.scrollTo({ left: 0, behavior: 'auto' });
  requestAnimationFrame(syncAllArrows);
}

/** A card: its button and, under it, the building's name; at its top right corner, the dot of its level. */
function toolCard(info, categoryId) {
  const card = document.createElement('div');
  card.className = 'mobile-build-bar__card';

  const button = createToolButton(info, categoryId === 'plots' ? plotToolIcon(info.tool) : resolveIcon(info.tool), {
    container: card,
    extraClass: 'mobile-tool-btn',
    onClick: (e) => {
      getButtonsUnactive();
      // getButtonsUnactive uses a static NodeList (captured at load time) so dynamically
      // created buttons are not cleared by it — clear them explicitly here.
      getCarouselToolButtons().forEach((b) => b.classList.remove('selected'));
      e.currentTarget?.classList?.add('selected');
      deps?.invokeSetActiveTool?.(e);
      const index = getCarouselToolButtons().indexOf(/** @type {HTMLButtonElement} */ (e.currentTarget));
      if (index >= 0) syncCarouselToolRovingTabIndex(index);
      closeForPlacement();
    },
  });
  // The name is written under the button: no need for the browser's tooltip to say it again.
  button.removeAttribute('title');
  const level = staffLevelOf(info.tool);
  if (level !== null) {
    button.append(levelDot(level));
    button.setAttribute('aria-label', `${info.text}, niveau ${level}`);
  }

  // A label, so that a press on the name is a press on the button
  const name = document.createElement('label');
  name.className = 'mobile-build-bar__name';
  name.htmlFor = button.id;
  name.textContent = info.text;
  card.append(name);
  return card;
}

/** @param {string} text @returns {HTMLElement} */
function headingOf(text) {
  const heading = document.createElement('span');
  heading.className = 'mobile-build-bar__heading';
  heading.textContent = text;
  return heading;
}

/**
 * The house level from which a building can be given workers (the lowest tier that grants the skill at the level it asks). Null for one that takes no workers (a house).
 * @param {string} toolId
 * @returns {number | null}
 */
function staffLevelOf(toolId) {
  const skill = getRequiredSkillForBuilding(toolId);
  return skill ? lowestHouseTierForWorkers(skill, getRequiredSkillLevelForBuilding(toolId), isAppointedWorkplace(toolId)) : null;
}

/** @param {number} level @returns {string} */
function levelColor(level) {
  const color = STAFF_LEVEL_COLORS[level];
  if (!color) throw new Error(`[CompactToolbar] a building is staffed from house level ${level}, which STAFF_LEVEL_COLORS (buildingAssets.js) gives no color`);
  return color;
}

/** "niv. N" on the color of the level. @param {number} level */
function levelHeading(level) {
  const heading = headingOf(`niv. ${level}`);
  heading.classList.add('mobile-build-bar__heading--level');
  heading.style.setProperty('--level-color', levelColor(level));
  return heading;
}

/** The name of a building's theme, on the theme's color. @param {string} toolId */
function themeHeading(toolId) {
  if (staffLevelOf(toolId) === null) return headingOf(HOUSE_HEADING);
  const theme = BUILDING_ASSETS[toolId].button.theme;
  const label = BUILDING_THEME_LABELS[theme];
  const color = BUILDING_THEME_COLORS[theme];
  if (!label || !color) throw new Error(`[CompactToolbar] "${toolId}" has the theme "${theme}", which buildingAssets.js gives no ${label ? 'color' : 'label'}`);
  const heading = headingOf(label);
  heading.classList.add('mobile-build-bar__heading--theme');
  heading.style.setProperty('--theme-color', color);
  return heading;
}

/** The round dot that says a level by its color. @param {number} level */
function levelDot(level) {
  const dot = document.createElement('span');
  dot.className = 'mobile-build-bar__level-dot';
  dot.setAttribute('aria-hidden', 'true');
  dot.style.setProperty('--level-color', levelColor(level));
  return dot;
}

/** The legend of the dots: the levels of the buildings on show. @param {ToolGroup[]} groups */
function renderLegend(groups) {
  const levels = new Set(groups.flatMap(({ tools }) => tools.map(({ tool }) => staffLevelOf(tool))));
  levels.delete(null);
  legendEl.replaceChildren(...[...levels].sort((a, b) => a - b).map((level) => {
    const item = document.createElement('li');
    item.title = levelMeaning(level);
    item.append(levelDot(level), `niv. ${level}`);
    return item;
  }));
}

/** @param {number} level */
function levelMeaning(level) {
  return `Travailleurs à partir des maisons de niveau ${level}`;
}

/** A plot tool is no catalog building and has no catalog icon: putting up for sale wears the tab's fenced land, taking off sale the same with a cross. */
function plotToolIcon(toolId) {
  const { action } = parsePlotTool(toolId);
  const fenced = MOBILE_TOOLBAR_CATEGORIES.find((category) => category.id === 'plots').iconHtml;
  if (action === 'mark') return fenced;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18"/><path d="M5 20V12"/><path d="M19 20V12"/><path d="m9 5 6 6"/><path d="m15 5-6 6"/></svg>';
}
