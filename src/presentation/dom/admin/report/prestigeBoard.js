import { APPEAL_ASSETS, EXPLORER_WORDS, FAME_PER_PARTNER, UNKNOWN_CITY_LABEL } from '../../../../shared/population/ImmigrationCatalog.js';
import { prestigeFacts } from '../../../../shared/population/PrestigePolicy.js';
import { inDays, journeyWords, originOf, waitWords } from '../../info/presenters/formats/houseMovesFormat.js';
import { buildingName } from '../../shell/CatalogVocabulary.js';
import { helpButton } from '../../shell/HelpButton.js';
import { getResidentialGroupTitle } from '../../shell/ResidentialGroupLabels.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const many = (count, one, more) => `${count} ${count > 1 ? more : one}`;

/** What is reached of what the next level asks, with where the figure comes from. */
function gauge({ label, value, goal, unit, detail }) {
  const box = el('div', 'prestige-gauge');
  const figures = el('div', 'prestige-gauge__figures');
  figures.append(el('span', 'prestige-gauge__label', label), el('strong', 'prestige-gauge__value', goal === null ? `${value}${unit}` : `${value} / ${goal}${unit}`));
  box.append(figures);
  if (goal !== null) {
    const bar = el('progress', 'prestige-gauge__bar');
    Object.assign(bar, { max: goal, value: Math.min(value, goal) });
    bar.setAttribute('aria-label', label);
    box.append(bar);
  }
  box.append(el('p', 'prestige-gauge__detail', detail));
  return box;
}

/** Who is about to come, and who looks for them. */
function movesOf({ bookings, explorers, waits, applicants }, turn) {
  return [
    ...explorers.map((trip) => [EXPLORER_WORDS.emoji, `${EXPLORER_WORDS.label} : ${journeyWords(trip, turn)}`]),
    ...waits.map((wait) => [EXPLORER_WORDS.emoji, `L’explorateur ne part pas : ${waitWords(wait)}`]),
    ...bookings.map((booking) => [originOf(booking).emoji, `${buildingName(booking.type)} : ${booking.count} habitants ${inDays(booking.due - turn)}, ${originOf(booking).words}`]),
    ...Object.entries(applicants).map(([group, groups]) => ['⏳', `${getResidentialGroupTitle(group)} : ${many(groups, 'groupe attend', 'groupes attendent')} une maison`]),
  ];
}

/**
 * The city's prestige at the top of the report: its level, what the next one asks, and who is about to come.
 * @param {Awaited<ReturnType<import('../../../../contexts/housing/application/queries/DescribePrestige.js').DescribePrestige['execute']>>} prestige
 * @param {number} turn
 * @returns {HTMLElement}
 */
export function prestigeBoard(prestige, turn) {
  const { level, fame, inhabitants, partners, appeal, next } = prestige;
  const board = el('section', 'prestige-board');

  const title = el('h3', 'prestige-board__title', `Prestige ${level} : ${level === 0 ? UNKNOWN_CITY_LABEL.toLowerCase() : prestigeFacts(level).label.toLowerCase()}`);
  title.append(helpButton('city.prestige'));
  board.append(title);

  const gauges = el('div', 'prestige-board__gauges');
  gauges.append(gauge({
    label: 'Notoriété', value: fame, goal: next?.fame ?? null, unit: '',
    detail: `${many(inhabitants, 'habitant', 'habitants')}, ${many(partners, 'partenaire commercial', 'partenaires commerciaux')} (${FAME_PER_PARTNER} chacun)`,
  }));
  // Being known is enough for the first levels: what the city has to offer is not looked at before.
  if (next === null || next.appeal > 0) {
    gauges.append(gauge({
      label: 'Attrait', value: appeal.average, goal: next?.appeal ?? null, unit: ' %',
      detail: Object.entries(APPEAL_ASSETS).map(([asset, { label, emoji }]) => `${emoji} ${label} ${appeal.assets[asset]} %`).join(' · '),
    }));
  }
  board.append(gauges);

  const moves = movesOf(prestige, turn);
  if (moves.length > 0) {
    const list = el('ul', 'house-moves prestige-board__moves');
    list.append(...moves.map(([icon, text]) => {
      const line = el('li', '');
      const sign = el('span', '', icon);
      sign.setAttribute('aria-hidden', 'true');
      line.append(sign, el('span', '', text));
      return line;
    }));
    board.append(list);
  }
  return board;
}
