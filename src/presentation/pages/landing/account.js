/** The home page's account and "Charger une partie": the login, the pseudo shown under the title, and the saved games. */
import { NotLoggedIn, logout, readSave, serverSession, whoAmI } from '../../../composition/savesApi.js';
import { SERVER_STATES, isServerUnasked, serverState, switchServer } from '../../../composition/serverStatus.js';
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
  const account = document.getElementById('site-account');
  if (!bar || !loadButton || !account) throw new Error('[landing] #site-home-bar, #site-load-btn or #site-account is missing from index.html');

  const link = (label, onClick) => button(label, onClick, 'site-home-bar__link');

  /** The server's block: on one line the switch (and what can be done about the server), on the next its light with what it says. */
  function draw(state, ...actions) {
    const toggle = serverSwitch({ state, withLight: false, onToggle: (on) => {
      if (on) draw(SERVER_STATES.CONNECTING);
      void switchServer(on).then(() => show());
    } });
    const advice = state === SERVER_STATES.OFFLINE
      ? [element('p', { className: 'site-home-bar__note', textContent: 'Vous pouvez jouer sans lui : désactivez l’interrupteur. La partie ne sera pas sauvegardée.' })]
      : [];
    bar.replaceChildren(element('div', { className: 'site-home-bar__main' }, element('div', { className: 'site-home-bar__row' }, toggle, ...actions), serverIndicator(state), ...advice), serverHelpButton());
  }

  const headerButton = (label, onClick) => button(label, onClick, 'site-topbar__action');

  /** The header of an account logged in: its crest (the same for everyone, for now) and name, then the way out. */
  function showPlayer(pseudo) {
    const crest = element('img', { className: 'site-topbar__crest', src: '/icons/flag_trefle.png', alt: '', width: 32, height: 32 });
    const who = element('div', { className: 'site-topbar__who' }, crest, element('strong', { className: 'site-topbar__pseudo', textContent: pseudo }));
    account.replaceChildren(who, headerButton('Déconnexion', () => {
      // A server that cannot be reached leaves the session open: the server's block then says why, as for any other call.
      void logout().then(() => show(), async (error) => refuse(await serverState(), error.message));
    }));
  }

  function refuse(state, why) {
    loadButton.disabled = true;
    loadButton.title = why;
    const again = state === SERVER_STATES.OFFLINE
      ? [link('Réessayer', () => {
        draw(SERVER_STATES.CONNECTING);
        void serverState({ again: true }).then(() => show());
      })]
      : [];
    account.replaceChildren();
    draw(state, ...again);
  }

  async function show({ askLogin = false } = {}) {
    if (isServerUnasked()) draw(SERVER_STATES.CONNECTING);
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
    draw(state);
    if (pseudo) showPlayer(pseudo);
    else account.replaceChildren(headerButton('Se connecter', () => void show({ askLogin: true })));
  }

  loadButton.addEventListener('click', async () => {
    await openSaves({ onLoad: load });
  });
  // The login opens only when the player asks for it ("Se connecter"), never by itself.
  await show();
}
