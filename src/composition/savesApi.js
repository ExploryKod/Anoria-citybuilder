/**
 * The account and its saved games on the server (anoria-rs/anoria-server/src/api.rs). The session is a cookie the page cannot read, which the
 * browser sends with these calls and with the WebSocket of the server-computed days; only the pseudo logged in is kept here.
 */

const SESSION_KEY = 'anoria.server.session';
const BASE = '/anoria-api';

export const serverSession = {
  load: () => JSON.parse(localStorage.getItem(SESSION_KEY)),
  save: (session) => localStorage.setItem(SESSION_KEY, JSON.stringify(session)),
  clear: () => localStorage.removeItem(SESSION_KEY),
};

export class ServerUnreachable extends Error {}
export class NotLoggedIn extends Error {}

const REACHABLE_KEY = 'anoria.server.reachable';

/** Whether the server answered the last call of this browsing session; null before any. */
export const lastReachability = () => JSON.parse(sessionStorage.getItem(REACHABLE_KEY));
export const reportReachability = (reachable) => sessionStorage.setItem(REACHABLE_KEY, JSON.stringify(reachable));

function unreachable(options) {
  reportReachability(false);
  return new ServerUnreachable('Le serveur ne fonctionne pas pour le moment.', options);
}

/** How long "who am I?" may stay without an answer before the server is taken as absent, in ms. The other calls carry whole games and are given their time. */
const SESSION_TIMEOUT = 10000;

async function call(method, path, body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    const signal = method === 'GET' && path === '/session' ? AbortSignal.timeout(SESSION_TIMEOUT) : undefined;
    // Never from the browser's cache: a "not found" kept from before the server was there would hide it.
    response = await fetch(`${BASE}${path}`, { method, headers, signal, cache: 'no-store', body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (error) {
    throw unreachable({ cause: error });
  }
  if (response.status === 401) {
    reportReachability(true);
    serverSession.clear();
    throw new NotLoggedIn('Vous n’êtes pas connecté.');
  }
  const json = response.headers.get('content-type')?.startsWith('application/json');
  if (!response.ok) {
    // The server says why in plain text; the development proxy answers an empty error when no server listens. nginx, in front, answers a page of
    // its own when it is the one that refuses: a limit it holds, or else (404, 502…) there is no server behind it.
    const ownPage = response.headers.get('content-type')?.startsWith('text/html');
    if (ownPage && response.status === 429) throw new Error('Trop de demandes à la suite : réessayez dans quelques secondes.');
    if (ownPage && response.status === 413) throw new Error('Cette partie est trop grosse pour être envoyée au serveur.');
    if (ownPage) {
      console.warn(`[server] ${method} ${BASE}${path} answered ${response.status} with a web page: no server behind it`);
      throw unreachable();
    }
    const reason = await response.text();
    if (!reason) throw unreachable();
    reportReachability(true);
    throw new Error(`Le serveur a refusé : ${reason}`);
  }
  if (!json) throw unreachable();
  reportReachability(true);
  return response.json();
}

export async function login(pseudo, password) {
  serverSession.clear();
  serverSession.save(await call('POST', '/session', { pseudo, password }));
}

/** Ends the session on the server, then forgets it here. */
export async function logout() {
  await call('DELETE', '/session');
  serverSession.clear();
}

/** The pseudo logged in; throws `NotLoggedIn` or `ServerUnreachable`. */
export const whoAmI = async () => (await call('GET', '/session')).pseudo;

/** What the account logged in may keep, as the server declares it: `{ saves, profiles, saveBytes }`. */
export async function accountLimits() {
  const { limits } = await call('GET', '/session');
  if (!limits) throw new Error('[server] the server declares no limits for this account: it is an older one, publish it again');
  return limits;
}

const figure = (value) => value.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
export const inMegabytes = (bytes) => (bytes < 1024 ** 3 ? `${figure(bytes / 1024 ** 2)} Mo` : `${figure(bytes / 1024 ** 3)} Go`);

/** The account's saved games, and the place all the saved games of the server take: `{ saves, storage: { used, total } }`, in bytes. */
export async function listSaves() {
  const held = await call('GET', '/saves');
  if (!held.storage) throw new Error('[server] the server does not say what place is left: it is an older one, publish it again');
  return held;
}
export const createSave = async (name, turn, data) => (await call('POST', '/saves', { name, turn, data })).id;
export const overwriteSave = (id, turn, data) => call('PUT', `/saves/${encodeURIComponent(id)}`, { turn, data });
export const renameSave = (id, name) => call('PATCH', `/saves/${encodeURIComponent(id)}`, { name });
export const deleteSave = (id) => call('DELETE', `/saves/${encodeURIComponent(id)}`);
export const readSave = async (id) => (await call('GET', `/saves/${encodeURIComponent(id)}`)).data;

/** The players the account has made (a household's members, as in Pharaoh): a mission is played by one of them. */
export const listProfiles = async () => (await call('GET', '/profiles')).profiles;
export const createProfile = (name) => call('POST', '/profiles', { name });
export const deleteProfile = (name) => call('DELETE', `/profiles/${encodeURIComponent(name)}`);
