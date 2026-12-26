/**
 * The way to a screen, shown as the buttons the player will press: each step is the real button's own icon, copied from the page into an orange frame, and its own
 * name (its `title`), so the picture and the word follow the interface when it changes. A text asks for it with a line `> administrator > work` (richText.js).
 */

/** The buttons a path can name. */
const PATH_BUTTONS = Object.freeze({
  administrator: '#administrator-btn',
  supplyBalance: '#supply-balance-btn',
  report: '#admin-nav-report',
  work: '#admin-nav-work',
  commerce: '#admin-nav-commerce',
  customs: '#admin-nav-customs',
  centralBank: '#admin-nav-centralBank',
  services: '#admin-nav-services',
  housing: '#admin-nav-housing',
});

/** @param {string} key @returns {HTMLLIElement} */
function stepOf(key) {
  const selector = Object.hasOwn(PATH_BUTTONS, key) ? PATH_BUTTONS[key] : null;
  if (!selector) throw new Error(`[path] a text shows the way through "${key}", which is not a known button (${Object.keys(PATH_BUTTONS).join(', ')})`);
  const button = document.querySelector(selector);
  const icon = button?.querySelector('svg');
  if (!icon || !button.title) throw new Error(`[path] the button "${key}" (${selector}) is not on the page with its icon and its title`);

  const step = document.createElement('li');
  step.className = 'interface-path__step';
  const frame = document.createElement('span');
  frame.className = 'interface-path__icon';
  frame.setAttribute('aria-hidden', 'true');
  frame.append(icon.cloneNode(true));
  const word = document.createElement('span');
  word.textContent = button.title;
  step.append(frame, word);
  return step;
}

/** @param {ReadonlyArray<string>} keys the buttons, in the order they are pressed @returns {HTMLOListElement} */
export function interfacePathElement(keys) {
  const path = document.createElement('ol');
  path.className = 'interface-path';
  path.setAttribute('aria-label', 'Chemin');
  path.append(...keys.map(stepOf));
  return path;
}
