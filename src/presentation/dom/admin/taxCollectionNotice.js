import { FOUNDER_POSTS, TAX_COLLECTOR_POST } from '../../../shared/population/FounderPostCatalog.js';
import { skillNameInSentence } from '../../../shared/population/skillCatalog.js';

/**
 * Greys the controls of a tax nobody collects and says why in the notice under it. Such a tax is in force at 0 %, exactly as if the player had
 * set it so, but the code imposes it: the controls cannot be moved. The collection's name comes from the skill catalog.
 * @param {{ collected: boolean, skill: string, notice: HTMLElement, controls: Iterable<HTMLInputElement> }} params
 */
export function applyTaxCollection({ collected, skill, notice, controls }) {
  notice.hidden = collected;
  notice.textContent = collected
    ? ''
    : `Taux ramené à 0 % : aucun fondateur n'est ${FOUNDER_POSTS[TAX_COLLECTOR_POST].label.toLowerCase()} (${skillNameInSentence(skill)}). Mettez-en un à ce poste, dans la section Travail : tant qu'il manque, l'impôt ne peut être réglé ni perçu.`;
  for (const control of controls) control.disabled = !collected;
}
