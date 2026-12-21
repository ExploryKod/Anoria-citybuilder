/** A game whose days the Rust server computes: what the turn does in that case, and the line that says how long the server took. */
import { createRemoteSimulation } from '../../composition/remoteSimulation.js';
import { readGame } from '../../composition/rustGameInputs.js';
import { applyServerDay, fundCompaniesBeforeMonth } from '../../composition/applyServerDay.js';
import { watchGame } from '../../composition/serverGameWatch.js';
import { ServerUnreachable, reportReachability, serverSession } from '../../composition/savesApi.js';
import { serverIndicator } from '../dom/shell/serverIndicator.js';
import db from '../../core/persistence/dexie/db.js';
import { requireActiveHamletId } from '../../core/persistence/hamlet/hamletSession.js';
import { TimeManager } from '../../shared/time/TimeManager.js';
import { openLogin } from '../dom/saves/loginDialog.js';
import '../dom/styles/server-mode.css';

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
  });

  const bar = document.createElement('p');
  bar.className = 'server-mode-bar';
  bar.setAttribute('role', 'status');
  document.body.append(bar);

  /** The server's light and what it last did. */
  const tell = (reachable, text) => {
    reportReachability(reachable);
    bar.replaceChildren(serverIndicator(reachable ? 'online' : 'offline'), ` · ${text}`);
  };
  /** Runs a call to the server: one that fails turns the light orange, and the failure is the turn's. */
  const asked = async (work) => {
    try {
      return await work();
    } catch (error) {
      // A server that answers and refuses is there: the light says so, and the bar says why.
      tell(!(error instanceof ServerUnreachable), `aucun jour calculé : ${error.message}`);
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
