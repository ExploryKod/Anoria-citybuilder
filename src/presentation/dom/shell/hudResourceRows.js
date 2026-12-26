import { goodIcon, goodLabel } from './CatalogVocabulary.js';
import { html, raw } from './safeHtml.js';
import { CITY_MEAL_WORDS } from '../../../shared/population/MealCatalog.js';

/** The rows of the city's last day of meals, above its stocks: what is needed, where the meals come from, what is missing. @param {string} root @returns {Record<string, Element>} the figure of each, by key */
export function renderHudMealRows(root) {
  const group = document.querySelector(`${root} .pop-detail-meals .pop-detail-groups`);
  if (!group) return {};
  return Object.fromEntries(Object.entries(CITY_MEAL_WORDS).map(([key, { emoji, label }]) => {
    const row = document.createElement('div');
    row.className = 'pop-detail-metric pop-group-row';
    row.title = label;
    row.innerHTML = html`
      <span class="pop-detail-emoji" aria-hidden="true">${emoji}</span>
      <span class="pop-detail-values" aria-label="${label}">
        <span class="pop-detail-value pop-detail-value--scoped">…</span>
      </span>`;
    group.append(row);
    return [key, row.querySelector('.pop-detail-value')];
  }));
}

/**
 * The rows of the resource panels of the population rail — one per good, with the icon and name the catalog gives
 * it. The markup holds none: which goods the city block and the map block list is what the catalog declares.
 *
 * @param {{ root: string, destination: 'city' | 'nature', panelId: string, products: ReadonlyArray<string> }} params
 */
export function renderHudResourceRows({ root, destination, panelId, products }) {
  const group = document.querySelector(`${root} #${panelId} .pop-detail-groups[data-stocks]`);
  if (!group) return;

  group.innerHTML = '';
  for (const product of products) {
    const row = document.createElement('div');
    row.className = 'pop-detail-metric pop-group-row';
    row.dataset.metric = 'resource';
    row.dataset.destination = destination;
    row.dataset.product = product;
    // The label is escaped (it sits in an attribute); the icon is the catalog's own markup.
    row.innerHTML = html`
      <span class="pop-detail-emoji" title="${goodLabel(product)}" aria-hidden="true">${raw(goodIcon(product))}</span>
      <span class="pop-detail-values">
        <span class="pop-detail-value pop-detail-value--scoped">0</span>
      </span>`;
    group.appendChild(row);
  }
}
