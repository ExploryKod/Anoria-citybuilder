/** The server's light: green when it answers, a turning ring while it is asked, orange when it is switched on and does not answer, a barred circle when it is switched off. */
import '../styles/server-indicator.css';

const LABELS = Object.freeze({
  online: 'Serveur actif',
  connecting: 'Connexion au serveur…',
  offline: 'Le serveur ne fonctionne pas pour le moment',
  off: 'Serveur non activé',
});

/** Past this wait, the player is told the connection is slow, in ms. */
const SLOW_AFTER = 4000;

/** @param {'online' | 'connecting' | 'offline' | 'off'} state */
export function serverIndicator(state) {
  if (!LABELS[state]) throw new Error(`[server] unknown state "${state}"`);
  const light = document.createElement('span');
  light.className = `server-light server-light--${state}`;
  light.setAttribute('aria-hidden', 'true');
  const words = document.createElement('span');
  words.textContent = LABELS[state];
  const indicator = document.createElement('span');
  indicator.className = 'server-indicator';
  indicator.setAttribute('role', 'status');
  indicator.append(light, words);
  if (state === 'connecting') {
    setTimeout(() => {
      words.textContent = 'Le serveur tarde à répondre, patientez…';
    }, SLOW_AFTER);
  }
  return indicator;
}
