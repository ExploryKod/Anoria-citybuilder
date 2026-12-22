/**
 * The difficulty of a game, apart from its mission: chosen on the mission's card, written in the game when it is created and frozen with it. What a level changes
 * so far is the settings the game starts with (DifficultyPresetCatalog.js); the player may change them all afterwards.
 */

export const DIFFICULTY_LEVELS = Object.freeze([
  Object.freeze({ id: 'easy', label: 'Facile', summary: 'Impôts, aides et taux déjà bien réglés.' }),
  Object.freeze({ id: 'medium', label: 'Moyen', summary: 'Des réglages ordinaires, à ajuster.' }),
  Object.freeze({ id: 'hard', label: 'Difficile', summary: 'Des finances mal réglées : à vous de fouiller les menus.' }),
  Object.freeze({ id: 'extreme', label: 'Extrême', summary: 'Le chaos : presque tout est à reprendre.' }),
]);

/** The level of a game started without a mission's card: the tutorial, the editor, the starter city. */
export const GUIDED_DIFFICULTY = 'easy';

export const DIFFICULTY_SETTING_NAME = 'difficulty';

/** @param {unknown} id @returns {string} the id, or an error naming what was given */
export function assertDifficulty(id) {
  if (!DIFFICULTY_LEVELS.some((level) => level.id === id)) throw new Error(`[difficulty] unknown level: ${id}`);
  return id;
}
