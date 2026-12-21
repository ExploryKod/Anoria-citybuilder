/** The home page's account and "Charger une partie": the login, the pseudo shown under the title, and the saved games. */
import { NotLoggedIn, logout, readSave, serverSession, whoAmI } from '../../../composition/savesApi.js';
import { SERVER_STATES, serverState, switchServer } from '../../../composition/serverStatus.js';
import { serverHelpButton } from '../../dom/saves/serverHelp.js';
import { serverIndicator } from '../../dom/shell/serverIndicator.js';
import { serverSwitch } from '../../dom/shell/serverSwitch.js';
import { button, element } from '../../dom/saves/dialog.js';
import { openLogin } from '../../dom/saves/loginDialog.js';
import { openSaves } from '../../dom/saves/savesDialog.js';
import { clearBootMode } from '../site/bootSession.js';

/** The pseudo logged in, or null; throws when the server cannot say. */
async function currentPseudo() {
  if (!serverSession.load()) return null;
  try {
    return await whoAmI();
  } catch (error) {
    if (error instanceof NotLoggedIn) return null;
    throw error;
  }
}

/** Loads a saved game: the game's database is replaced by it, then the game opens as after a reload. */
async function load(save) {
  const snapshot = await readSave(save.id);
  // Imported only now: opening the database on the home page would create one.
  const database = await import('../../../core/persistence/dexie/db.js');
  const { assertLoadable, restoreSnapshot } = await import('../../../core/persistence/saves/gameSnapshot.js');
  await database.waitForDatabaseReady();
  assertLoadable(snapshot, database.default);
  await database.deleteGameDatabase();
  await database.createEmptyGameDatabase();
  clearBootMode();
  await restoreSnapshot({ snapshot, db: database.default, tab: sessionStorage });
  window.location.assign(`/game/${encodeURIComponent(snapshot.hamletId)}`);
}

export async function bootAccount() {
  const bar = document.getElementById('site-home-bar');
  const loadButton = document.getElementById('site-load-btn');
  if (!bar || !loadButton) throw new Error('[landing] #site-home-bar or #site-load-btn is missing from index.html');

  const link = (label, onClick) => button(label, onClick, 'site-home-bar__link');

  /** The header: on one line the switch and the account, on the next the server's light with what it says. */
  function draw(state, ...account) {
    const toggle = serverSwitch({ state, withLight: false, onToggle: (on) => void switchServer(on).then(() => show({ askLogin: true })) });
    bar.replaceChildren(element('div', { className: 'site-home-bar__main' }, element('div', { className: 'site-home-bar__row' }, toggle, ...account), serverIndicator(state)), serverHelpButton());
  }

  function refuse(state, why) {
    loadButton.disabled = true;
    loadButton.title = why;
    const again = state === SERVER_STATES.OFFLINE ? [link('Réessayer', () => void serverState({ again: true }).then(() => show({ askLogin: true })))] : [];
    draw(state, ...again);
  }

  async function show({ askLogin = false } = {}) {
    let state = await serverState();
    if (state === SERVER_STATES.OFF) return refuse(state, 'Activez le serveur pour charger une partie');
    if (state === SERVER_STATES.OFFLINE) return refuse(state, 'Le serveur ne répond pas');
    let pseudo;
    try {
      pseudo = await currentPseudo();
      if (!pseudo && askLogin) {
        await openLogin();
        pseudo = await currentPseudo();
      }
    } catch (error) {
      // The server stopped answering since it was asked.
      state = await serverState();
      return refuse(state, error.message);
    }
    loadButton.disabled = !pseudo;
    loadButton.title = pseudo ? '' : 'Connectez-vous pour charger une partie';
    if (pseudo) {
      draw(state, element('strong', { className: 'site-home-bar__pseudo', textContent: pseudo }), link('Déconnexion', () => {
        // A server that cannot be reached leaves the session open: the header then says why, as for any other call.
        void logout().then(() => show(), async (error) => refuse(await serverState(), error.message));
      }));
    } else {
      draw(state, link('Se connecter', () => void show({ askLogin: true })));
    }
  }

  loadButton.addEventListener('click', async () => {
    await openSaves({ onLoad: load });
  });
  await show({ askLogin: true });
}
