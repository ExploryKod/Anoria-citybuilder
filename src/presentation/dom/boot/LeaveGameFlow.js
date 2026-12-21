import { deleteGameDatabase } from '../../../core/persistence/dexie/db.js';
import { forgetTabGame } from '../../../core/persistence/saves/gameSnapshot.js';
import loaderManager from '../shell/LoaderManager.js';
import { initGameMenuKey, openGameMenu } from '../saves/gameMenu.js';

/**
 * Leaving the game: from its menu (Escape, or the door at the top left), with a save first or without. The whole database is deleted, the cheat
 * codes with it (they belong to the game they were typed in), and the player goes back to the home page. No database is left behind: the next game,
 * new or loaded, creates its own.
 *
 * The loader covers the game while it goes (the full-screen loader takes the clicks). The game is paused first, so no turn is writing while the
 * database goes. If the deletion fails the game is resumed and the error is raised, so the player is never left on a paused game with half a database.
 *
 * @param {{ pauseGame: () => void, playGame: () => void }} deps
 */
export function initLeaveGame({ pauseGame, playGame }) {
  const door = document.getElementById('game-exit-home-btn');
  if (!door) throw new Error('LeaveGameFlow: #game-exit-home-btn is missing from game.html');
  let leaving = false;

  async function leave() {
    if (leaving) return;
    leaving = true;
    // The loader covers the game while the data goes: the player sees what is happening and cannot act on a game that is being deleted.
    loaderManager.show('Fermeture de la partie…');
    pauseGame();
    try {
      await deleteGameDatabase();
      forgetTabGame(sessionStorage);
    } catch (error) {
      leaving = false;
      loaderManager.hide();
      playGame();
      throw new Error(`[leave] the game was not left: ${error.message}`, { cause: error });
    }
    // The loader stays up until the home page replaces the game.
    window.location.assign(door.href);
  }

  initGameMenuKey({ leave });
  door.addEventListener('click', (event) => {
    // A click that opens the link elsewhere (a new tab, a new window) does not leave this game.
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!leaving) void openGameMenu({ leave });
  });
}
