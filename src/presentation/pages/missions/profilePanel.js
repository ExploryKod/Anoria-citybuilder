/** Who plays the mission: the account's profiles, to choose, make or delete. With the server switched off, the mission is played as Alekso. */
import { accountLimits, createProfile, deleteProfile, listProfiles, serverSession } from '../../../composition/savesApi.js';
import { SERVER_STATES, isServerOn, serverState } from '../../../composition/serverStatus.js';
import { serverIndicator } from '../../dom/shell/serverIndicator.js';
import { playerNameProblem } from '../../../shared/player-identity/PlayerNamePolicy.js';
import { button, confirmButton, element } from '../../dom/saves/dialog.js';
import { openLogin } from '../../dom/saves/loginDialog.js';

/** The profile last chosen in this browser, so that it is chosen again. */
const LAST_KEY = 'anoria.profile';
/** The profile of a game played without the server (the player's choice), the same the server gives its account at first. */
const OFFLINE_PROFILE = 'Alekso';

/**
 * @param {() => void} onChange called each time the chosen profile changes
 * @returns {{ selected: () => string, mount: (container: HTMLElement) => void, load: () => Promise<void> }}
 */
export function createProfilePanel(onChange) {
  /** null until the server has answered. */
  let names = null;
  let selected = '';
  let problem = '';
  let offline = false;
  /** How many profiles the account may keep, and whether it holds them all. */
  let most = 0;
  let full = false;
  let state = SERVER_STATES.OFF;
  let container = null;

  function choose(name) {
    selected = name;
    if (name && !offline) localStorage.setItem(LAST_KEY, name);
    draw();
    onChange();
  }

  async function load() {
    offline = !isServerOn();
    problem = '';
    if (offline) {
      names = [OFFLINE_PROFILE];
    } else {
      state = SERVER_STATES.CONNECTING;
      names = null;
      draw();
      try {
        if ((await serverState({ again: true })) === SERVER_STATES.ONLINE && !serverSession.load()) await openLogin();
        // A name read back is as untrusted as one typed (PlayerNamePolicy.js).
        const held = await listProfiles();
        ({ profiles: most } = await accountLimits());
        full = held.length >= most;
        names = held.filter((name) => playerNameProblem(name) === null);
      } catch (error) {
        names = null;
        problem = error.message;
      }
    }
    state = await serverState();
    const last = localStorage.getItem(LAST_KEY);
    choose(names?.includes(selected) ? selected : names?.includes(last) ? last : (names?.[0] ?? ''));
  }

  /** Runs a change on the server, then reads the list again. */
  async function change(work, then) {
    try {
      await work();
      if (then) selected = then;
      await load();
    } catch (error) {
      problem = error.message;
      draw();
    }
  }

  function draw() {
    if (!container) return;
    const title = element('div', { className: 'mission-profile-title' }, element('h3', { textContent: 'Profil' }), serverIndicator(state));
    if (names === null) {
      const retry = button('Réessayer', () => void load(), 'site-btn site-btn--inline');
      container.replaceChildren(title, element('p', { className: 'mission-profile-error', textContent: problem || 'Lecture des profils…' }), ...(problem ? [retry] : []));
      return;
    }
    const rows = names.map((name) => {
      const pick = button(name, () => choose(name), 'mission-profile-pick');
      pick.setAttribute('aria-pressed', String(name === selected));
      // No label: the bin is the Lucide icon of the saved games (saves.css), the words show only while it waits for the second hit.
      const remove = confirmButton('', 'Supprimer ?', () => void change(() => deleteProfile(name)), { className: 'mission-profile-delete saves-list__delete', title: `Supprimer le profil ${name}` });
      return element('li', {}, pick, ...(offline ? [] : [remove]));
    });
    if (offline) {
      const why = element('p', { className: 'mission-profile-note', textContent: 'La mission se joue avec ce profil, et la partie ne peut pas être sauvegardée. Le serveur s’active depuis l’accueil.' });
      container.replaceChildren(title, element('ul', { className: 'mission-profile-list' }, ...rows), why);
      return;
    }
    const input = element('input', { type: 'text', className: 'mission-profile-input', placeholder: 'Nom du profil', maxLength: 32, autocomplete: 'off' });
    input.setAttribute('aria-label', 'Nom du nouveau profil');
    const error = element('p', { className: 'mission-profile-error', textContent: problem });
    error.setAttribute('role', 'alert');
    const form = element('form', { className: 'mission-profile-new' }, input, element('button', { type: 'submit', textContent: 'Créer le profil', className: 'site-btn site-btn--inline' }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = input.value.trim();
      const wrong = playerNameProblem(name);
      if (wrong) {
        error.textContent = wrong;
        return;
      }
      void change(() => createProfile(name), name);
    });
    const empty = element('p', { className: 'mission-profile-note', textContent: 'Aucun profil : créez le vôtre pour jouer.' });
    const quota = element('p', { className: 'mission-profile-note', textContent: full ? `${most} profils au plus pour ce compte : supprimez-en un pour en créer un autre.` : `${most} profils au plus pour ce compte.` });
    container.replaceChildren(title, rows.length > 0 ? element('ul', { className: 'mission-profile-list' }, ...rows) : empty, ...(full ? [] : [form]), quota, error);
  }

  return {
    selected: () => selected,
    mount(node) {
      container = node;
      draw();
    },
    load,
  };
}
