/**
 * The days computed by the Rust server (anoria-rs/anoria-server/src/protocol.rs). The server holds its own copy of the game: the game is sent to
 * it when joining, when it changed in the browser (the player built, set something) and when a month opens, so that what is in force is current.
 * Each day, everything the server changed is written into the browser's database, which stays the whole game: it saves as any game.
 *
 * A lost connection is not a failed day: a day is written only once its answer is in, so the game is reconnected, sent again and the same day
 * asked again, as long as it takes. A server that answers and refuses is a failure.
 */

import { ServerUnreachable, inMegabytes } from './savesApi.js';

/** The server, or one of the account's limits, says no: trying again by itself would change nothing. `reason` is the protocol's. */
export class ServerRefusal extends Error {
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

const VERSION = 1;
/** A game changed again while its day was computed is sent again; this many times in a row means something writes all the time. */
const MAX_TRIES = 5;
/** Waits between two attempts to reach the server again, in ms; the last one repeats. */
const RETRY_DELAYS = [1000, 2000, 5000, 10000];
/** A connection can die without saying so (a phone changing network): no answer in this long and it is given up, in ms. */
const ANSWER_TIMEOUT = 120000;

/**
 * @param {object} params
 * @param {string} params.url the server's WebSocket
 * @param {{ load: () => ({ pseudo: string } | null), clear: () => void }} params.session who is logged in; the proof is the browser's cookie
 * @param {() => Promise<void>} params.askLogin asks the player to log in; the session is then in `session`
 * @param {(turn: number) => Promise<{ hamletId: string }>} params.readGame the game in the browser, as the server opens it
 * @param {{ changed: () => boolean, reset: () => void, applying: (work: () => Promise<void>) => Promise<void> }} params.watch
 * @param {(day: object) => Promise<void>} params.applyDay writes a day into the game
 * @param {(error: Error) => void} params.onLost the server cannot be reached; another attempt follows
 * @param {(size: number, most: number) => void} params.onSize the game being sent, and the largest the account may send, in bytes
 */
export function createRemoteSimulation({ url, session, askLogin, readGame, watch, applyDay, onLost, onSize }) {
  let socket = null;
  /** The largest game the account may send, as the server says once logged in. */
  let largest = 0;
  let waiting = null;
  /** The turn and hamlet of the server's copy. */
  let held = null;

  const gone = () => new ServerUnreachable(`[server] Le serveur Rust ne répond pas (${url}).`);

  function drop() {
    const dropped = socket;
    socket = null;
    held = null;
    dropped?.close();
  }

  const written = (message) => JSON.stringify({ version: VERSION, ...message });

  /** Sends a written message and gives the server's answer. */
  const exchange = (message) => new Promise((resolve, reject) => {
    if (!socket) {
      reject(gone());
      return;
    }
    const timer = setTimeout(() => {
      drop();
      waiting.reject(gone());
    }, ANSWER_TIMEOUT);
    const settle = (done) => (value) => {
      clearTimeout(timer);
      waiting = null;
      done(value);
    };
    waiting = { resolve: settle(resolve), reject: settle(reject) };
    socket.send(message);
  });

  function connect() {
    return new Promise((resolve, reject) => {
      const opened = new WebSocket(url);
      opened.onopen = () => resolve(opened);
      // A connection that was given up may still speak or close late: only the current one is heard.
      opened.onmessage = (event) => {
        if (socket === opened) waiting?.resolve(JSON.parse(event.data));
      };
      opened.onclose = () => {
        if (socket === opened) {
          socket = null;
          held = null;
          waiting?.reject(gone());
        }
        reject(gone());
      };
    });
  }

  /** Opens the session the player logged in with, asking them to when there is none or the server ended it. */
  async function logIn() {
    for (;;) {
      if (!session.load()) await askLogin();
      if (!session.load()) throw new ServerRefusal('not_logged_in', 'La connexion au serveur a été annulée.');
      socket = await connect();
      const reply = await exchange(written({ type: 'resume' }));
      if (reply.type === 'ready') {
        if (reply.version !== VERSION) throw new Error(`[server] unknown protocol version ${reply.version}`);
        largest = reply.limits?.messageBytes;
        if (!largest) throw new Error('[server] the server declares no size limit: it is an older one, publish it again');
        return;
      }
      if (reply.reason !== 'bad_login') refuse(reply);
      // The next socket is opened with the cookie of the new login.
      session.clear();
      drop();
    }
  }

  /** The server said no: the conversation is over (it may have ended it already), and the next attempt starts a new one. */
  function refuse(reply) {
    drop();
    throw new ServerRefusal(reply.reason, reply.detail);
  }

  /** Sends the game as it stands at `turn`. */
  async function send(turn) {
    watch.reset();
    const game = await readGame(turn);
    const message = written({ type: 'open', ...game });
    const size = new TextEncoder().encode(message).length;
    if (size > largest) {
      drop();
      throw new ServerRefusal('too_large', `Cette partie pèse ${inMegabytes(size)} : le serveur n’en calcule pas de plus de ${inMegabytes(largest)} pour ce compte.`);
    }
    onSize(size, largest);
    const reply = await exchange(message);
    if (reply.type !== 'snapshot') refuse(reply);
    held = { turn: reply.turn, hamletId: game.hamletId };
  }

  /** Runs `work`, again after a wait each time the server cannot be reached. */
  async function reconnecting(work) {
    for (let failures = 0; ; failures += 1) {
      try {
        return await work();
      } catch (error) {
        if (!(error instanceof ServerUnreachable)) throw error;
        drop();
        onLost(error);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS[Math.min(failures, RETRY_DELAYS.length - 1)]));
      }
    }
  }

  async function playDay({ turn, hamletId, opensMonth }) {
    if (!socket) await logIn();
    let stale = opensMonth || watch.changed() || held?.turn !== turn - 1 || held?.hamletId !== hamletId;
    for (let tries = 0; tries < MAX_TRIES; tries += 1) {
      if (stale) await send(turn - 1);
      const asked = performance.now();
      const day = await exchange(written({ type: 'advance' }));
      const serverMs = performance.now() - asked;
      if (day.type === 'refused') refuse(day);
      if (day.turn !== turn) throw new Error(`[server] the server played turn ${day.turn}, the game expected ${turn}`);
      // The player changed the game while the day was computed: that day is dropped and played again on the game as it is.
      stale = watch.changed();
      if (stale) continue;
      await watch.applying(() => applyDay(day));
      held = { turn, hamletId };
      return { serverMs, day };
    }
    throw new Error('[server] the game changes all the time: no day can be computed from it');
  }

  return {
    /** Connects (once) and has the server open the game, which stands at `turn`. */
    join: (turn) => reconnecting(async () => {
      if (socket) return;
      await logIn();
      await send(turn);
    }),

    /**
     * Plays day `turn` and writes it into the game.
     * @param {{ turn: number, hamletId: string, opensMonth: boolean }} params
     * @returns {Promise<{ serverMs: number, day: object }>} `serverMs`: from the question to the answer, network included; `day`: the server's answer
     */
    advance: (params) => reconnecting(() => playDay(params)),
  };
}
