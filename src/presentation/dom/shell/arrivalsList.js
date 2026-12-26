import { EXPLORER_WORDS } from '../../../shared/population/ImmigrationCatalog.js';
import { inDays, journeyWords, originOf, waitWords } from '../info/presenters/formats/houseMovesFormat.js';
import { buildingName } from './CatalogVocabulary.js';
import { getResidentialGroupTitle } from './ResidentialGroupLabels.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const many = (count, one, more) => `${count} ${count > 1 ? more : one}`;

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
 * Who is about to come to the city, in the prestige's panel (cityLevelsHud.js).
 * @param {Awaited<ReturnType<import('../../../contexts/housing/application/queries/DescribePrestige.js').DescribePrestige['execute']>>} prestige
 * @param {number} turn
 * @returns {HTMLElement | null} null when nobody is
 */
export function arrivalsList(prestige, turn) {
  const moves = movesOf(prestige, turn);
  if (moves.length === 0) return null;
  const list = el('ul', 'house-moves city-levels__moves');
  list.append(...moves.map(([icon, text]) => {
    const line = el('li', '');
    const sign = el('span', '', icon);
    sign.setAttribute('aria-hidden', 'true');
    line.append(sign, el('span', '', text));
    return line;
  }));
  return list;
}
