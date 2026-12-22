import { difficultyPresetOf } from '../../domain/catalogs/DifficultyPresetCatalog.js';
import { DIFFICULTY_SETTING_NAME } from '../../../../shared/gameplay/difficulty.js';

/**
 * The preset of the game's difficulty, read when a setting is written for the first time. The level is written when the game is created: a game without it throws.
 * @param {{ gameSettings: { get: (name: string) => Promise<{ level?: string } | undefined> } }} db
 */
export async function readDifficultyPreset(db) {
  const row = await db.gameSettings.get(DIFFICULTY_SETTING_NAME);
  if (!row) throw new Error('[difficulty] the game has no difficulty level: it is written when the game is created');
  return difficultyPresetOf(row.level);
}
