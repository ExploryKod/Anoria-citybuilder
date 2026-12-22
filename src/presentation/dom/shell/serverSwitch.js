/** The server's switch: a real one (a button with the switch role, a track and a thumb), with its light. */
import { serverIndicator } from './serverIndicator.js';
import '../styles/server-indicator.css';

/**
 * @param {object} params
 * @param {'online' | 'offline' | 'off'} params.state
 * @param {(on: boolean) => void} params.onToggle called with what the player asked; the caller draws the switch again once it knows
 * @param {boolean} [params.withLight] the light after the switch, on the same line (default); a header draws it on its own line
 */
export function serverSwitch({ state, onToggle, withLight = true }) {
  const on = state !== 'off';
  const label = document.createElement('span');
  label.id = `server-switch-label-${Math.random().toString(36).slice(2)}`;
  label.textContent = 'Serveur';
  const thumb = document.createElement('span');
  thumb.className = 'switch__thumb';
  const track = document.createElement('span');
  track.className = 'switch__track';
  track.append(thumb);
  const control = document.createElement('button');
  control.type = 'button';
  control.className = 'switch';
  control.setAttribute('role', 'switch');
  control.setAttribute('aria-checked', String(on));
  control.setAttribute('aria-labelledby', label.id);
  control.append(track);
  control.addEventListener('click', () => {
    control.disabled = true;
    onToggle(!on);
  });
  const group = document.createElement('span');
  group.className = 'server-switch';
  group.append(control, label);
  if (withLight) group.append(serverIndicator(state));
  return group;
}
