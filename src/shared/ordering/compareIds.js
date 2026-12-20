/**
 * The order that breaks a tie between two buildings or two types: their ids character by character, the same in every language setting and in the Rust core.
 * @param {string} a
 * @param {string} b
 */
export function compareIds(a, b) {
  if (a === b) return 0;
  return String(a) < String(b) ? -1 : 1;
}
