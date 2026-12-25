/**
 * The page of a profile: what it keeps from one game to the next. The server keeps it: without the server there is no page, only the words that say so.
 * The profile is the one last chosen, here or on the missions page.
 */
import { SERVER_STATES } from '../../../composition/serverStatus.js';
import { button, element } from '../../dom/saves/dialog.js';
import { bootSiteChrome } from '../site/bootSiteChrome.js';
import { createProfilePanel } from './profilePanel.js';

/** The parts of the page, in order. The game gives a profile nothing yet, so a part only has the words that say it is empty. */
const PARTS = [
  { icon: 'trophy', title: 'Score', empty: 'Aucun score pour l’instant.' },
  { icon: 'gift', title: 'Bonus', empty: 'Aucun bonus gagné pour l’instant.' },
  { icon: 'package', title: 'Biens gagnés', empty: 'Aucun bien à réutiliser pour l’instant.' },
  { icon: 'clipboard-list', title: 'Rapports de mission', empty: 'Aucun rapport pour l’instant.' },
  { icon: 'compass', title: 'Mes quêtes', empty: 'Aucune quête pour l’instant.' },
  { icon: 'book-open', title: 'Mes révisions', empty: 'Aucune révision pour l’instant.' },
];

bootSiteChrome();

const kindEl = document.getElementById('profile-kind');
const nameEl = document.getElementById('profile-name');
const actionsEl = document.getElementById('profile-actions');
const noteEl = document.getElementById('profile-note');
const retryEl = document.getElementById('profile-retry');
const partsEl = document.getElementById('profile-parts');
if (!kindEl || !nameEl || !actionsEl || !noteEl || !retryEl || !partsEl) throw new Error('[profile] an element of the page is missing from profile.html');

partsEl.append(...PARTS.map(({ icon, title, empty }) => element('section', { className: 'profile-part' }, element('h2', {}, element('span', { className: `profile-part__icon profile-part__icon--${icon}` }), title), element('p', { textContent: empty }))));

const profile = createProfilePanel({ host: actionsEl, onItsPage: true, onChange: show });

retryEl.append(button('Réessayer', () => void profile.load(), 'site-btn site-btn--inline'));

function show() {
  const unanswered = profile.state() === SERVER_STATES.OFFLINE;
  const name = profile.inBrowser() ? '' : profile.selected();
  nameEl.textContent = name || 'Profil';
  // Without a name, the title is the word already.
  kindEl.hidden = !name;
  partsEl.hidden = !name;
  retryEl.hidden = !(profile.inBrowser() && unanswered);
  if (profile.inBrowser()) {
    noteEl.textContent = unanswered
      ? 'La page du profil a besoin du serveur, et il ne répond pas pour le moment.'
      : 'La page du profil a besoin du serveur : activez-le depuis l’accueil.';
    return;
  }
  noteEl.textContent = profile.missing();
}

void profile.load();
