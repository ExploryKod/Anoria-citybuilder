/** Who computes the days: the game itself, or the Rust server. A global setting, read when a game is opened. */
const KEY = 'anoria.simulation';

export const SIMULATION_MODES = Object.freeze({ JS: 'js', SERVER: 'server' });

export function getSimulationMode() {
  const stored = localStorage.getItem(KEY);
  if (stored === null) return SIMULATION_MODES.JS;
  if (!Object.values(SIMULATION_MODES).includes(stored)) throw new Error(`[simulation] unknown mode "${stored}" in ${KEY}`);
  return stored;
}

export function setSimulationMode(mode) {
  if (!Object.values(SIMULATION_MODES).includes(mode)) throw new Error(`[simulation] unknown mode "${mode}"`);
  localStorage.setItem(KEY, mode);
}
