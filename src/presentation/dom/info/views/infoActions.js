import '../../styles/modals/stock-grid.css';

/**
 * The actions of a building's sheet: one bar at the top left of its first tab, whoever adds to it, each button an icon and one or two short words.
 * @typedef {{ icon: string, label: string, title: string, run: () => void }} InfoAction `title`: the whole sentence, for the tooltip and the screen reader
 */

/** @param {HTMLElement} panel the first tab's panel */
function barOf(panel) {
  const held = panel.querySelector(':scope > .building-info-actions');
  if (held) return held;
  const bar = document.createElement('div');
  bar.className = 'building-info-actions';
  panel.prepend(bar);
  return bar;
}

/** @param {HTMLElement} panel @param {InfoAction} action @param {{ first?: boolean }} [options] `first`: before the actions already there */
export function addInfoAction(panel, { icon, label, title, run }, { first = false } = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'building-info-action';
  button.title = title;
  button.setAttribute('aria-label', `${label} : ${title}`);
  const sign = document.createElement('span');
  sign.setAttribute('aria-hidden', 'true');
  sign.textContent = icon;
  const word = document.createElement('span');
  word.textContent = label;
  button.append(sign, word);
  button.addEventListener('click', run);
  const bar = barOf(panel);
  if (first) bar.prepend(button);
  else bar.append(button);
}
