/**
 * The days computed by the Rust server (anoria-rs/anoria-server/src/protocol.rs). The buildings' rows are held in memory: each day, those
 * that changed are written back in one go (the panels and status icons read them) and handed to the scene to redraw. Only the buildings are
 * fed: nothing is written in the journal, so every money view stays where it was. The server saves the game: joining it brings the local
 * city up to the day it has reached.
 */

const VERSION = 1;

/** What the server says of a building, laid on its row; null when the row already says it. */
function changedRow(row, seen) {
  // The server names only the goods the building holds: the others are at nothing.
  const stocks = { ...Object.fromEntries(Object.keys(row.stocks ?? {}).map((good) => [good, 0])), ...seen.stocks };
  const next = { ...row, type: seen.type, stocks };
  if (seen.level !== undefined) {
    next.level = seen.level;
    next.pop = seen.residents;
  }
  const same = next.type === row.type && next.level === row.level && next.pop === row.pop
    && Object.entries(stocks).every(([good, units]) => (row.stocks?.[good] ?? 0) === units);
  return same ? null : next;
}

/**
 * @param {object} params
 * @param {string} params.url the server's WebSocket
 * @param {{ toArray: () => Promise<object[]>, bulkPut: (rows: object[]) => Promise<unknown>, bulkDelete: (ids: string[]) => Promise<unknown> }} params.table
 * @param {{ load: () => ({ pseudo: string, token: string } | null), save: (session: object) => void, clear: () => void }} params.session
 * @param {() => Promise<void>} params.askLogin asks the player to log in; the session is then in `session`
 */
export function createRemoteSimulation({ url, table, session, askLogin }) {
  let socket = null;
  let waiting = null;
  let rows = null;
  let turn = null;
  /** What joining changed, drawn with the next day. */
  let caughtUp = { changed: [], removed: [] };

  const exchange = (message) => new Promise((resolve, reject) => {
    waiting = { resolve, reject };
    socket.send(JSON.stringify({ version: VERSION, ...message }));
  });

  /** Lays the server's buildings on the rows in memory, and returns the rows that changed. */
  function apply(buildings) {
    const changed = [];
    for (const [id, seen] of Object.entries(buildings)) {
      const row = rows.get(id);
      if (!row) {
        throw new Error(`[server] Le serveur tient un bâtiment (${seen.type}) que cette partie n'a pas. Choisissez « Prefab » au menu, ou décochez le serveur Rust dans les paramètres.`);
      }
      const next = changedRow(row, seen);
      if (!next) continue;
      rows.set(id, next);
      changed.push(next);
    }
    return changed;
  }

  function open() {
    return new Promise((resolve, reject) => {
      const opened = new WebSocket(url);
      const gone = () => new Error(`[server] Le serveur Rust ne répond pas (${url}) : est-il lancé ? Rechargez la page une fois lancé.`);
      opened.onopen = () => resolve(opened);
      opened.onmessage = (event) => waiting?.resolve(JSON.parse(event.data));
      opened.onclose = () => {
        if (socket === opened) socket = null;
        waiting?.reject(gone());
        reject(gone());
      };
    });
  }

  /** Opens the session the player logged in with, asking them to when there is none or the server ended it; returns the snapshot. */
  async function logIn() {
    for (;;) {
      if (!session.load()) await askLogin();
      const held = session.load();
      if (!held) throw new Error('[server] Connexion annulée : rechargez la page pour vous connecter, ou décochez le serveur Rust dans les paramètres.');
      socket = await open();
      const reply = await exchange({ type: 'resume', ...held });
      if (reply.type === 'snapshot') return reply;
      if (reply.reason !== 'bad_login') throw new Error(`[server] ${reply.reason}: ${reply.detail}`);
      session.clear();
    }
  }

  async function join(localTurn) {
    if (socket) return turn;
    rows = new Map((await table.toArray()).map((row) => [row.instanceId, row]));
    const snapshot = await logIn();
    if (snapshot.version !== VERSION) throw new Error(`[server] unknown protocol version ${snapshot.version}`);
    if (snapshot.turn < localTurn) {
      socket.close();
      throw new Error(`[server] Le serveur est au jour ${snapshot.turn}, cette partie au jour ${localTurn}. Choisissez « Prefab » au menu pour repartir de la sauvegarde du serveur.`);
    }
    const changed = apply(snapshot.buildings);
    // What the saved game no longer holds (a felled tree) leaves this one.
    const removed = [...rows.keys()].filter((id) => !(id in snapshot.buildings));
    for (const id of removed) rows.delete(id);
    await table.bulkDelete(removed);
    await table.bulkPut(changed);
    caughtUp = { changed, removed };
    turn = snapshot.turn;
    return turn;
  }

  return {
    /** Connects (once) and brings the city up to the saved game. `localTurn`: the turn this game is at. Returns the server's turn. */
    join,

    /**
     * Plays the next day.
     * @returns {Promise<{ serverMs: number, turn: number, changed: object[], removed: string[], rows: Map<string, object> }>} `serverMs`: from the
     *   question to the answer, network included; `changed`: the rows to redraw; `rows`: every row, by instance id
     */
    async advance() {
      if (!socket) throw new Error('[server] La connexion au serveur Rust est perdue : rechargez la page.');
      const asked = performance.now();
      const day = await exchange({ type: 'advance' });
      const serverMs = performance.now() - asked;
      if (day.type === 'refused') throw new Error(`[server] the day was refused (${day.reason}): ${day.detail}`);
      if (day.turn !== turn + 1) throw new Error(`[server] the server played turn ${day.turn}, the game expected ${turn + 1}`);
      turn = day.turn;
      for (const id of day.removed) rows.delete(id);
      // A row changed twice (on joining, then by the day) is redrawn once, as it now is.
      const changed = new Map([...caughtUp.changed, ...apply(day.buildings)].map((row) => [row.instanceId, row]));
      const drawn = [...changed.values()].filter((row) => rows.has(row.instanceId));
      const removed = [...caughtUp.removed, ...day.removed];
      caughtUp = { changed: [], removed: [] };
      await table.bulkDelete(day.removed);
      await table.bulkPut(drawn);
      return { serverMs, turn, changed: drawn, removed, rows };
    },
  };
}
