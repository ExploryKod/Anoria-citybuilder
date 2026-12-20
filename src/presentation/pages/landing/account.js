/** The home page's account and "Charger une partie": the login, the pseudo shown under the title, and the saved games. */
import { NotLoggedIn, readSave, serverSession, whoAmI } from '../../../composition/savesApi.js';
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
  const line = document.getElementById('site-account');
  const loadButton = document.getElementById('site-load-btn');
  if (!line || !loadButton) throw new Error('[landing] #site-account or #site-load-btn is missing from index.html');

  async function show({ askLogin = false } = {}) {
    let pseudo;
    try {
      pseudo = await currentPseudo();
      if (!pseudo && askLogin) {
        // The server must be there to log in: asked first, so no login is offered that cannot work.
        await whoAmI().catch((error) => {
          if (!(error instanceof NotLoggedIn)) throw error;
        });
        await openLogin();
        pseudo = await currentPseudo();
      }
    } catch (error) {
      loadButton.disabled = true;
      line.replaceChildren(element('span', { textContent: `${error.message} Sauvegardes indisponibles.` }));
      return;
    }
    loadButton.disabled = !pseudo;
    loadButton.title = pseudo ? '' : 'Connectez-vous pour charger une partie';
    if (pseudo) {
      line.replaceChildren(
        element('span', {}, 'Connecté : ', element('strong', { textContent: pseudo })),
        button('Se déconnecter', () => {
          serverSession.clear();
          void show();
        }));
    } else {
      line.replaceChildren(element('span', { textContent: 'Non connecté' }), button('Se connecter', () => void show({ askLogin: true })));
    }
  }

  loadButton.addEventListener('click', async () => {
    await openSaves({ onLoad: load });
  });
  await show({ askLogin: true });
}
