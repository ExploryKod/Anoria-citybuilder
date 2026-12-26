import ToastNotifier from 'js-toast-notifier';
import 'js-toast-notifier/dist/toast.css';
import '../styles/toast-notifier.css';
import { escapeHtml } from './safeHtml.js';

let toastInstance = null;

/**
 * The library puts a toast's message into innerHTML, as markup. A toast says what the game or another player says (a pseudo, a hamlet's name): it must reach the page as
 * text. Every toast goes through here, so that no caller has to remember, and none can forget.
 * @param {unknown} message
 * @returns {string}
 */
const asText = (message) => escapeHtml(message);

function getToast() {
  if (!toastInstance) {
    toastInstance = new ToastNotifier({
      position: 'top-center',
      timeout: 4500,
      theme: 'dark',
      showCloseButton: true,
      pauseOnHover: true,
      showProgress: true,
    });
  }
  return toastInstance;
}

/**
 * @param {string} message
 * @param {{ timeout?: number }} [options]
 */
export function showInfoToast(message, options = {}) {
  return getToast().info(asText(message), options);
}

/**
 * @param {string} message
 * @param {{ timeout?: number }} [options]
 */
export function showSuccessToast(message, options = {}) {
  return getToast().success(asText(message), options);
}

/**
 * @param {string} message
 * @param {{ timeout?: number }} [options]
 */
export function showWarningToast(message, options = {}) {
  return getToast().warning(asText(message), options);
}

/**
 * @param {string} message
 * @param {{ timeout?: number }} [options]
 */
export function showErrorToast(message, options = {}) {
  return getToast().error(asText(message), options);
}

/**
 * A warning that opens something when it is clicked, tapped or activated from the keyboard (its close button only closes it).
 * @param {string} message
 * @param {() => void} onOpen
 * @param {{ timeout?: number }} [options]
 */
export async function showOpenableToast(message, onOpen, options = {}) {
  if (typeof onOpen !== 'function') throw new Error('[toast] an openable toast needs what it opens');
  const element = await showWarningToast(message, options);
  element.classList.add('toast-openable');
  element.setAttribute('role', 'button');
  element.tabIndex = 0;
  const open = (event) => {
    if (event.target.closest('button')) return;
    event.preventDefault();
    void hideToast(element);
    onOpen();
  };
  element.addEventListener('click', open);
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') open(event);
  });
}

/** Long enough to read a sentence and reach its "?" (a finger does not pause a toast as a mouse over it does), in milliseconds. */
const WITH_HELP_MS = 8000;

/** What the "?" of each toast opens, by the number its button carries. */
const helps = new Map();
let helpCount = 0;

function listenToHelps() {
  document.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('.toast-help') : null;
    if (!button) return;
    const onHelp = helps.get(button.dataset.toastHelp);
    if (!onHelp) throw new Error(`[toast] the "?" number ${button.dataset.toastHelp} opens nothing`);
    helps.delete(button.dataset.toastHelp);
    getToast().hide(button.closest('.toast'));
    onHelp();
  });
  // The library closes a toast on Enter or Space, wherever the focus is in it: on the "?" they press the button.
  document.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof Element && event.target.closest('.toast-help')) event.stopPropagation();
  }, true);
}

/**
 * A toast that ends with a "?" (flashToast.js gives it what it opens). The button goes with the message, as markup of this file, because the library gives no element back
 * for a toast it puts in its queue (more than five at once): there would be nothing to add it to.
 * @param {'info' | 'success' | 'warning' | 'error'} type
 * @param {string} message
 * @param {() => void} onHelp
 */
export function showToastWithHelp(type, message, onHelp) {
  if (helpCount === 0) listenToHelps();
  const key = String(++helpCount);
  helps.set(key, onHelp);
  return getToast()[type](
    `${asText(message)} <button type="button" class="toast-help" data-toast-help="${key}" title="En savoir plus" aria-label="En savoir plus">?</button>`,
    { timeout: WITH_HELP_MS }
  );
}

/**
 * @param {'info' | 'success' | 'warning' | 'error'} type
 * @param {string} message
 * @param {{ timeout?: number }} [options]
 * @returns {Promise<HTMLElement>} the toast's element once it is on screen (to hide it with `hideToast`)
 */
export function showToast(type, message, options = {}) {
  switch (type) {
    case 'success':
      return showSuccessToast(message, options);
    case 'warning':
      return showWarningToast(message, options);
    case 'error':
      return showErrorToast(message, options);
    default:
      return showInfoToast(message, options);
  }
}

/**
 * Takes a toast off the screen before its time (a toast that has already gone is left alone).
 * @param {Promise<HTMLElement>} shown what `showToast` returned
 */
export async function hideToast(shown) {
  const element = await shown;
  if (element?.isConnected) getToast().hide(element);
}

/**
 * @param {string} title
 * @param {string} message
 * @param {{ timeout?: number }} [options]
 */
export function showWarningNotification(title, message, options = {}) {
  showWarningToast(`${title} — ${message}`, { timeout: 5500, ...options });
}

/** @internal Tests only */
export function resetToastNotifierForTests() {
  toastInstance = null;
}
