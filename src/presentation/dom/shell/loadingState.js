/**
 * The waiting state of a part of the screen whose data is not there yet: a spinner and what is awaited ("Chargement des finances…"). It is an attribute the style
 * draws, so it stands over whatever the view has already drawn and needs no element of its own.
 */
import '../styles/loading-state.css';

/** @param {HTMLElement} node @param {string} what the data awaited, with its article ("des finances") */
export function setLoading(node, what) {
  if (!what) throw new Error('[loading] a waiting state says what it waits for');
  node.dataset.loading = `Chargement ${what}…`;
  node.setAttribute('aria-busy', 'true');
}

/** @param {HTMLElement} node */
export function clearLoading(node) {
  delete node.dataset.loading;
  node.removeAttribute('aria-busy');
}

/** @param {string} what @returns {HTMLElement} an element that is only a waiting state, to be replaced by the data */
export function loadingNote(what) {
  const node = document.createElement('div');
  node.setAttribute('role', 'status');
  setLoading(node, what);
  return node;
}
