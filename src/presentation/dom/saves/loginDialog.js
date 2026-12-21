import { login, NotLoggedIn } from '../../../composition/savesApi.js';
import { button, element, openDialog } from './dialog.js';

// The public demonstration account of the server (DEMO and DEMO_PASSWORD, store.rs): offered to anyone who wants to try.
const DEMO_PSEUDO = 'demo';
const DEMO_PASSWORD = 'demonstration@1234';

/** Asks for the pseudo and password until the server takes them or the player puts it off. Resolves once closed. */
export function openLogin() {
  const view = openDialog('Connexion');
  const { dialog } = view;
  dialog.classList.add('saves-dialog--login');
  const title = dialog.querySelector('h2');
  title.prepend(element('img', { src: '/icons/abc-block_10278207.png', alt: '', width: 32, height: 32 }));
  // The login is a page of its own: it slides in from the right over what was there, on the game's photo, and the card holds what the dialog held.
  dialog.append(element('div', { className: 'saves-login__card' }, ...dialog.childNodes));
  // The container is what moves, like a burger menu opening from the right: the glass column waits off screen (saves.css), then slides in with everything it
  // holds, as one piece. The slide starts only once the page is loaded and has painted: started while the home is still loading, its first frames are
  // dropped and the panel appears already in place.
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const open = async () => {
    if (document.readyState !== 'complete') await new Promise((done) => window.addEventListener('load', done, { once: true }));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    if (leaving) return;
    if (still) {
      dialog.style.transform = 'none';
      return;
    }
    dialog.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], { duration: 1000, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' });
  };
  void open();

  /** Slides back out, then closes: "Plus tard", a login that went through, Escape. */
  let leaving = false;
  const leave = async () => {
    if (leaving) return;
    leaving = true;
    if (!still) {
      await dialog.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }], { duration: 600, easing: 'cubic-bezier(0.55, 0, 0.8, 0.4)', fill: 'forwards' }).finished.catch(() => {});
    }
    view.close();
  };
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    leave();
  });

  const field = (label, properties) => {
    const input = element('input', { required: true, ...properties });
    return { input, wrapper: element('label', { textContent: label }, input) };
  };
  const pseudo = field('Pseudo', { type: 'text', maxLength: 32, autocomplete: 'username' });
  const password = field('Mot de passe', { type: 'password', maxLength: 128, autocomplete: 'current-password' });

  // The eye shows what was typed (20 characters are hard to get right on a phone); the icon says what a tap would do.
  const eye = element('button', { type: 'button', className: 'saves-dialog__eye', title: 'Afficher le mot de passe' });
  eye.setAttribute('aria-label', 'Afficher le mot de passe');
  eye.setAttribute('aria-pressed', 'false');
  eye.append(element('span', { className: 'saves-dialog__eye-icon', ariaHidden: 'true' }));
  eye.addEventListener('click', () => {
    const shown = password.input.type === 'password';
    password.input.type = shown ? 'text' : 'password';
    eye.dataset.shown = String(shown);
    eye.setAttribute('aria-pressed', String(shown));
    const label = shown ? 'Masquer le mot de passe' : 'Afficher le mot de passe';
    eye.title = label;
    eye.setAttribute('aria-label', label);
  });
  password.wrapper.replaceChildren(password.wrapper.firstChild, element('span', { className: 'saves-dialog__secret' }, password.input, eye));

  const error = element('p', { className: 'saves-dialog__error', hidden: true });
  error.setAttribute('role', 'alert');
  const send = element('button', { type: 'submit', textContent: 'Se connecter', className: 'saves-dialog__primary' });
  const asDemo = button('Se connecter en démo', () => void attempt(DEMO_PSEUDO, DEMO_PASSWORD));
  const actions = element('div', { className: 'saves-dialog__actions' }, send, button('Plus tard', leave));
  const form = element('form', { className: 'saves-dialog__login' }, pseudo.wrapper, password.wrapper, error, actions);

  /** One try, from the form or from the demo button: the buttons wait, a refusal is shown under the fields. */
  async function attempt(name, secret) {
    send.disabled = true;
    asDemo.disabled = true;
    send.textContent = 'Connexion…';
    error.hidden = true;
    try {
      await login(name, secret);
      leave();
    } catch (failure) {
      send.disabled = false;
      asDemo.disabled = false;
      send.textContent = 'Se connecter';
      const refused = failure instanceof NotLoggedIn;
      error.textContent = refused ? 'Pseudo ou mot de passe refusé.' : failure.message;
      error.hidden = false;
      if (refused) {
        password.input.focus();
        password.input.select();
      }
    }
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void attempt(pseudo.input.value.trim(), password.input.value);
  });

  /** A value of the demonstration account, with its button to copy it. */
  const copyable = (label, value) => {
    // The icon says the outcome for two seconds: copied (public/icons/copy-check.svg) or refused (copy-x.svg).
    const copy = button('', async () => {
      const show = (state, text) => {
        copy.dataset.state = state;
        copy.setAttribute('aria-label', text);
        setTimeout(() => {
          delete copy.dataset.state;
          copy.setAttribute('aria-label', `Copier ${label.toLowerCase()}`);
        }, 2000);
      };
      try {
        await navigator.clipboard.writeText(value);
        show('done', `${label} copié`);
      } catch (failure) {
        show('failed', 'Copie impossible');
        view.status(`Copie impossible : ${failure.message}`);
      }
    }, 'saves-demo__copy');
    copy.setAttribute('aria-label', `Copier ${label.toLowerCase()}`);
    copy.title = 'Copier';
    copy.append(element('span', { className: 'saves-demo__icon', ariaHidden: 'true' }));
    return element('div', { className: 'saves-demo__row' }, element('span', { className: 'saves-demo__label', textContent: label }), element('code', { textContent: value }), copy);
  };
  const demo = element(
    'section',
    { className: 'saves-demo' },
    element('h3', { textContent: 'Essayer avec un compte de démo' }),
    element('p', { textContent: 'Un compte ouvert à tous et limité.' }),
    copyable('Pseudo', DEMO_PSEUDO),
    copyable('Mot de passe', DEMO_PASSWORD),
    asDemo,
  );
  // What the player should know before using it: short points, the key word in bold, larger than the rest of the panel's small print.
  const point = (lead, text) => element('li', {}, element('strong', { textContent: lead }), ` ${text}`);
  const notice = element(
    'section',
    { className: 'saves-notice' },
    element('h3', { textContent: 'À savoir sur le compte de démo' }),
    element(
      'ul',
      {},
      point('Partagé :', 'ses parties sont visibles et supprimables par tous.'),
      point('Limité :', 'nombre et taille des sauvegardes, places de jeu. Les limites s’affichent une fois connecté.'),
    ),
  );
  view.body.append(form, demo, notice);
  return view.closed;
}
