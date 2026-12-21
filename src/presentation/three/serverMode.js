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

export function createServerMode() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const remote = createRemoteSimulation({
    url: `${protocol}//${location.host}/anoria-ws`,
    readGame,
    askLogin: openLogin,
    session: serverSession,
    watch: watchGame(db),
    applyDay: applyServerDay,
    onLost: () => tell(false, 'connexion perdue, reconnexion…'),
    onSize: (size, most) => {
      sizeNote = size > most * SIZE_WARNING ? ` · partie de ${inMegabytes(size)} sur ${inMegabytes(most)} permis` : '';
    },
  });
  /** Said beside the light while the game nears the largest the account may send. */
  let sizeNote = '';

  const bar = document.createElement('p');
  bar.className = 'server-mode-bar';
  bar.setAttribute('role', 'status');
  document.body.append(bar);

  /** The server's light and what it last did. */
  const tell = (reachable, text) => {
    reportReachability(reachable);
    bar.replaceChildren(serverIndicator(reachable ? 'online' : 'offline'), ` · ${text}${sizeNote}`);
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
    join: (turn) => asked(() => remote.join(turn)),

    /**
     * Day `turn`, computed by the server and written into the game. Returns what the turn still has to act on.
     * @returns {Promise<{ neglected: string[], stateUnpaid: Record<string, number>, taxUncollectedYear: number | null }>}
     */
    async playDay(turn) {
      const opensMonth = TimeManager.getTimeInfo(turn).dayInMonth === 1;
      // A company created since the last month receives its founding capital before the server settles its first one.
      const { waiting } = opensMonth ? await fundCompaniesBeforeMonth(turn) : { waiting: 0 };
      const { serverMs, day } = await asked(() => remote.advance({ turn, hamletId: requireActiveHamletId(), opensMonth }));
      tell(true, `jour ${turn} calculé en ${Math.round(serverMs)} ms`);
      return {
        neglected: day.neglected,
        stateUnpaid: waiting > 0 ? { ...day.stateUnpaid, company_capital_paid: waiting } : day.stateUnpaid,
        taxUncollectedYear: day.taxUncollectedYear,
      };
    },
  };
}
