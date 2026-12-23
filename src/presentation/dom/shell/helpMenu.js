import { openGlossary } from './glossary.js';

/**
 * The "Aide" menu of the right column: the legend, the glossary, the tutorial, its history and the objectives behind one button. They keep their ids and their own
 * handlers; the menu only shows them, and closes once one is pressed.
 */

const nodes = () => {
  const button = document.getElementById('help-menu-btn');
  const menu = document.getElementById('help-menu');
  if (!button || !menu) throw new Error('helpMenu: #help-menu-btn or #help-menu is missing from game.html');
  return { button, menu };
};

export function initHelpMenu() {
  const { button, menu } = nodes();
  if (menu.dataset.helpMenuReady === 'true') return;
  menu.dataset.helpMenuReady = 'true';

  const setOpen = (open) => {
    menu.hidden = !open;
    menu.classList.toggle('is-open', open);
    button.classList.toggle('active', open);
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  const glossary = document.getElementById('glossary-btn');
  if (!glossary) throw new Error('helpMenu: #glossary-btn is missing from game.html');
  glossary.addEventListener('click', () => { void openGlossary(); });

  button.addEventListener('click', () => setOpen(menu.hidden));
  // An entry opens its own panel: the menu leaves the screen to it.
  menu.addEventListener('click', (event) => {
    if (event.target.closest('button')) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });
  document.addEventListener('pointerdown', (event) => {
    if (!menu.contains(event.target) && !button.contains(event.target)) setOpen(false);
  });
}

/**
 * The button to press before an element of the closed menu can be pressed, for the tutorial that points at it.
 * @param {Element} element
 * @returns {HTMLElement | null} null when the element is not in the menu, or the menu is open
 */
export function helpOpenerOf(element) {
  if (!element.closest('#help-menu')) return null;
  const { button, menu } = nodes();
  return menu.hidden ? button : null;
}
