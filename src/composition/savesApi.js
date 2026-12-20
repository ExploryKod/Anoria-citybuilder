/**
 * The account and its saved games on the server (anoria-rs/anoria-server/src/api.rs). The session (pseudo and token) is kept in the browser,
 * the same one the server-computed days use.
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

async function call(method, path, body) {
  const session = serverSession.load();
  const headers = {};
  if (session) headers.Authorization = `Bearer ${session.pseudo}:${session.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (error) {
    throw new ServerUnreachable('Le serveur de sauvegarde est injoignable.', { cause: error });
  }
  if (response.status === 401) {
    serverSession.clear();
    throw new NotLoggedIn('Vous n’êtes pas connecté.');
  }
  const json = response.headers.get('content-type')?.startsWith('application/json');
  if (!response.ok) {
    // The server says why in plain text; the development proxy answers an empty error when no server listens.
    const reason = await response.text();
    if (!reason) throw new ServerUnreachable('Le serveur de sauvegarde est injoignable.');
    throw new Error(`Le serveur a refusé : ${reason}`);
  }
  if (!json) throw new ServerUnreachable('Le serveur de sauvegarde est injoignable.');
  return response.json();
}

export async function login(pseudo, password) {
  serverSession.clear();
  serverSession.save(await call('POST', '/session', { pseudo, password }));
}

/** The pseudo logged in; throws `NotLoggedIn` or `ServerUnreachable`. */
export const whoAmI = async () => (await call('GET', '/session')).pseudo;

export const listSaves = async () => (await call('GET', '/saves')).saves;
export const createSave = async (name, turn, data) => (await call('POST', '/saves', { name, turn, data })).id;
export const overwriteSave = (id, turn, data) => call('PUT', `/saves/${encodeURIComponent(id)}`, { turn, data });
export const renameSave = (id, name) => call('PATCH', `/saves/${encodeURIComponent(id)}`, { name });
export const deleteSave = (id) => call('DELETE', `/saves/${encodeURIComponent(id)}`);
export const readSave = async (id) => (await call('GET', `/saves/${encodeURIComponent(id)}`)).data;
