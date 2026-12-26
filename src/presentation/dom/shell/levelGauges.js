import { CITY_LEVELS, LEVEL_FACTORS } from '../../../shared/population/CityLevelCatalog.js';
import '../styles/city-levels.css';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** "Prestige 2 : connue". @param {keyof typeof CITY_LEVELS} kind @param {number | null} level null: not judged yet */
export function levelTitle(kind, level) {
  const { label, none, levels } = CITY_LEVELS[kind];
  if (level === null) return `${label} : pas encore mesurée`;
  return `${label} ${level} : ${(level === 0 ? none : levels[level - 1].label).toLowerCase()}`;
}

function gauge(factor, value, goal) {
  const { label, emoji, unit } = LEVEL_FACTORS[factor];
  const box = el('li', 'level-gauge');
  if (value !== null && value >= goal) box.classList.add('level-gauge--met');
  const sign = el('span', 'level-gauge__sign', emoji);
  sign.setAttribute('aria-hidden', 'true');
  const bar = el('progress', 'level-gauge__bar');
  Object.assign(bar, { max: goal, value: Math.min(value ?? 0, goal) });
  bar.setAttribute('aria-label', label);
  box.append(sign, el('span', 'level-gauge__label', label), el('strong', 'level-gauge__value', value === null ? 'pas encore mesurée' : `${value} / ${goal}${unit}`), bar);
  return box;
}

/** A factor the next step does not look at yet: what the city has, and the level that will ask for it. */
function laterFactor(factor, value, level) {
  const { label, emoji, unit } = LEVEL_FACTORS[factor];
  const box = el('li', 'level-gauge level-gauge--later');
  const sign = el('span', 'level-gauge__sign', emoji);
  sign.setAttribute('aria-hidden', 'true');
  box.append(sign, el('span', 'level-gauge__label', label), el('strong', 'level-gauge__value', value === null ? 'pas encore mesurée' : `${value}${unit}`), el('span', 'level-gauge__from', `Compte à partir du niveau ${level}`));
  return box;
}

/**
 * Every factor of the scale: what the next step asks against what the city has now (at the top, what it must keep), then those only a later step asks for.
 * @param {keyof typeof CITY_LEVELS} kind
 * @param {{ level: number, measures: Record<string, number | null> }} reading
 * @returns {HTMLElement}
 */
export function levelGauges(kind, { level, measures }) {
  const { levels } = CITY_LEVELS[kind];
  const next = levels[level] ?? null;
  const { asks } = next ?? levels[levels.length - 1];
  const box = el('div', 'level-gauges');
  const list = el('ul', 'level-gauges__list');
  list.append(...Object.entries(asks).map(([factor, goal]) => gauge(factor, measures[factor], goal)));
  const later = new Map();
  levels.forEach((step, index) => Object.keys(step.asks).forEach((factor) => {
    if (!(factor in asks) && !later.has(factor)) later.set(factor, index + 1);
  }));
  list.append(...[...later].map(([factor, from]) => laterFactor(factor, measures[factor], from)));
  box.append(el('p', 'level-gauges__goal', next ? `Pour le niveau ${level + 1}, ${next.label.toLowerCase()} :` : 'Le plus haut niveau. Pour le garder :'), list);
  return box;
}
