import db from '../../../../core/persistence/dexie/db.js';

/**
 * Who came to live in a house, who left it and who died there (`houseMoves` table): appended once per house, day and way, never edited. The year, the month and the day are stamped when the move is
 * written.
 * @typedef {object} HouseMove
 * @property {string} houseId
 * @property {number} turn
 * @property {number} year
 * @property {number} monthIndex
 * @property {number} dayInMonth
 * @property {'in' | 'out' | 'dead'} way
 * @property {number} count how many people
 * @property {string[]} causes why they left (DepartureCauseCatalog.js) or died (DeathCauseCatalog.js); empty for those who came
 */
export class DexieHouseHistoryRepository {
  /** @param {ReadonlyArray<HouseMove>} moves the same day told twice is written once @returns {Promise<void>} */
  async record(moves) {
    if (moves.length > 0) await db.houseMoves.bulkPut(moves);
  }

  /** @param {string} houseId @returns {Promise<HouseMove[]>} the latest first */
  async listOf(houseId) {
    return (await db.houseMoves.where('houseId').equals(houseId).sortBy('turn')).reverse();
  }
}
