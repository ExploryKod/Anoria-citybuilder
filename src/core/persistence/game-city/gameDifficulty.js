import db from '../dexie/db.js';
import { DIFFICULTY_SETTING_NAME, assertDifficulty } from '../../../shared/gameplay/difficulty.js';

/** The game's level, written once when the game is created: it goes with the game and its saves. @param {string} level */
export async function writeGameDifficulty(level) {
  await db.gameSettings.put({ name: DIFFICULTY_SETTING_NAME, level: assertDifficulty(level) });
}
