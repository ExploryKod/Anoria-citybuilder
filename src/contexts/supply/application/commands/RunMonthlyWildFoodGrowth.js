import { stocksAfterMonth } from '../../../../shared/resource-catalog/WildFoodPolicy.js';

/** The wild food of the map (game, berries, fruit, fish) comes back each month on the pieces of nature that hold it (see WildFoodCatalog.js). */
export class RunMonthlyWildFoodGrowth {
  /**
   * @param {{ listNature: () => Promise<Array<{ id: string, stocks: Record<string, number>, maxStocks: Record<string, number> }>>, saveStocks: (id: string, stocks: Record<string, number>) => Promise<void> }} deps
   */
  constructor(deps) {
    this.deps = deps;
  }

  /** @param {{ season: string, nextSeason: string }} params the season of the month that ends, and that of the one that begins */
  async execute({ season, nextSeason }) {
    for (const { id, stocks, maxStocks } of await this.deps.listNature()) {
      const next = stocksAfterMonth({ stocks, most: maxStocks, season, nextSeason });
      if (next) await this.deps.saveStocks(id, next);
    }
  }
}
