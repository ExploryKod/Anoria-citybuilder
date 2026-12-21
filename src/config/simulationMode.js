/**
 * Who computes the days: the game itself, or the Rust server. A global setting, read when a game is opened. Until the player chooses, it is what
 * the publication declares (`VITE_SIMULATION_MODE`): `server` where the Rust server runs, `js` on a host that only serves files.
 */
const KEY = 'anoria.simulation';

export const SIMULATION_MODES = Object.freeze({ JS: 'js', SERVER: 'server' });

function publishedMode() {
  const declared = import.meta.env?.VITE_SIMULATION_MODE;
  if (!Object.values(SIMULATION_MODES).includes(declared)) {
    throw new Error(`[simulation] VITE_SIMULATION_MODE is "${declared}": declare "server" or "js" in .env`);
  }
  return declared;
}

export function getSimulationMode() {
  const stored = localStorage.getItem(KEY);
  if (stored === null) return publishedMode();
  if (!Object.values(SIMULATION_MODES).includes(stored)) throw new Error(`[simulation] unknown mode "${stored}" in ${KEY}`);
  return stored;
}

export function setSimulationMode(mode) {
  if (!Object.values(SIMULATION_MODES).includes(mode)) throw new Error(`[simulation] unknown mode "${mode}"`);
  localStorage.setItem(KEY, mode);
}
