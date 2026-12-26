/**
 * Administrator Panel — shell + APG tabs navigation between admin sections.
 * Categories: arrow keys / Home / End on the tablist; Tab enters the active tabpanel only.
 */

import { createModalFocusSession, getFocusableElements } from '../shell/modalFocus.js';
import { initScrollStripArrows } from '../shell/scrollStripArrows.js';
import { keepTableSemantics } from '../info/views/stackableTable.js';

/** @type {((sectionId: string) => void) | null} set once the panel is there */
let openOnSection = null;

/** Opens the panel on one of its sections. @param {string} sectionId */
export function openAdministratorSection(sectionId) {
  if (!openOnSection) throw new Error('[admin] the administrator panel is not ready: no section can be opened');
  openOnSection(sectionId);
}

/** @type {((sectionId: string) => void) | null} set once the panel is there */
let showInOpenPanel = null;

/** Goes from one section to another, the panel being open already. @param {string} sectionId */
export function showAdministratorSection(sectionId) {
  if (!showInOpenPanel) throw new Error('[admin] the administrator panel is not ready: no section can be shown');
  showInOpenPanel(sectionId);
}

/** A main-thread block shorter than this is not reported (measurement only). */
const LONG_TASK_REPORT_MS = 150;

/**
 * Measurement only (dev builds): reports every block of the main thread of LONG_TASK_REPORT_MS or more, and which section of the panel was showing when it
 * happened, so that what makes the game stall while the panel is open can be read in the dev log (`[admin-perf]`).
 * @param {HTMLElement} panel
 */
function reportLongTasks(panel) {
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration < LONG_TASK_REPORT_MS) continue;
        const where = panel.classList.contains('active')
          ? (document.querySelector('.administrator-section.active')?.id ?? 'no section')
          : 'panel closed';
        console.info(`[admin-perf] long task ${entry.duration.toFixed(0)} ms (${where})`);
      }
    }).observe({ type: 'longtask' });
  } catch (error) {
    console.warn('[admin-perf] the long tasks cannot be observed in this browser:', error.message);
  }
}

/**
 * @param {{
 *   popupManager?: object | null,
 *   registerAppFunction?: (name: string, fn: Function) => void,
 * }} deps
 */
