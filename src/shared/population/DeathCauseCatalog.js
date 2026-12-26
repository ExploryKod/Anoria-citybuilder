/**
 * What people die of, as the player reads it. The famine kills founders only, and ends the game.
 * @type {Readonly<Record<'famine' | 'health' | 'suicide' | 'accident', { icon: string, label: string }>>}
 */
export const DEATH_CAUSES = Object.freeze({
  famine: Object.freeze({ icon: '🍽️', label: 'Faim' }),
  health: Object.freeze({ icon: '🤒', label: 'Maladie' }),
  suicide: Object.freeze({ icon: '🖤', label: 'Suicide' }),
  accident: Object.freeze({ icon: '🏚️', label: 'Accident : un bâtiment s’est effondré' }),
});

/** @param {string} causeId */
export function deathCause(causeId) {
  const cause = DEATH_CAUSES[causeId];
  if (!cause) throw new Error(`[deaths] "${causeId}" is no cause of DeathCauseCatalog.js`);
  return cause;
}
