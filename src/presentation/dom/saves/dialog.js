/** The dialogs of the account and the saved games: native ones, built with the DOM (text nodes only). */
import '../styles/saves.css';

export function element(tag, properties = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

export const button = (label, onClick, className = '') => element('button', { type: 'button', textContent: label, className, onclick: onClick });

/** The foot of a dialog with one button (Fermer, Retour): as wide as its words, on the left, never the dialog's whole width. */
export const lonelyButton = (label, onClick, className = '') => element('div', { className: 'saves-dialog__actions saves-dialog__actions--single' }, button(label, onClick, className));

/** A button that asks to be hit twice: its first hit shows `confirmLabel`. Leaving it puts it back. */
export function confirmButton(label, confirmLabel, onConfirm, { className = '', title = '' } = {}) {
  const node = button(label, () => {
    if (node.dataset.armed) {
      onConfirm();
      return;
    }
    node.dataset.armed = 'true';
    node.textContent = confirmLabel;
  }, className);
  if (title) {
    node.title = title;
    node.setAttribute('aria-label', title);
  }
  node.addEventListener('blur', () => {
    delete node.dataset.armed;
    node.textContent = label;
  });
  return node;
}

/**
 * Opens a dialog. Escape closes it; the game's keys never hear what is typed in it.
 * @returns {{ dialog: HTMLDialogElement, body: HTMLElement, status: (text: string) => void, close: () => void, closed: Promise<void> }}
 */
export function openDialog(title) {
  const body = element('div', { className: 'saves-dialog__body' });
  const message = element('p', { className: 'saves-dialog__status' });
  message.setAttribute('role', 'status');
  const dialog = element('dialog', { className: 'saves-dialog' }, element('h2', { textContent: title }), body, message);
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  const closed = new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve();
    });
  });
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, body, status: (text) => { message.textContent = text; }, close: () => dialog.close(), closed };
}
