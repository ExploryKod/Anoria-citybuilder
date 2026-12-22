import { hasStoredGameMode } from '../../../shared/gameplay/gameMode.js';

const BOOT_MODE_KEY = 'anoria.bootMode';
const MISSION_ID_KEY = 'anoria.missionId';
const PROFILE_NAME_KEY = 'anoria.profileName';
const LANDING_PATH = '/';

/** @typedef {'new' | 'tutorial' | 'load' | 'mission' | 'editor' | 'prefab'} BootMode */

/** @param {BootMode} mode */
export function setBootMode(mode) {
  sessionStorage.setItem(BOOT_MODE_KEY, mode);
}

/**
 * Pending menu choice before the first game bootstrap read. `null` = no intent (e.g. F5 refresh).
 * @returns {BootMode | null}
 */
export function getBootMode() {
  const raw = sessionStorage.getItem(BOOT_MODE_KEY);
  if (raw === 'tutorial' || raw === 'load' || raw === 'mission' || raw === 'editor' || raw === 'prefab' || raw === 'new') {
    return raw;
  }
  if (raw !== null) {
    return 'new';
  }
  return null;
}

/**
 * Read and clear the one-shot boot intent. After this, only `anoria.gameMode` drives map mode.
 * @returns {BootMode | null}
 */
export function consumeBootMode() {
  const mode = getBootMode();
  sessionStorage.removeItem(BOOT_MODE_KEY);
  // A prefab starts a new game too (its database is emptied), but it keeps its own clock, calendar and journal:
  // the treasury is not reset, so it is not a fresh game for the readers.
  freshGameIntent = mode !== null && mode !== 'load' && mode !== 'prefab';
  return mode;
}

export function hasPendingBootMode() {
  return sessionStorage.getItem(BOOT_MODE_KEY) !== null;
}

/** @type {boolean} Set when the menu's intent was consumed: the game being booted is a new one. */
let freshGameIntent = false;

/**
 * True only for the boot that follows a menu choice of a new game (new, tutorial, mission, editor).
 * A plain reload or a return from the map keeps the save.
 * @returns {boolean}
 */
export function isFreshGameIntent() {
  return freshGameIntent;
}

export function clearBootMode() {
  sessionStorage.removeItem(BOOT_MODE_KEY);
}

/**
 * Block naked `/game` visits: require menu boot intent or an existing session (refresh).
 *
 * @returns {boolean} true when entry is allowed (stay on game page)
 */
export function isGameEntryAllowed() {
  if (typeof window === 'undefined') return true;
  return hasPendingBootMode() || hasStoredGameMode();
}

/**
 * @returns {boolean} true when redirecting (abort bootstrap)
 */
export function redirectToLandingUnlessEntryAllowed() {
  if (isGameEntryAllowed()) {
    return false;
  }
  window.location.replace(LANDING_PATH);
  return true;
}

/**
 * World map is only available during an active game session (solo, tutorial, mission, editor).
 *
 * @returns {boolean}
 */
export function isWorldEntryAllowed() {
  if (typeof window === 'undefined') return true;
  return hasStoredGameMode();
}

/**
 * @returns {boolean} true when redirecting (abort world bootstrap)
 */
export function redirectToLandingUnlessWorldEntryAllowed() {
  if (isWorldEntryAllowed()) {
    return false;
  }
  window.location.replace(LANDING_PATH);
  return true;
}

/** @param {string} missionId */
export function setMissionId(missionId) {
  sessionStorage.setItem(MISSION_ID_KEY, missionId);
}

export function getMissionId() {
  return sessionStorage.getItem(MISSION_ID_KEY);
}

export function clearMissionId() {
  sessionStorage.removeItem(MISSION_ID_KEY);
}

const DIFFICULTY_KEY = 'anoria.difficulty';

/** The level chosen on the mission's card, read once when the game is created. @param {string} level */
export function setChosenDifficulty(level) {
  sessionStorage.setItem(DIFFICULTY_KEY, level);
}

export function getChosenDifficulty() {
  return sessionStorage.getItem(DIFFICULTY_KEY);
}

export function clearChosenDifficulty() {
  sessionStorage.removeItem(DIFFICULTY_KEY);
}

/** @param {string} profileName */
export function setProfileName(profileName) {
  sessionStorage.setItem(PROFILE_NAME_KEY, profileName.trim());
}

export function getProfileName() {
  return sessionStorage.getItem(PROFILE_NAME_KEY) ?? '';
}

export function clearProfileName() {
  sessionStorage.removeItem(PROFILE_NAME_KEY);
}
