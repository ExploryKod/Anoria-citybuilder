import { noticeModal } from './ConfirmModal.js';
import { showToastWithHelp } from './ToastNotifier.js';

/**
 * A flash message: one short sentence, and a "?" for whoever wants to know more, which opens the explanation in a modal the player closes when they have read it.
 * A toast goes away by itself, so it never carries the explanation.
 * @param {'info' | 'success' | 'warning' | 'error'} type
 * @param {string} sentence what happened, read at a glance
 * @param {{ title: string, message: string }} more the explanation, in the layout of richText.js
 */
export function showFlashToast(type, sentence, { title, message }) {
  if (!title || !message) throw new Error(`[toast] the flash message "${sentence}" has a "?" with no explanation`);
  showToastWithHelp(type, sentence, () => void noticeModal({ title, message }));
}
