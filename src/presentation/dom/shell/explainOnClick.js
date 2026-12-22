/**
 * The explanations carried by a `title` (the population rail's figures, the journal's summary cards and informative lines) open in the game's modal on a click or a tap:
 * a browser's tooltip needs a still mouse, does not show everywhere and never on a phone.
 */
import { noticeModal } from './ConfirmModal.js';

const EXPLAINABLE = '.hud-pop-rail [title], .journal-summary-item[title], .journal-entry-info[title], .hub-order-emptying[title]';
/** What already does something on a click keeps doing only that. */
const INTERACTIVE = 'button, a, input, select, label, summary, [role="button"], [role="tab"]';

/** @param {string} text a `title`: a heading on its first line when it has several */
function wordsOf(text) {
  const [first, ...rest] = text.split('\n');
  return rest.length > 0 ? { title: first, message: rest.join('\n\n') } : { title: 'Explication', message: first };
}

let installed = false;

export function installExplainOnClick() {
  if (installed) return;
  installed = true;
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest(INTERACTIVE)) return;
    const explained = target.closest(EXPLAINABLE);
    if (!explained?.title) return;
    event.stopPropagation();
    void noticeModal(wordsOf(explained.title));
  }, true); // on the way down: a panel that stops its own clicks would otherwise keep them from here
}
