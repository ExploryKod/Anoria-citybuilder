/**
 * The budget's dot and its summary: a coloured dot beside the funds (on the funds button too, on a narrow screen), and on hover, or a tap on the funds, the
 * last twelve months by theme. It follows the funds: each time they are drawn (`anoria:funds-shown`, GameUI.js), it reads the budget again.
 */
import { formatEuro } from '../../../contexts/accounting/presentation/formatMoney.js';
import '../styles/budget-pulse.css';

export const FUNDS_SHOWN_EVENT = 'anoria:funds-shown';

/** The word each status is said with: the colour alone says nothing to who cannot tell it apart. */
const STATUS_WORDS = Object.freeze({ critical: 'Critique', declining: 'En baisse', growing: 'En hausse', steady: 'Stable' });

/** Leaving the funds to reach the summary takes a moment. */
const LEAVE_DELAY_MS = 200;

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const signed = (centimes) => `${centimes > 0 ? '+' : ''}${formatEuro(centimes / 100)}`;

/** @param {HTMLElement} list @param {string} label @param {number} centimes @param {string} [tone] */
function addLine(list, label, centimes, tone) {
  list.append(element('dt', null, label), element('dd', tone ? `budget-pulse__${tone}` : null, signed(centimes)));
}

/** A sum held or owed, not a movement: no sign in front of it (unless it is below nothing). */
function addAmount(list, label, centimes, tone) {
  list.append(element('dt', null, label), element('dd', tone ? `budget-pulse__${tone}` : null, formatEuro(centimes / 100)));
}

function drawPanel(panel, pulse) {
  const title = element('p', 'budget-pulse__title', STATUS_WORDS[pulse.status]);
  const dot = element('span', `budget-dot budget-dot--${pulse.status}-${pulse.level}`);
  dot.setAttribute('aria-hidden', 'true');
  title.prepend(dot);

  const lines = element('dl', 'budget-pulse__lines');
  for (const theme of pulse.income) addLine(lines, theme.label, theme.amount, 'in');
  for (const theme of pulse.expense) addLine(lines, theme.label, -theme.amount, 'out');

  const total = element('dl', 'budget-pulse__lines budget-pulse__lines--total');
  addLine(total, 'Résultat', pulse.net, pulse.net < 0 ? 'out' : 'in');

  // From the till of then to the figure beside the dot: what was there, the result, then what is money in or out without being a gain or a loss.
  const till = element('dl', 'budget-pulse__lines budget-pulse__lines--total');
  addAmount(till, 'En caisse au début', pulse.opening);
  if (pulse.founding !== 0) addLine(till, 'Dotation de départ', pulse.founding);
  addLine(till, 'Résultat', pulse.net, pulse.net < 0 ? 'out' : 'in');
  if (pulse.borrowed !== 0) addLine(till, 'Emprunté', pulse.borrowed);
  if (pulse.repaid !== 0) addLine(till, 'Remboursé', -pulse.repaid);
  addAmount(till, 'En caisse aujourd’hui', pulse.cash);
  if (pulse.blocked > 0) {
    addAmount(till, 'Bloqué pour les prêts immobiliers', pulse.blocked);
    addAmount(till, 'Disponible', pulse.cash - pulse.blocked);
  }

  const debts = element('dl', 'budget-pulse__lines budget-pulse__lines--total');
  if (pulse.loanDebt > 0) addAmount(debts, 'Dette des prêts', pulse.loanDebt);
  if (pulse.arrears > 0) addAmount(debts, 'Reste à payer', pulse.arrears, 'out');

  const period = pulse.months === 1 ? 'Ce mois-ci' : `Les ${pulse.months} derniers mois`;
  panel.replaceChildren(title, element('p', 'budget-pulse__reason', pulse.reason), element('p', 'budget-pulse__period', period), lines, till);
  if (debts.childElementCount > 0) panel.append(debts);
}

