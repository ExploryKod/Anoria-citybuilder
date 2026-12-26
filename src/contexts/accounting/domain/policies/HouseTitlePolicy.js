import { accountKeyOf } from './AccountKeyPolicy.js';

/** The line that says who a house belongs to from then on: it moves nothing. Its account is the owner's, none for the city. */
export const HOUSE_TITLE_TYPE = 'info_house_title';

/**
 * Who owns the houses that were ever given a title, read from the journal: the last title of each. A house without one is the founders' property company's, which holds what the city
 * built. A tent has no title: it stands on the city's ground.
 * @param {ReadonlyArray<object>} entries the journal lines, the latest first
 * @returns {Map<string, string | null>} by house, the key of the owner's account, null for the city
 */
export function houseTitlesOf(entries) {
  const titles = new Map();
  for (const entry of entries) {
    if (entry.type !== HOUSE_TITLE_TYPE || titles.has(entry.buildingInstanceId)) continue;
    titles.set(entry.buildingInstanceId, accountKeyOf(entry));
  }
  return titles;
}

/** Who a house belongs to. @returns {'company' | 'city' | 'household'} */
export function houseOwnerKind({ titles, houseId, companyKey }) {
  if (!titles.has(houseId)) return 'company';
  const key = titles.get(houseId);
  if (key === null) return 'city';
  if (key === companyKey) return 'company';
  if (key.startsWith(`${houseId}/`)) return 'household';
  throw new Error(`[house-title] the house ${houseId} belongs to "${key}", which is neither the city, the property company nor its household`);
}
