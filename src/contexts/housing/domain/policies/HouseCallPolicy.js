import { ARRIVAL_MIN_ROOM } from '../../../../shared/population/HouseMovesCatalog.js';
import { mourningDaysLeft } from '../../../../shared/population/MourningPolicy.js';
import { houseIsOutsideHealth } from '../../../../shared/population/workforceQueries.js';
import { maxPopulationForLevel, residentialGroupOfType } from './HouseCapacityPolicy.js';

/** Which houses can take a group in. */

/** @param {{ type: string, level: number, pop: number }} house @returns {number} the places nobody lives in */
export const roomOf = (house) => maxPopulationForLevel(house.level, residentialGroupOfType(house.type)) - house.pop;

/**
 * Whether a group would settle in this house: it has room, and nobody moves into a house in distress (a rent it cannot pay, ...) nor into one serving the penalty that follows
 * (RunDepartures.js), nor into one that mourns (MourningPolicy.js). The founders' house takes nobody, and a rich household keeps for itself the house it bought.
 * @param {object} house @param {number} turn
 */
export const canTakeGroup = (house, turn) => !houseIsOutsideHealth(house.type) && !(house.wealthy && house.pop > 0) && roomOf(house) >= ARRIVAL_MIN_ROOM
  && Object.keys(house.departures ?? {}).length === 0 && Object.keys(house.repopulationBans ?? {}).length === 0 && mourningDaysLeft(house, turn) === 0;

/** Whether a place is still to offer there today: no group has booked it, nor just moved in. @param {object} house @param {number} turn */
export const isOnOffer = (house, turn) => canTakeGroup(house, turn) && (house.booking ?? null) === null && house.movedIn?.turn !== turn;
