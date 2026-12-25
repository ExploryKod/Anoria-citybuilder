/** Development only (main.js): tries the fonts of title-fonts.css on the game's name, one after the other. The one shown is kept in the address (?titre=quango). */
import './title-font-picker.css';

const PARAM = 'titre';

/** The value of the address for the page's own font, which has no id in title-fonts.css. */
const PAGE_FONT = 'page';

/** The ids of title-fonts.css, and the page's own font. */
const FONTS = [
  { id: PAGE_FONT, name: 'Police de la page' },
  { id: 'public-pixel', name: 'Public Pixel' },
  { id: 'quango', name: 'Quango' },
  { id: 'moonhouse', name: 'Moonhouse' },
  { id: 'evil-empire', name: 'Evil Empire' },
];

export function mountTitleFontPicker() {
  const title = document.querySelector('.site-menu-title h1');
  if (!title) throw new Error('[landing] .site-menu-title h1 is missing from index.html');

  const asked = new URLSearchParams(window.location.search).get(PARAM) ?? title.dataset.titleFont ?? PAGE_FONT;
  let shown = FONTS.findIndex((font) => font.id === asked);
  if (shown === -1) throw new Error(`[landing] unknown title font "${asked}"`);

  const name = document.createElement('span');
  name.className = 'title-font-picker__name';
  name.setAttribute('role', 'status');

  const show = (index) => {
    shown = (index + FONTS.length) % FONTS.length;
    const font = FONTS[shown];
    if (font.id === PAGE_FONT) delete title.dataset.titleFont;
    else title.dataset.titleFont = font.id;
    name.textContent = `${font.name} (${shown + 1}/${FONTS.length})`;
  };
  const arrow = (sign, label, step) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = sign;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => {
      show(shown + step);
      const url = new URL(window.location.href);
      url.searchParams.set(PARAM, FONTS[shown].id);
      window.history.replaceState(null, '', url);
    });
    return button;
  };

  const picker = document.createElement('div');
  picker.className = 'title-font-picker';
  picker.setAttribute('role', 'group');
  picker.setAttribute('aria-label', 'Police du titre (développement)');
  picker.append(arrow('‹', 'Police précédente', -1), name, arrow('›', 'Police suivante', 1));
  document.body.append(picker);
  show(shown);
}
