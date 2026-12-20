/**
 * The days computed by the Rust server (anoria-rs/anoria-server/src/protocol.rs). The server holds its own copy of the game: the game is sent to
 * it when joining, when it changed in the browser (the player built, set something) and when a month opens, so that what is in force is current.
 * Each day, everything the server changed is written into the browser's database, which stays the whole game: it saves as any game.
 */

import { ServerUnreachable } from './savesApi.js';

const VERSION = 1;
/** A game changed again while its day was computed is sent again; this many times in a row means something writes all the time. */
const MAX_TRIES = 5;

/**
 * @param {object} params
 * @param {string} params.url the server's WebSocket
 * @param {{ load: () => ({ pseudo: string, token: string } | null), save: (session: object) => void, clear: () => void }} params.session
 * @param {() => Promise<void>} params.askLogin asks the player to log in; the session is then in `session`
 * @param {(turn: number) => Promise<{ hamletId: string }>} params.readGame the game in the browser, as the server opens it
 * @param {{ changed: () => boolean, reset: () => void, applying: (work: () => Promise<void>) => Promise<void> }} params.watch
 * @param {(day: object) => Promise<void>} params.applyDay writes a day into the game
 */
export function createRemoteSimulation({ url, session, askLogin, readGame, watch, applyDay }) {
  let socket = null;
  let waiting = null;
  /** The turn and hamlet of the server's copy. */
  let held = null;

  const exchange = (message) => new Promise((resolve, reject) => {
    waiting = { resolve, reject };
    socket.send(JSON.stringify({ version: VERSION, ...message }));
  });

  function connect() {
    return new Promise((resolve, reject) => {
      const opened = new WebSocket(url);
      const gone = () => new ServerUnreachable(`[server] Le serveur Rust ne répond pas (${url}) : est-il lancé ? Rechargez la page une fois lancé.`);
      opened.onopen = () => resolve(opened);
      opened.onmessage = (event) => waiting?.resolve(JSON.parse(event.data));
      opened.onclose = () => {
        if (socket === opened) socket = null;
        held = null;
        waiting?.reject(gone());
        reject(gone());
      };
    });
  }

  /** Opens the session the player logged in with, asking them to when there is none or the server ended it. */
  async function logIn() {
    for (;;) {
      if (!session.load()) await askLogin();
      const known = session.load();
      if (!known) throw new Error('[server] Connexion annulée : rechargez la page pour vous connecter, ou décochez le serveur Rust dans les paramètres.');
      socket = await connect();
      const reply = await exchange({ type: 'resume', ...known });
      if (reply.type === 'ready') {
        if (reply.version !== VERSION) throw new Error(`[server] unknown protocol version ${reply.version}`);
        return;
      }
      if (reply.reason !== 'bad_login') throw new Error(`[server] ${reply.reason}: ${reply.detail}`);
      session.clear();
    }
  }

  /** Sends the game as it stands at `turn`. */
  async function send(turn) {
    watch.reset();
    const game = await readGame(turn);
    const reply = await exchange({ type: 'open', ...game });
    if (reply.type !== 'snapshot') throw new Error(`[server] Le serveur Rust ne sait pas encore jouer cette partie : ${reply.detail}`);
    held = { turn: reply.turn, hamletId: game.hamletId };
  }

  return {
    /** Connects (once) and has the server open the game, which stands at `turn`. */
    async join(turn) {
      if (socket) return;
      await logIn();
      await send(turn);
    },

    /**
     * Plays day `turn` and writes it into the game.
     * @param {{ turn: number, hamletId: string, opensMonth: boolean }} params
     * @returns {Promise<{ serverMs: number, day: object }>} `serverMs`: from the question to the answer, network included; `day`: the server's answer
     */
    async advance({ turn, hamletId, opensMonth }) {
      if (!socket) throw new ServerUnreachable('[server] La connexion au serveur Rust est perdue : rechargez la page.');
      let stale = opensMonth || watch.changed() || held?.turn !== turn - 1 || held?.hamletId !== hamletId;
      for (let tries = 0; tries < MAX_TRIES; tries += 1) {
        if (stale) await send(turn - 1);
        const asked = performance.now();
        const day = await exchange({ type: 'advance' });
        const serverMs = performance.now() - asked;
        if (day.type === 'refused') throw new Error(`[server] the day was refused (${day.reason}): ${day.detail}`);
        if (day.turn !== turn) throw new Error(`[server] the server played turn ${day.turn}, the game expected ${turn}`);
        // The player changed the game while the day was computed: that day is dropped and played again on the game as it is.
        stale = watch.changed();
        if (stale) continue;
        await watch.applying(() => applyDay(day));
        held = { turn, hamletId };
        return { serverMs, day };
      }
      throw new Error('[server] the game changes all the time: no day can be computed from it');
    },
  };
}
