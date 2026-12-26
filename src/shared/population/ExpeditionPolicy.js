import { EXPEDITION_MEALS_PER_GROUP, EXPEDITION_REACH_DAYS, EXPLORER_DESTINATIONS } from './ImmigrationCatalog.js';

/**
 * The explorers under way: `house.expedition = { citizenId, cityId, left, reaches, back, groups, visited, found, placeId? }`, one at most per house. `groups`: how many he took provisions for, so
 * the cities he goes to; `visited`: those he has been to; `found`: the groups that will come; `cityId`: where he goes, or the last he saw; `reaches`: when he gets there.
 * @typedef {{ citizenId: string, cityId: string, left: number, reaches: number, back: number, groups: number, visited: number, found: number, placeId?: string }} Expedition
 */

/** The city of a journey that starts on that day. @param {number} turn */
export const firstCityOf = (turn) => EXPLORER_DESTINATIONS[turn % EXPLORER_DESTINATIONS.length];

/** @param {{ citizenId: string, turn: number, groups: number, placeId?: string }} params `placeId`: the one house it is for @returns {Expedition} */
export function startExpedition({ citizenId, turn, groups, placeId }) {
  return {
    citizenId, cityId: firstCityOf(turn), left: turn, reaches: turn + EXPEDITION_REACH_DAYS, back: turn + groups * EXPEDITION_MEALS_PER_GROUP, groups, visited: 0, found: 0,
    ...(placeId ? { placeId } : {}),
  };
}

/** The groups he still looks for. @param {Expedition} trip */
export const groupsToFind = ({ groups, visited }) => groups - visited;

/** What a journey becomes once he has spoken in the city he reached: he goes on to the next one, or home. @param {Expedition} trip @param {boolean} convinced @returns {Expedition} */
export function afterCity(trip, convinced) {
  const seen = { ...trip, visited: trip.visited + 1, found: trip.found + (convinced ? 1 : 0) };
  if (groupsToFind(seen) === 0) return seen;
  const next = (EXPLORER_DESTINATIONS.indexOf(trip.cityId) + 1) % EXPLORER_DESTINATIONS.length;
  return { ...seen, cityId: EXPLORER_DESTINATIONS[next], reaches: trip.reaches + EXPEDITION_MEALS_PER_GROUP };
}

/** The citizen of a house who is on a journey; null when everyone is home. @param {{ expedition?: { citizenId: string } | null }} house */
export const travellerOf = (house) => house.expedition?.citizenId ?? null;

/** @param {{ expedition?: object | null }} house @returns {0 | 1} how many of its people are away */
export const awayFrom = (house) => (travellerOf(house) === null ? 0 : 1);
