import { FOOD_SAFE_DAYS } from './MealCatalog.js';

/**
 * Whether the city can feed its people now: the meals it holds and those it gathers in a day, against the inhabitants to feed.
 * - `held`: the meals in the houses, the markets and the warehouses; what the producers have not sold yet (`atProducers`) cannot be eaten: it is told apart, and not counted;
 * - `days`: how long the meals held last, the gathering helping; null when the gathering alone feeds everyone;
 * - `status`: `short` when somebody missed a meal on the last day or will on the next, `tight` when there are few days ahead, `safe` otherwise, `idle` when nobody lives here.
 * @param {{ toFeed: number, inHouses: number, inMarkets: number, inHubs: number, atProducers: number, gathered: number, missing: number }} food in meals; `gathered`: brought back on the last day; `missing`: missed that day
 */
export function foodAtHandOf(food) {
  const { toFeed, inHouses, inMarkets, inHubs, gathered, missing } = food;
  const held = inHouses + inMarkets + inHubs;
  const days = gathered >= toFeed ? null : Math.floor(held / (toFeed - gathered));
  const status = toFeed === 0 ? 'idle' : missing > 0 || held + gathered < toFeed ? 'short' : days !== null && days < FOOD_SAFE_DAYS ? 'tight' : 'safe';
  return { ...food, held, days, status };
}
