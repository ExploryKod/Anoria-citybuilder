/** What a screen outside a game reads of a difficulty level. */
import { difficultyPresetOf } from '../contexts/accounting/domain/catalogs/DifficultyPresetCatalog.js';

/** @param {string} level @returns {number} the city's treasury on the first day, whole euros */
export function startingFundsOf(level) {
  return difficultyPresetOf(level).startingFunds;
}