/** @param {{ accounting: { getBudgetPulse: () => Promise<object> } }} deps */
export function initBudgetPulseHud({ accounting }) {
  if (typeof accounting?.getBudgetPulse !== 'function') throw new Error('budgetPulseHud: the accounting API is needed to read the budget');
  const box = document.querySelector('.info-panel .infos-budget .budget-box');
  const button = document.getElementById('hud-funds-btn');
  if (!box || !button) throw new Error('budgetPulseHud: the funds box or #hud-funds-btn is missing from game.html');

  const boxDot = element('span', 'budget-dot');
  const buttonDot = element('span', 'budget-dot budget-dot--corner');
  for (const dot of [boxDot, buttonDot]) {
    dot.hidden = true;
    dot.setAttribute('aria-hidden', 'true');
  }
  box.append(boxDot);
  button.append(buttonDot);

  box.removeAttribute('title');
  // Its own panel opens on hover: a native tooltip would cover it (TooltipTitles.js).
  box.dataset.noTooltip = 'true';
  box.tabIndex = 0;
  box.setAttribute('role', 'button');
  box.setAttribute('aria-expanded', 'false');
  box.setAttribute('aria-label', 'Résumé du budget');

  const panel = element('div', 'budget-pulse');
  panel.id = 'budget-pulse-panel';
  panel.hidden = true;
  box.setAttribute('aria-controls', panel.id);
  document.body.append(panel);

  /** @type {ReturnType<typeof setTimeout> | null} */
  let leaving = null;
  const place = () => {
    const anchor = box.getBoundingClientRect();
    panel.style.top = `${anchor.bottom + 8}px`;
    panel.style.right = `${Math.max(8, window.innerWidth - anchor.right)}px`;
    panel.style.maxHeight = `${window.innerHeight - anchor.bottom - 16}px`;
  };
  const open = (shown) => {
    clearTimeout(leaving);
    panel.hidden = !shown;
    box.setAttribute('aria-expanded', shown ? 'true' : 'false');
    if (shown) place();
  };
  const leave = () => {
    clearTimeout(leaving);
    leaving = setTimeout(() => open(false), LEAVE_DELAY_MS);
  };

  // A mouse opens it by passing over; a finger or the keyboard presses the funds.
  for (const target of [box, panel]) {
    target.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') open(true);
    });
    target.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse') leave();
    });
  }
  box.addEventListener('click', (event) => open(event.pointerType === 'mouse' || panel.hidden));
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    open(panel.hidden);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') open(false);
  });
  document.addEventListener('pointerdown', (event) => {
    if (!box.contains(event.target) && !panel.contains(event.target)) open(false);
  });
  // The funds button folds the funds away: the summary goes with them.
  button.addEventListener('click', () => open(false));
  window.addEventListener('resize', () => open(false));

  // Readings come back in any order: only the last one asked for is drawn.
  let asked = 0;
  const read = async () => {
    const mine = ++asked;
    try {
      const pulse = await accounting.getBudgetPulse();
      if (mine !== asked) return;
      for (const dot of [boxDot, buttonDot]) {
        dot.className = `budget-dot budget-dot--${pulse.status}-${pulse.level}${dot === buttonDot ? ' budget-dot--corner' : ''}`;
        dot.hidden = false;
      }
      box.setAttribute('aria-label', `Résumé du budget : ${STATUS_WORDS[pulse.status].toLowerCase()}`);
      drawPanel(panel, pulse);
    } catch (error) {
      // A dot that may be out of date is taken away, and the cause is said.
      for (const dot of [boxDot, buttonDot]) dot.hidden = true;
      panel.replaceChildren(element('p', 'budget-pulse__reason', '…'));
      console.error('[budget-pulse] the budget could not be read:', error);
    }
  };
  document.addEventListener(FUNDS_SHOWN_EVENT, read);
  // A loaded game may have drawn its funds before this: they are not "…" any more.
  if (box.querySelector('.display-funds').textContent !== '…') void read();
}
