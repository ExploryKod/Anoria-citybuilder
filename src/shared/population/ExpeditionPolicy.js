/** The explorers under way: `house.expedition = { citizenId, cityId, left, reaches, back, found }`, one at most per house. `found`: null until he has reached the city, then whether a group will come. */

/** The citizen of a house who is on a journey; null when everyone is home. @param {{ expedition?: { citizenId: string } | null }} house */
export const travellerOf = (house) => house.expedition?.citizenId ?? null;

/** @param {{ expedition?: object | null }} house @returns {0 | 1} how many of its people are away */
export const awayFrom = (house) => (travellerOf(house) === null ? 0 : 1);
