/**
 * The lines a parity fake has written, as the game's journal gives them back (`filterAndSortJournalEntries`): the latest turn first, and
 * within a turn the last written first. A reader that depends on the order must be compared in the order the game reads.
 * @param {Array<{ turn: number }>} lines in the order written
 */
export function newestFirst(lines) {
  return [...lines].reverse().sort((a, b) => b.turn - a.turn);
}
