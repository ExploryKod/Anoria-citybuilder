/**
 * The game's menu (Escape, or the door at the top left): resume, settings, save, save and leave, leave. The game is paused while it is open and
 * resumes if it was running.
 */
import { NotLoggedIn, whoAmI } from '../../../composition/savesApi.js';
import { getSessionGame } from '../../../composition/sessionRuntime.js';
import { getDeathsByCause } from '../../../composition/gameplayMortalityState.js';
import { isServerOn, serverState } from '../../../composition/serverStatus.js';
import { serverIndicator } from '../shell/serverIndicator.js';
import { isEditorMode } from '../../../shared/gameplay/gameMode.js';
import db from '../../../core/persistence/dexie/db.js';
import { takeSnapshot } from '../../../core/persistence/saves/gameSnapshot.js';
import { exitConstructionMode } from '../tools/ConstructionMode.js';
import { button, confirmButton, element, lonelyButton, openDialog } from './dialog.js';
import { openLogin } from './loginDialog.js';
import { openSaves } from './savesDialog.js';

let open = false;

/** Why this game cannot be saved, or null. */
function savingRefused() {
  if (isEditorMode()) return 'L’éditeur ne se sauvegarde pas ici : exportez la carte.';
  if (!isServerOn()) return 'Serveur non activé : activez-le depuis l’accueil pour sauvegarder.';
  return null;
}

async function capture() {
  const game = getSessionGame();
  // A day being played would be saved half done.
  await game.whenDayDone();
  const data = await takeSnapshot({ db, tab: sessionStorage, hamletId: game.getActiveHamletId(), deaths: getDeathsByCause() });
  return { turn: game.time, data };
}

/** @param {{ leave: () => Promise<void> }} deps `leave` deletes the game and goes to the home page */
export async function openGameMenu({ leave }) {
  const game = getSessionGame();
  if (open || !game) return;
  open = true;
  let resume = false;
  try {
    // What the construction mode built is digested before anything is saved.
    await game.leaveConstructionPause();
    exitConstructionMode();
    resume = !game.paused;
    game.pause();

    const view = openDialog('Tu nous quittes ?');
    let chosen = null;
    const choose = (action) => () => {
      chosen = action;
      view.close();
    };
    const refusal = savingRefused();
    const save = button('Sauvegarder', choose('save'));
    const saveAndLeave = button('Sauvegarder et quitter', choose('saveAndLeave'));
    save.disabled = saveAndLeave.disabled = Boolean(refusal);
    // A menu is a narrow column of choices, grouped by what they do: space tells the groups apart, not frames.
    view.dialog.classList.add('saves-dialog--menu');
    const group = (...buttons) => element('div', { className: 'saves-menu__group' }, ...buttons);
    view.body.append(
      serverIndicator(await serverState()),
      element(
        'div',
        { className: 'saves-menu' },
        group(button('Non, reprendre !', view.close, 'saves-dialog__primary'), button('Paramètres', choose('settings'))),
        group(save, saveAndLeave),
        group(confirmButton('Quitter sans sauvegarder', 'Confirmer : la partie sera perdue', choose('leave'))),
      ));
    if (refusal) view.status(refusal);
    await view.closed;

    if (chosen === 'settings') {
      const settings = document.getElementById('parameters-btn');
      if (!settings) throw new Error('[menu] #parameters-btn is missing from game.html');
      // The game goes on as it was before the menu: the panel pauses as it sees fit.
      if (resume) game.play();
      resume = false;
      settings.click();
    } else if (chosen === 'leave') {
      resume = false;
      await leave();
    } else if (chosen === 'save' || chosen === 'saveAndLeave') {
      try {
        await whoAmI();
      } catch (error) {
        if (!(error instanceof NotLoggedIn)) throw error;
        await openLogin();
      }
      const saved = await openSaves({ capture, leaveAfter: chosen === 'saveAndLeave' });
      if (saved && chosen === 'saveAndLeave') {
        resume = false;
        await leave();
      }
    }
  } catch (error) {
    console.error('[menu]', error);
    const view = openDialog('Erreur');
    view.status(error.message);
    view.body.append(lonelyButton('Fermer', view.close));
    await view.closed;
  } finally {
    open = false;
    if (resume) game.play();
  }
}

/** Escape opens the menu when nothing else is waiting for it: no dialog, no panel, no tool in hand. */
export function initGameMenuKey({ leave }) {
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.repeat || document.querySelector('dialog[open]')) return;
    const game = getSessionGame();
    if (!game || game.escapeTaken()) return;
    // Without this the same key press would close the dialog it opens.
    event.preventDefault();
    void openGameMenu({ leave });
  }, true);
}
