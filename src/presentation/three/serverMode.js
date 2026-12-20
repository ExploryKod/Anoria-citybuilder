/**
 * A game whose days the Rust server computes: what the turn does in that case, and the bar that says so. Building is closed (the server takes no
 * gesture yet) and the money panels do not move.
 */
import { createRemoteSimulation } from '../../composition/remoteSimulation.js';
import { lockConstruction } from '../dom/tools/ConstructionMode.js';
import db from '../../core/persistence/dexie/db.js';
import { serverSession } from '../../composition/savesApi.js';
import { openLogin } from '../dom/saves/loginDialog.js';
import '../dom/styles/server-mode.css';

export function createServerMode() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const remote = createRemoteSimulation({
    url: `${protocol}//${location.host}/anoria-ws`,
    table: db.houses,
    askLogin: openLogin,
    session: serverSession,
  });

  const bar = document.createElement('p');
  bar.className = 'server-mode-bar';
  bar.setAttribute('role', 'status');
  bar.textContent = 'Serveur Rust : seule la carte évolue (argent, emploi et construction sont figés).';
  document.body.append(bar);
  lockConstruction();

  return {
    /** Connects and brings the city up to the saved game; returns the turn it has reached. */
    join: (turn) => remote.join(turn),

    /** The day `time`, played by the server and drawn. */
    async runDay({ time, city, scene, gameUI }) {
      const started = performance.now();
      gameUI.updateTimeDisplay(time);
      const { serverMs, changed, removed, rows } = await remote.advance();
      // Only what changed is redrawn: the tiles of the buildings the day touched.
      const touched = new Set([...changed.map((row) => row.instanceId), ...removed]);
      const tiles = [];
      for (let x = 0; x < city.size; x += 1) {
        for (let y = 0; y < city.size; y += 1) {
          if (touched.has(city.tiles[x][y].instanceId)) tiles.push([x, y]);
        }
      }
      await scene.update(city, time, { only: { tiles, rows } });
      const total = performance.now() - started;
      bar.textContent = `Serveur Rust : jour ${time}, réponse en ${Math.round(serverMs)} ms, affiché en ${Math.round(total)} ms (${changed.length} bâtiments redessinés). `
        + 'Seule la carte évolue (argent, emploi et construction sont figés).';
    },
  };
}
