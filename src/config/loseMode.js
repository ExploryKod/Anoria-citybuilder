import db from '../core/persistence/dexie/db.js';

/**
 * Whether the game can be lost: people die (famine, illness, a founder's hunger) and the game may be over. Otherwise the counters still move, without those consequences.
 *
 * One source at each moment, like the days per month (`events.js`): `.env` (VITE_IS_LOSE_MODE) is the default, the player changes it on the settings page before a game,
 * and it is frozen in the game's database (`gameSettings`/`loseMode`) when the game is created, so its saves carry it.
 */
const STORAGE_KEY = 'anoria.loseMode';
const SETTING_NAME = 'loseMode';

/** @param {unknown} raw @param {string} source */
function readSwitch(raw, source) {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`[lose mode] ${source} must be "true" or "false", got ${raw}`);
}

/** @type {string | null} */
let envForTests = null;

/** What the settings page proposes: the player's choice before a game, `.env` until he makes one. @returns {boolean} */
export function getPregameLoseMode() {
  const stored = globalThis.localStorage?.getItem(STORAGE_KEY) ?? null;
  if (stored !== null) return readSwitch(stored, `localStorage "${STORAGE_KEY}"`);
  return readSwitch(envForTests ?? import.meta.env?.VITE_IS_LOSE_MODE, 'VITE_IS_LOSE_MODE (.env)');
}

/** @returns {Promise<{ enabled: boolean, frozen: boolean }>} The game's own when one exists, otherwise what the next game will be created with. */
export async function describeLoseMode() {
  const row = await db.gameSettings.get(SETTING_NAME);
  return row ? { enabled: row.enabled, frozen: true } : { enabled: getPregameLoseMode(), frozen: false };
}

/** Change the choice made before a game. Refused once the game exists. @param {boolean} enabled */
export async function setPregameLoseMode(enabled) {
  if ((await describeLoseMode()).frozen) throw new Error('[lose mode] frozen: a game is in progress');
  globalThis.localStorage.setItem(STORAGE_KEY, String(enabled));
}

/** @type {boolean | null} */
let gameLoseMode = null;

/** Load the game's; freeze it from the choice made before when the game has none yet. */
export async function initGameLoseMode() {
  const { enabled, frozen } = await describeLoseMode();
  if (!frozen) await db.gameSettings.put({ name: SETTING_NAME, enabled });
  gameLoseMode = enabled;
}

/** @returns {boolean} */
export function isLoseMode() {
  if (gameLoseMode === null) throw new Error('[lose mode] not loaded: initGameLoseMode() must run before the game plays');
  return gameLoseMode;
}

/** Test seam: the game's, in memory (null = not loaded). @param {boolean | null} enabled */
export function useLoseModeForTests(enabled) {
  gameLoseMode = enabled;
}

/** Test seam: the value of `.env` (Jest has none). @param {string | null} raw */
export function useEnvLoseModeForTests(raw) {
  envForTests = raw;
}
