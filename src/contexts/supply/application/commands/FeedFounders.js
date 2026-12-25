import { getResourceRoles } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { FORAGING_RANGE } from '../../../../shared/population/FounderHungerCatalog.js';
import { foundersConsumption, foundersDay } from '../../../../shared/population/FounderHungerPolicy.js';
import { WILD_FOODS } from '../../../../shared/resource-catalog/WildFoodCatalog.js';
import { compareIds } from '../../../../shared/ordering/compareIds.js';
import { isWithinRange, manhattanDistance } from '../../domain/policies/ResourceRangePolicy.js';
import { takeAcrossCategories } from '../../domain/value-objects/ResourceStock.js';

/** The founders gather the wild food around their camp and eat a meal, once a day (see FounderHungerPolicy.js). A hamlet without their house has nothing to do. */
export class FeedFounders {
  /**
   * @param {object} deps
   * @param {import('../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} deps.buildings
   * @param {(house: { id: string, hamletId: string }) => Promise<string[]>} deps.foundersOf the citizen ids of the house, in its order
   * @param {() => Promise<number>} deps.countForagers
   * @param {() => boolean} deps.canDie
   */
  constructor({ buildings, foundersOf, countForagers, canDie }) {
    this.buildings = buildings;
    this.foundersOf = foundersOf;
    this.countForagers = countForagers;
    this.canDie = canDie;
  }

  /** @param {{ season: string, monthIndex: number, daysPerMonth: number }} params `season`: a season id of the calendar */
  async execute({ season, monthIndex, daysPerMonth }) {
    const house = await this.#house();
    if (!house) return;
    const { row, need } = house;
    const sources = await this.#wildFoodInReach(row, season);
    const { table, gathered, opened } = foundersDay({
      table: row.foundersTable ?? null,
      founders: await this.foundersOf({ id: row.instanceId, hamletId: row.hamletId }),
      foragers: await this.countForagers(),
      wildBaskets: sources.reduce((sum, { held }) => sum + held, 0),
      marketBaskets: need.categories.reduce((sum, category) => sum + (row.stocks[category] ?? 0), 0),
      mealsPerBasket: daysPerMonth,
      canDie: this.canDie(),
    });

    let left = gathered;
    for (const { id, kind, stocks, held } of sources) {
      if (left === 0) break;
      const taken = Math.min(left, held);
      await this.buildings.updateBuildingFields(id, { stocks: { ...stocks, [kind]: held - taken } });
      left -= taken;
    }
    const { nextStock, takenByCategory } = takeAcrossCategories(row.stocks, need.categories, need.totalKey, opened);
    if (opened > 0) await this.buildings.saveStocks(row.instanceId, nextStock);
    await this.buildings.updateBuildingFields(row.instanceId, {
      foundersTable: table,
      [need.outcomeField]: foundersConsumption({ table, monthIndex, takenByCategory }),
    });
  }

  /** What the founders' sheet shows of their table; null in a hamlet without their house. @param {{ season: string }} params */
  async describe({ season }) {
    const house = await this.#house();
    if (!house) return null;
    const inReach = {};
    for (const { kind, held } of await this.#wildFoodInReach(house.row, season)) inReach[kind] = (inReach[kind] ?? 0) + held;
    return { table: house.row.foundersTable ?? null, inReach };
  }

  async #house() {
    for (const row of await this.buildings.listAllBuildingRows()) {
      const need = getResourceRoles(row.type).find((entry) => entry.mealByMeal === true);
      if (need) return { row, need };
    }
    return null;
  }

  /** The pieces of nature that hold wild food in season around the camp, the nearest first: one entry per kind of food. */
  async #wildFoodInReach(camp, season) {
    const kinds = Object.keys(WILD_FOODS).filter((kind) => WILD_FOODS[kind].gatheredIn.includes(season));
    return (await this.buildings.listNatureItems())
      .filter((piece) => isWithinRange(camp, piece, FORAGING_RANGE))
      .flatMap((piece) => kinds
        .filter((kind) => piece.stocks[kind] > 0)
        .map((kind) => ({ id: piece.instanceId, x: piece.x, y: piece.y, kind, stocks: piece.stocks, held: piece.stocks[kind] })))
      .sort((a, b) => manhattanDistance(camp, a) - manhattanDistance(camp, b) || a.y - b.y || a.x - b.x || compareIds(a.id, b.id));
  }
}
