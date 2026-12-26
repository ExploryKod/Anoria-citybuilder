import { CITY_MEAL_WORDS } from '../../../shared/population/MealCatalog.js';
import { namesOfBuildings } from './CatalogVocabulary.js';
import { helpButton } from './HelpButton.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const count = (value) => Math.floor(value).toLocaleString('fr-FR');
const many = (value, one, more) => `${count(value)} ${value >= 2 ? more : one}`;

/** What the bar means, in one sentence. */
function sentenceOf({ status, missing, toFeed, held, gathered, days }) {
  if (missing > 0) return `${many(Math.ceil(missing), 'habitant n’a pas mangé', 'habitants n’ont pas mangé')} hier.`;
  if (status === 'short') return `Il manque ${many(Math.ceil(toFeed - held - gathered), 'repas', 'repas')} pour demain.`;
  if (days === null) return 'La cueillette nourrit tout le monde, sans toucher aux réserves.';
  return `De quoi tenir ${many(days, 'jour', 'jours')}.`;
}

/**
 * The food there is now against the inhabitants to feed, as one wide bar: full when everyone eats tomorrow; the dark part is what is held, the light one what a day of gathering adds. Where the food is stands behind its "?".
 * @param {Awaited<ReturnType<import('../../../contexts/supply/application/queries/DescribeFoodAtHand.js').DescribeFoodAtHand['execute']>>} food
 * @returns {HTMLElement | null} null when there is nobody to feed
 */
export function foodGauge(food) {
  if (food.status === 'idle') return null;
  const { toFeed, held, gathered, inHouses, inMarkets, inHubs, atProducers, categories } = food;
  const box = el('section', `food-gauge food-gauge--${food.status}`);
  const head = el('p', 'food-gauge__head');
  const name = el('span', '', `${CITY_MEAL_WORDS.needed.emoji} Nourriture`);
  name.append(helpButton('city.food', { figures: {
    ...Object.fromEntries(Object.entries({ inHouses, inMarkets, inHubs, atProducers, gathered }).map(([place, meals]) => [place, Math.floor(meals)])),
    markets: namesOfBuildings('distributor', categories).join(' / '), hubs: namesOfBuildings('hub', categories).join(' / '),
  } }));
  head.append(name, el('strong', 'food-gauge__ratio', `${count(held + gathered)} repas / ${many(toFeed, 'habitant', 'habitants')}`));
  const bar = el('div', 'food-gauge__bar');
  bar.setAttribute('role', 'img');
  const share = (meals) => Math.min(100, (100 * meals) / toFeed);
  bar.setAttribute('aria-label', `${Math.floor(share(held + gathered))} % des repas de demain`);
  const [stock, wild] = [el('span', 'food-gauge__held'), el('span', 'food-gauge__gathered')];
  stock.style.width = `${share(held)}%`;
  wild.style.width = `${share(held + gathered) - share(held)}%`;
  bar.append(stock, wild);
  box.append(head, bar, el('p', 'food-gauge__sentence', sentenceOf(food)));
  return box;
}
