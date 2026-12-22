/** A game whose days the Rust server computes: what the turn does in that case, and the line that says how long the server took. */
import { ServerRefusal, createRemoteSimulation } from '../../composition/remoteSimulation.js';
import { noticeModal } from '../dom/shell/ConfirmModal.js';
import { readGame } from '../../composition/rustGameInputs.js';
import { applyServerDay, fundCompaniesBeforeMonth } from '../../composition/applyServerDay.js';
import { watchGame } from '../../composition/serverGameWatch.js';
import { ServerUnreachable, inMegabytes, reportReachability, serverSession } from '../../composition/savesApi.js';
import { serverIndicator } from '../dom/shell/serverIndicator.js';
import db from '../../core/persistence/dexie/db.js';
import { requireActiveHamletId } from '../../core/persistence/hamlet/hamletSession.js';
import { TimeManager } from '../../shared/time/TimeManager.js';
import { openLogin } from '../dom/saves/loginDialog.js';
import '../dom/styles/server-mode.css';

/** Past this share of the account's largest game, its size is shown. */
const SIZE_WARNING = 0.8;

/** Past this many attempts in a row, the player is told the game is waiting for the server, not merely reconnecting. */
const ABSENT_AFTER = 3;

/** The width under which the HUD stacks its buttons in the top-right corner (hud.css, hudTopRight.js). */
const TOUCH_HUD_QUERY = '(max-width: 1024px)';

/**
 * The server's place in the HUD: its light (with its word on a wide screen), and what it last did when the player asks, or by itself when something is
 * wrong. It sits with the date and the funds; on a narrow screen it is one more button of the top-right stack.
 */
function createServerChip() {
  const column = document.querySelector('.hud-bar__end');
  const stack = document.querySelector('.hud-top-right');
  if (!column || !stack) throw new Error('[server] .hud-bar__end or .hud-top-right is missing from game.html');

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'server-chip__button';
  button.setAttribute('aria-expanded', 'false');
  const detail = document.createElement('p');
  detail.className = 'server-chip__detail';
  detail.setAttribute('role', 'status');
  detail.hidden = true;
  const chip = document.createElement('div');
  chip.className = 'server-chip';
  chip.append(button, detail);

  const open = (shown) => {
    detail.hidden = !shown;
    button.setAttribute('aria-expanded', shown ? 'true' : 'false');
  };
  button.addEventListener('click', () => open(detail.hidden));

  const touch = window.matchMedia(TOUCH_HUD_QUERY);
  const place = () => (touch.matches ? stack : column).append(chip);
  touch.addEventListener('change', place);

  let wrong = false;
  return {
    /** @param {'online' | 'connecting' | 'offline'} state @param {string} text what the server last did, or why it did not */
    show(state, text) {
      const reachable = state !== 'offline';
      const indicator = serverIndicator(state);
      button.replaceChildren(indicator);
      button.setAttribute('aria-label', indicator.textContent);
      button.title = indicator.textContent;
      detail.textContent = text;
      // Opened by itself when the server stops answering, closed by itself when it is back: in between the player's choice stands.
      if (wrong === reachable) open(!reachable);
      wrong = !reachable;
      if (!chip.isConnected) place();
    },
  };
}

export function createServerMode() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const remote = createRemoteSimulation({
    url: `${protocol}//${location.host}/anoria-ws`,
    readGame,
    askLogin: openLogin,
    session: serverSession,
    watch: watchGame(db),
    applyDay: applyServerDay,
    onLost: () => {
      failures += 1;
      tell(false, failures < ABSENT_AFTER
        ? 'connexion perdue, nouvelle tentative…'
        : 'le jeu attend le serveur et réessaie de lui-même. Votre partie reste dans ce navigateur tant que vous ne la quittez pas');
    },
    onSize: (size, most) => {
      sizeNote = size > most * SIZE_WARNING ? ` · partie de ${inMegabytes(size)} sur ${inMegabytes(most)} permis` : '';
    },
  });
  /** Said beside the light while the game nears the largest the account may send. */
  let sizeNote = '';

  const chip = createServerChip();
  /** Attempts in a row that found no server, and whether one ever answered in this game. */
  let failures = 0;
  let joined = false;

  /** The server's light and what it last did. */
  const tell = (reachable, text) => {
    reportReachability(reachable);
    chip.show(reachable ? 'online' : 'offline', `${text.charAt(0).toUpperCase()}${text.slice(1)}${sizeNote}`);
  };
  /** A refusal pauses the game (game.js): the player is told why, and what to do about it. */
  const explain = (refusal) => {
    // The limits of the account are said in the player's words already; anything else is the server failing on this game.
    const limit = {
      demo_full: 'Réessayez dans quelques minutes avec le bouton **lecture**.',
      too_large: 'Le serveur ne peut plus faire avancer cette partie avec ce compte.',
      not_logged_in: 'Appuyez sur **lecture** pour vous connecter.',
    }[refusal.reason];
    const next = limit ?? 'Appuyez sur **lecture** pour réessayer.';
    const why = limit ? refusal.message.charAt(0).toUpperCase() + refusal.message.slice(1) : `Le serveur n’a pas pu calculer le jour : ${refusal.message}`;
    void noticeModal({ title: 'Jeu en pause', message: `${why}\n\n${next}\n\nVotre partie reste dans ce navigateur tant que vous ne la quittez pas et n’en commencez pas une autre.` });
  };
  /** Runs a call to the server: one that fails turns the light orange, and the failure is the turn's. */
  const asked = async (work) => {
    try {
      return await work();
    } catch (error) {
      // A server that answers and refuses is there: the light says so, and the bar says why.
      tell(!(error instanceof ServerUnreachable), `aucun jour calculé : ${error.message}`);
      if (error instanceof ServerRefusal) explain(error);
      throw error;
    }
  };

  return {
    /** Connects and has the server open this game, standing at `turn`. */
    join: async (turn) => {
      if (!joined) chip.show('connecting', 'Le jeu ouvre votre partie sur le serveur.');
      await asked(() => remote.join(turn));
      if (!joined) tell(true, 'connecté au serveur');
      joined = true;
      failures = 0;
    },

    /**
     * Day `turn`, computed by the server and written into the game. Returns what the turn still has to act on.
     * @returns {Promise<{ neglected: string[], stateUnpaid: Record<string, number>, taxUncollectedYear: number | null }>}
     */
    async playDay(turn) {
      const opensMonth = TimeManager.getTimeInfo(turn).dayInMonth === 1;
      // A company created since the last month receives its founding capital before the server settles its first one.
      const { waiting } = opensMonth ? await fundCompaniesBeforeMonth(turn) : { waiting: 0 };
      const { serverMs, day } = await asked(() => remote.advance({ turn, hamletId: requireActiveHamletId(), opensMonth }));
      failures = 0;
      tell(true, `jour ${turn} calculé en ${Math.round(serverMs)} ms`);
      return {
        neglected: day.neglected,
        stateUnpaid: waiting > 0 ? { ...day.stateUnpaid, company_capital_paid: waiting } : day.stateUnpaid,
        taxUncollectedYear: day.taxUncollectedYear,
      };
    },
  };
}
