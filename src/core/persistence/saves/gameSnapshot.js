/**
 * The whole of a game, as a saved game holds it: every table of the game's database and the few things of the tab that say which game it is.
 * Loading it gives the database back as it was, and the game opens on it as after a reload of the page.
 */

const FORMAT = 1;
/** What the tab holds of the running game (its mode, its mission, its map). */
const TAB_KEYS = ['anoria.gameMode', 'anoria.missionId', 'anoria.missionMapLayoutId', 'anoria.customMapLayout'];
/** Deaths are counted in memory: a loaded game finds them here as it starts. */
export const PENDING_DEATHS_KEY = 'anoria.pendingDeaths';

/** Leaving a game: what the tab held of it goes with its database. */
export function forgetTabGame(tab) {
  for (const key of [...TAB_KEYS, PENDING_DEATHS_KEY]) tab.removeItem(key);
}

/** A value a JSON cannot hold as it is would come back changed: the save is refused, naming it. */
function assertJson(value, path) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || value === undefined) return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`[save] ${path} is ${value}: it cannot be saved`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertJson(item, `${path}[${index}]`));
    return;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && Object.getPrototypeOf(prototype) !== null) {
    throw new Error(`[save] ${path} is a ${value.constructor?.name ?? typeof value}: it cannot be saved`);
  }
  for (const [key, item] of Object.entries(value)) assertJson(item, `${path}.${key}`);
}

/**
 * @param {object} params
 * @param {import('dexie').Dexie} params.db the game's database
 * @param {Storage} params.tab the tab's storage
 * @param {string} params.hamletId the hamlet shown
 * @param {Record<string, number>} params.deaths the deaths counted, by cause
 */
export async function takeSnapshot({ db, tab, hamletId, deaths }) {
  const tables = {};
  await db.transaction('r', db.tables, async () => {
    for (const table of db.tables) {
      const rows = await table.toArray();
      // A house's residents are counted from the citizens, never stored (db.js).
      tables[table.name] = table.name === 'houses' ? rows.map(({ pop: _counted, ...row }) => row) : rows;
    }
  });
  assertJson(tables, 'tables');
  const session = Object.fromEntries(TAB_KEYS.map((key) => [key, tab.getItem(key)]).filter(([, value]) => value !== null));
  return { format: FORMAT, dbVersion: db.verno, hamletId, deaths, session, tables };
}

/** Refuses a saved game this version of the game cannot open, before anything of the current one is touched. */
export function assertLoadable(snapshot, db) {
  if (snapshot?.format !== FORMAT) throw new Error(`Cette sauvegarde est d'un format inconnu (${snapshot?.format}).`);
  if (snapshot.dbVersion !== db.verno) {
    throw new Error(`Cette sauvegarde vient d'une autre version du jeu (base ${snapshot.dbVersion}, jeu ${db.verno}) : elle ne peut pas être chargée.`);
  }
  const names = db.tables.map((table) => table.name);
  const unknown = Object.keys(snapshot.tables).filter((name) => !names.includes(name));
  if (unknown.length) throw new Error(`Cette sauvegarde contient des tables que le jeu n'a pas : ${unknown.join(', ')}.`);
}

/**
 * Writes a saved game into the game's database, which must be empty, and into the tab.
 * @param {object} params
 * @param {object} params.snapshot
 * @param {import('dexie').Dexie} params.db
 * @param {Storage} params.tab
 */
export async function restoreSnapshot({ snapshot, db, tab }) {
  assertLoadable(snapshot, db);
  await db.transaction('rw', db.tables, async () => {
    for (const [name, rows] of Object.entries(snapshot.tables)) await db.table(name).bulkAdd(rows);
  });
  for (const key of TAB_KEYS) {
    if (key in snapshot.session) tab.setItem(key, snapshot.session[key]);
    else tab.removeItem(key);
  }
  tab.setItem(PENDING_DEATHS_KEY, JSON.stringify(snapshot.deaths));
}
