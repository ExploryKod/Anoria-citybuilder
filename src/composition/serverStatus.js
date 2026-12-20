/**
 * The server switch and what the server answers. Off, the game is whole in the browser and nothing calls the server. On, the server is asked once
 * per browsing session (and again when the player asks): after that, the calls made to it say whether it still answers.
 */
import { SIMULATION_MODES, getSimulationMode, setSimulationMode } from '../config/simulationMode.js';
import { NotLoggedIn, ServerUnreachable, lastReachability, whoAmI } from './savesApi.js';

export const SERVER_STATES = Object.freeze({ OFF: 'off', ONLINE: 'online', OFFLINE: 'offline' });

export const isServerOn = () => getSimulationMode() === SIMULATION_MODES.SERVER;

/** @param {{ again?: boolean }} [options] `again`: asks the server even if it has already answered */
export async function serverState({ again = false } = {}) {
  if (!isServerOn()) return SERVER_STATES.OFF;
  if (again || lastReachability() === null) {
    try {
      await whoAmI();
    } catch (error) {
      if (!(error instanceof NotLoggedIn || error instanceof ServerUnreachable)) throw error;
    }
  }
  return lastReachability() ? SERVER_STATES.ONLINE : SERVER_STATES.OFFLINE;
}

/** Turns the server on or off; on, it is asked at once. */
export async function switchServer(on) {
  setSimulationMode(on ? SIMULATION_MODES.SERVER : SIMULATION_MODES.JS);
  return serverState({ again: true });
}
