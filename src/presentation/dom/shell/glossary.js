import { noticeModal } from './ConfirmModal.js';
import { GROUP_SIGNS, HEALTH_SIGNS, LABOUR_SIGNS, signElement } from './SignCatalog.js';

/** The glossary of the signs: the one place that says what each means, opened from the "Aide" menu and from the screens that show signs without their word. */
export function openGlossary() {
  return noticeModal({
    title: 'Glossaire des signes',
    message: 'Un signe désigne **toujours la même chose**, partout dans le jeu.',
    items: [LABOUR_SIGNS, GROUP_SIGNS, HEALTH_SIGNS].flatMap(Object.values).map((sign) => ({ icon: signElement(sign), label: sign.name, text: sign.meaning })),
  });
}

/** @returns {HTMLButtonElement} a "?" that opens the glossary */
export function glossaryButton() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'help-btn';
  button.textContent = '?';
  button.title = 'Glossaire des signes';
  button.setAttribute('aria-label', 'Glossaire des signes');
  button.addEventListener('click', () => { void openGlossary(); });
  return button;
}
