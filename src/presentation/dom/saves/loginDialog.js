import { login, NotLoggedIn } from '../../../composition/savesApi.js';
import { button, element, openDialog } from './dialog.js';

/** Asks for the pseudo and password until the server takes them or the player puts it off. Resolves once closed. */
export function openLogin() {
  const view = openDialog('Connexion');
  const field = (label, properties) => {
    const input = element('input', { required: true, ...properties });
    return { input, wrapper: element('label', { textContent: label }, input) };
  };
  const pseudo = field('Pseudo', { type: 'text', maxLength: 32, autocomplete: 'username' });
  const password = field('Mot de passe', { type: 'password', maxLength: 128, autocomplete: 'current-password' });
  const send = element('button', { type: 'submit', textContent: 'Se connecter', className: 'saves-dialog__primary' });
  const form = element('form', {}, pseudo.wrapper, password.wrapper, send, button('Plus tard', view.close));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    send.disabled = true;
    view.status('');
    try {
      await login(pseudo.input.value.trim(), password.input.value);
      view.close();
    } catch (error) {
      send.disabled = false;
      view.status(error instanceof NotLoggedIn ? 'Pseudo ou mot de passe refusé.' : error.message);
    }
  });
  const hint = element('p', { textContent: 'Pour essayer : pseudo demo, mot de passe demonstration@1234. Ce compte est partagé : ses parties sont visibles et supprimables par tous, et il a des limites (nombre et taille des sauvegardes, places de jeu), indiquées quand elles comptent.' });
  view.body.append(form, hint);
  return view.closed;
}
