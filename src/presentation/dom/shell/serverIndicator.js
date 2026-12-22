/** The server's light: green when it answers, orange when it is switched on and does not, a barred circle when it is switched off. */
import '../styles/server-indicator.css';

const LABELS = Object.freeze({ online: 'Serveur actif', offline: 'Serveur activé, mais il ne répond pas', off: 'Serveur non activé' });

/** @param {'online' | 'offline' | 'off'} state */
export function serverIndicator(state) {
  if (!LABELS[state]) throw new Error(`[server] unknown state "${state}"`);
  const light = document.createElement('span');
  light.className = `server-light server-light--${state}`;
  light.setAttribute('aria-hidden', 'true');
  const indicator = document.createElement('span');
  indicator.className = 'server-indicator';
  indicator.append(light, LABELS[state]);
  return indicator;
}