export function initAdministratorPanel(deps = {}) {
  if (typeof document === 'undefined') return;

  const { popupManager, registerAppFunction } = deps;

  const administratorPanel = document.getElementById('administrator-panel');
  const administratorCloseBtn = document.getElementById('administrator-panel-close-btn');
  const navButtons = [...document.querySelectorAll('.administrator-nav-btn')];
  const sections = [...document.querySelectorAll('.administrator-section')];
  const tablist = document.querySelector('.administrator-nav-buttons');

  if (!administratorPanel || !administratorCloseBtn || !tablist) {
    console.warn('Administrator panel elements not found');
    return;
  }

  if (import.meta.env?.DEV) reportLongTasks(administratorPanel);

  // The city's ledger is a static table that the stylesheet turns into cards on a narrow panel: it stays a table for a screen reader.
  document.querySelectorAll('.finances-table').forEach(keepTableSemantics);

  const navArrows = initScrollStripArrows({
    strip: tablist,
    back: document.getElementById('administrator-nav-back'),
    forward: document.getElementById('administrator-nav-forward'),
  });

  /** @type {ReturnType<typeof createModalFocusSession> | null} */
  let focusSession = null;

  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', 'Catégories du panneau administrateur');

  navButtons.forEach((btn) => {
    const sectionId = btn.dataset.section;
    if (!sectionId) return;
    const panelId = `admin-section-${sectionId}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('type', 'button');
    btn.setAttribute('aria-controls', panelId);
    btn.id = btn.id || `admin-nav-${sectionId}`;
  });

  sections.forEach((section) => {
    const sectionId = section.id.replace(/^admin-section-/, '');
    const tab = navButtons.find((btn) => btn.dataset.section === sectionId);
    section.setAttribute('role', 'tabpanel');
    if (tab?.id) {
      section.setAttribute('aria-labelledby', tab.id);
    }
  });

  /**
   * @param {string} sectionId
   * @param {{ focusTab?: boolean, focusPanel?: boolean }} [options]
   */
  function showSectionNow(sectionId, { focusTab = false, focusPanel = false } = {}) {
    sections.forEach((section) => {
      const isActive = section.id === `admin-section-${sectionId}`;
      section.classList.toggle('active', isActive);
      if (isActive) {
        section.removeAttribute('hidden');
        section.setAttribute('aria-hidden', 'false');
      } else {
        section.setAttribute('hidden', '');
        section.setAttribute('aria-hidden', 'true');
      }
    });

    navButtons.forEach((btn) => {
      const isSelected = btn.dataset.section === sectionId;
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.tabIndex = isSelected ? 0 : -1;
    });

    const selectedTab = navButtons.find((btn) => btn.dataset.section === sectionId);
    if (selectedTab) navArrows.reveal(selectedTab);
    const activePanel = document.getElementById(`admin-section-${sectionId}`);

    if (focusTab) {
      selectedTab?.focus();
      return;
    }

    if (focusPanel && activePanel) {
      const panelFocusables = getFocusableElements(activePanel);
      const first = panelFocusables[0];
      if (first) {
        first.focus();
        return;
      }
      if (!activePanel.hasAttribute('tabindex')) {
        activePanel.setAttribute('tabindex', '-1');
      }
      activePanel.focus();
    }
  }

  /**
   * @param {string} sectionId
   * @param {{ focusTab?: boolean, focusPanel?: boolean }} [options]
   */
  function showSection(sectionId, options) {
    const startedAt = performance.now();
    showSectionNow(sectionId, options);
    if (import.meta.env?.DEV) console.info(`[admin-perf] section ${sectionId} shown in ${(performance.now() - startedAt).toFixed(0)} ms (synchronous part)`);
  }

  /**
   * @param {number} delta
   */
  function moveTabSelection(delta) {
    if (navButtons.length === 0) return;
    const currentIndex = Math.max(
      0,
      navButtons.findIndex((btn) => btn.getAttribute('aria-selected') === 'true'),
    );
    const nextIndex = (currentIndex + delta + navButtons.length) % navButtons.length;
    const next = navButtons[nextIndex];
    const sectionId = next?.dataset.section;
    if (!sectionId) return;
    showSection(sectionId, { focusTab: true });
  }

  /** @param {string} [sectionId] the section it opens on */
  function openPanel(sectionId = 'report') {
    administratorPanel.classList.add('active');
    popupManager?.forceOpenPopup('administrator-panel');
    showSection(sectionId);
    focusSession?.release({ restoreFocus: false });
    focusSession = createModalFocusSession({
      panel: administratorPanel,
      onEscape: closePanel,
      // Land on the category tablist so arrows switch sections; Tab enters the panel (e.g. Carte).
      initialFocus: `#admin-nav-${sectionId}`,
    });
  }

  function closePanel() {
    administratorPanel.classList.remove('active');
    popupManager?.forceClosePopup('administrator-panel');
    focusSession?.release();
    focusSession = null;
  }

  administratorCloseBtn.addEventListener('click', closePanel);

  navButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const sectionId = btn.dataset.section;
      if (sectionId) {
        showSection(sectionId, { focusTab: true });
      }
    });
  });

  tablist.addEventListener('keydown', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.classList.contains('administrator-nav-btn')) {
      return;
    }

    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        moveTabSelection(1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        moveTabSelection(-1);
        break;
      case 'Home':
        event.preventDefault();
        if (navButtons[0]?.dataset.section) {
          showSection(navButtons[0].dataset.section, { focusTab: true });
        }
        break;
      case 'End':
        event.preventDefault();
        {
          const last = navButtons[navButtons.length - 1];
          if (last?.dataset.section) {
            showSection(last.dataset.section, { focusTab: true });
          }
        }
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        {
          const sectionId = target.dataset.section;
          if (sectionId) {
            showSection(sectionId, { focusPanel: true });
          }
        }
        break;
      default:
        break;
    }
  });

  administratorPanel.addEventListener('click', (e) => {
    if (e.target === administratorPanel) closePanel();
  });

  // Inactive panels start hidden (CSS also hides non-.active).
  sections.forEach((section) => {
    if (!section.classList.contains('active')) {
      section.setAttribute('hidden', '');
      section.setAttribute('aria-hidden', 'true');
    }
  });
  showSection('report');
  openOnSection = openPanel;
  showInOpenPanel = (sectionId) => showSection(sectionId, { focusTab: true });

  registerAppFunction?.('openAdministratorPanel', () => openPanel());
  registerAppFunction?.('closeAdministratorPanel', closePanel);
  registerAppFunction?.('showAdministratorSection', showInOpenPanel);

  document.getElementById('administrator-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openPanel();
  });
}
