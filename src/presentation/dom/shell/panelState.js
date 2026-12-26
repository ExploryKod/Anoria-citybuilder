import { html } from './safeHtml.js';

/** What a panel says while its figures are read, and when they could not be: never a "…" the player is left alone with. The words of the failure keep its cause. */

/** @param {HTMLElement} container */
export function showReading(container) {
  container.innerHTML = html`<p class="supply-balance-loading" role="status">Chargement…</p>`;
}

/** @param {HTMLElement} container @param {Error} error */
export function showReadFailure(container, error) {
  container.innerHTML = html`<div class="supply-balance-caveat" role="alert"><p><strong>Ces chiffres n’ont pas pu être lus.</strong> C’est un défaut du jeu, pas de votre ville.</p><p>Cause : ${error.message}</p></div>`;
}

/**
 * Draws a panel's content once it is read; a failure is shown in its place, then thrown again for whoever reports it.
 * @param {HTMLElement} container @param {() => Promise<void>} draw
 */
export async function drawOnceRead(container, draw) {
  showReading(container);
  try {
    await draw();
  } catch (error) {
    showReadFailure(container, error);
    throw error;
  }
}
