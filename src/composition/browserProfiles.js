/**
 * The profiles kept by this browser alone, for when the server is off or does not answer: they are lost with the browser's data and are not on another
 * device. The first one is always there, the same the server gives an account.
 */
import { playerNameProblem, requirePlayerName } from '../shared/player-identity/PlayerNamePolicy.js';

const KEY = 'anoria.browserProfiles';
export const FIRST_PROFILE = 'Alekso';

function made() {
  const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]');
  if (!Array.isArray(stored)) throw new Error(`[profiles] ${KEY} does not hold a list`);
  // A name read back is as untrusted as one typed (PlayerNamePolicy.js).
  return stored.filter((name) => playerNameProblem(name) === null);
}

export const listBrowserProfiles = () => [FIRST_PROFILE, ...made()];

export function createBrowserProfile(typed) {
  const name = requirePlayerName(typed);
  if (listBrowserProfiles().includes(name)) throw new Error('Ce profil existe déjà.');
  localStorage.setItem(KEY, JSON.stringify([...made(), name]));
}

export const deleteBrowserProfile = (name) => localStorage.setItem(KEY, JSON.stringify(made().filter((held) => held !== name)));
