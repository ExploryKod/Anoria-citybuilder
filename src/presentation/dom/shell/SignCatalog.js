import { raw } from './safeHtml.js';
import { getResidentialGroupLabel } from './ResidentialGroupLabels.js';

/**
 * The signs of the interface: one sign for one thing, the same on every screen, so that a narrow screen can show the sign without its word. A screen reads its sign
 * here, and the glossary (glossary.js, in the "Aide" menu) lists them all: a sign added here explains itself there. The status bar's markup (game.html) writes its own
 * emoji: tests/presentation/dom/shell/signCatalog.test.js refuses one that is not here.
 *
 * A sign is an `emoji`, or an `image` where the game already has its drawing. The goods and the skills have their own emoji in their catalogs, always shown with
 * their word: they are not repeated here.
 *
 * @typedef {{ emoji?: string, image?: string, name: string, meaning: string }} Sign
 */

const groupSign = (group, emoji, meaning) =>
  Object.freeze({
    emoji,
    meaning,
    // The name the catalog gives the category's house.
    get name() {
      return getResidentialGroupLabel(group);
    },
  });

/** @type {Readonly<Record<string, Sign>>} by social category */
export const GROUP_SIGNS = Object.freeze({
  artisans: groupSign('artisans', '🔨', 'Une catégorie d’habitants.'),
  merchants: groupSign('merchants', '🛒', 'Une catégorie d’habitants.'),
  scholars: groupSign('scholars', '📚', 'Une catégorie d’habitants.'),
  administrators: groupSign('administrators', '🏛️', 'Une catégorie d’habitants, payés par le hameau : ils ne cherchent pas d’emploi.'),
});

/** @type {Readonly<Record<string, Sign>>} */
export const LABOUR_SIGNS = Object.freeze({
  employed: { emoji: '👷', name: 'Employés', meaning: 'Les habitants qui ont un travail ; le personnel d’un bâtiment.' },
  vacancies: { emoji: '🙋', name: 'Postes vides', meaning: 'Les postes ouverts que personne n’occupe.' },
  unemployed: { image: '/resources/textures/status/no-work_colored.png', name: 'Sans emploi', meaning: 'Les habitants qui cherchent un travail.' },
  unemployedNoSkill: { emoji: '🎓', name: 'Sans la compétence', meaning: 'Sans emploi : des postes sont vides, mais ils demandent une autre compétence.' },
  unemployedNoPosts: { emoji: '🪑', name: 'Sans poste libre', meaning: 'Sans emploi : aucun poste n’est libre pour eux.' },
  unemployedNoRoad: { emoji: '🛣️', name: 'Sans route', meaning: 'Sans emploi : aucune route ne relie leur maison à un travail.' },
  lackNoSkill: { emoji: '🧩', name: 'Vide faute de compétence', meaning: 'Un poste vide : ceux qui cherchent un travail n’ont pas la compétence.' },
  lackNoHands: { emoji: '🧍', name: 'Vide faute de bras', meaning: 'Un poste vide : plus personne n’est disponible.' },
});

/** @type {Readonly<Record<string, Sign>>} */
export const HEALTH_SIGNS = Object.freeze({
  physicalMild: { emoji: '🤧', name: 'Malades physiques bénins', meaning: 'Malades du corps, sans gravité.' },
  physicalSevere: { emoji: '🤮', name: 'Malades physiques graves', meaning: 'Malades du corps, en danger.' },
  mentalMild: { emoji: '😟', name: 'Malades psychiques bénins', meaning: 'Moral atteint, sans gravité.' },
  mentalSevere: { emoji: '😵', name: 'Malades psychiques graves', meaning: 'Moral très atteint, en danger.' },
  deaths: { image: '/icons/skull.svg', name: 'Morts de maladie', meaning: 'Depuis le début de la partie.' },
  suicides: { image: '/icons/skull-suicide.svg', name: 'Suicides', meaning: 'Depuis le début de la partie.' },
  accidents: { image: '/icons/skull-accident.svg', name: 'Accidents', meaning: 'Morts d’accident depuis le début de la partie.' },
});

/** @param {Sign} sign @returns {HTMLElement} the sign alone, for the eye: its name is written, or hidden for screen readers, beside it */
export function signElement(sign) {
  const node = document.createElement('span');
  node.className = 'sign';
  node.setAttribute('aria-hidden', 'true');
  if (sign.image) {
    const image = document.createElement('img');
    image.src = sign.image;
    image.alt = '';
    node.append(image);
  } else {
    node.textContent = sign.emoji;
  }
  return node;
}

/** The picture of the unemployed for a screen written as an html string (markup the code itself wrote, so `raw`). */
export const UNEMPLOYED_SIGN_HTML = raw(`<img src="${LABOUR_SIGNS.unemployed.image}" alt="" class="building-info-building-icon" decoding="async" />`);
