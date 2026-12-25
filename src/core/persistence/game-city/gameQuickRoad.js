import db from '../dexie/db.js';

const SETTING_NAME = 'quickRoad';

/** The road the player put on the quick button, one of the game's own settings: it goes with the game and its saves. @param {string} toolId */
export async function writeGameQuickRoad(toolId) {
  await db.gameSettings.put({ name: SETTING_NAME, toolId });
}

/** @returns {Promise<string | null>} null while the player has chosen none */
export async function readGameQuickRoad() {
  const row = await db.gameSettings.get(SETTING_NAME);
  return row ? row.toolId : null;
}
