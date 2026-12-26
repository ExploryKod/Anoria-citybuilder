import { getResourceRoles } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { FORAGING_RANGE } from '../../../../shared/population/MealCatalog.js';
import { consumptionOfMeals, mealDay } from '../../../../shared/population/HouseMealPolicy.js';
import { houseIsOutsideHealth } from '../../../../shared/population/workforceQueries.js';
import { WILD_FOODS } from '../../../../shared/resource-catalog/WildFoodCatalog.js';
import { compareIds } from '../../../../shared/ordering/compareIds.js';
import { isWithinRange, manhattanDistance } from '../../domain/policies/ResourceRangePolicy.js';
import { takeCategoryAmount } from '../../domain/value-objects/ResourceStock.js';

const needOf = (type) => getResourceRoles(type).find((entry) => entry.mealByMeal === true) ?? null;

/**
 * Every house gathers the wild food around it and eats a meal, once a day (see HouseMealPolicy.js), one house after the other in the order of their ids: what one took is gone for
 * the next. Who gathers is the employment's to say (the founders at that post, the citizens without a job elsewhere).
 */
export class FeedHouses {
  /**
   * @param {object} deps
   * @param {import('../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} deps.buildings
   * @param {() => Promise<Map<string, ReadonlyArray<{ id: string }>>>} deps.citizensByHouse in each house's own order
   * @param {(rows: ReadonlyArray<object>) => Promise<Map<string, number>>} deps.foragersByHouse the people of each house who gather; a house absent from it has none
   * @param {() => boolean} deps.foundersCanDie
   */
  constructor({ buildings, citizensByHouse, foragersByHouse, foundersCanDie }) {
    this.buildings = buildings;
    this.citizensByHouse = citizensByHouse;
    this.foragersByHouse = foragersByHouse;
    this.foundersCanDie = foundersCanDie;
  }

  /**
   * @param {{ season: string, monthNumber: number, turn: number, daysPerMonth: number }} params `season`: a season id of the calendar
   * @returns {Promise<Array<{ houseId: string, pop: number, taken: number, totalKey: string }>>} who has eaten, house by house
   */
  async execute({ season, monthNumber, turn, daysPerMonth }) {
    const { houses, foragers } = await this.#houses();
    const people = await this.citizensByHouse();
    const nature = foragers.size > 0 ? await this.#natureInSeason(season) : [];
    const touched = new Set();
    const fed = [];
    for (const { row, need } of houses) {
      const id = row.instanceId;
      const residents = (people.get(id) ?? []).map((citizen) => citizen.id);
      if (residents.length === 0 && !row.mealTable) continue;
      const gatherers = Math.min(foragers.get(id) ?? 0, residents.length);
      const sources = gatherers > 0 ? wildFoodInReach(row, nature) : [];
      const { table, gathered, opened } = mealDay({
        table: row.mealTable ?? null,
        people: residents,
        foragers: gatherers,
        wild: sources,
        market: need.categories.map((kind) => ({ kind, held: row.stocks[kind] ?? 0 })),
        mealsPerBasket: daysPerMonth,
        turn,
        canDie: houseIsOutsideHealth(row.type) && this.foundersCanDie(),
      });

      let left = gathered;
      for (const { piece, kind, held } of sources) {
        if (left === 0) break;
        const taken = Math.min(left, held);
        piece.stocks[kind] = held - taken;
        touched.add(piece);
        left -= taken;
      }
      if (Object.keys(opened).length > 0) {
        let { stocks } = row;
        for (const [kind, baskets] of Object.entries(opened)) stocks = takeCategoryAmount(stocks, kind, baskets, need.categories, need.totalKey);
        await this.buildings.saveStocks(id, stocks);
      }
      const consumption = consumptionOfMeals({ table, before: row[need.outcomeField] ?? null, goods: need.categories, opened, monthNumber, turn, daysPerMonth });
      await this.buildings.updateBuildingFields(id, { mealTable: table, [need.outcomeField]: consumption });
      fed.push({ houseId: id, pop: residents.length, taken: consumption.taken, totalKey: need.totalKey });
    }
    for (const { id, stocks } of touched) await this.buildings.updateBuildingFields(id, { stocks });
    return fed;
  }

  /** What a house's sheet shows of its table. @param {{ houseId: string, season: string }} params */
  async describe({ houseId, season }) {
    const { houses, foragers } = await this.#houses();
    const house = houses.find(({ row }) => row.instanceId === houseId);
    if (!house) throw new Error(`[meals] ${houseId} is not a house of the hamlet: it has no table to show`);
    const inReach = {};
    for (const { kind, held } of wildFoodInReach(house.row, await this.#natureInSeason(season))) inReach[kind] = (inReach[kind] ?? 0) + held;
    return { table: house.row.mealTable ?? null, foragers: foragers.get(houseId) ?? 0, inReach };
  }

  /**
   * Where the people of each house gather in this season, the nearest first: only the houses that have someone gathering.
   * @param {{ season: string }} params
   * @returns {Promise<Array<{ houseId: string, foragers: number, places: Array<{ x: number, y: number }> }>>}
   */
  async gatheringPlaces({ season }) {
    const { houses, foragers } = await this.#houses();
    if (foragers.size === 0) return [];
    const nature = await this.#natureInSeason(season);
    return houses.filter(({ row }) => foragers.has(row.instanceId)).map(({ row }) => ({
      houseId: row.instanceId,
      foragers: foragers.get(row.instanceId),
      // A piece may hold several foods
      places: [...new Map(wildFoodInReach(row, nature).map(({ piece: { id, x, y } }) => [id, { x, y }])).values()],
    }));
  }

  async #houses() {
    const rows = await this.buildings.listAllBuildingRows();
    const houses = rows.map((row) => ({ row, need: needOf(row.type) })).filter(({ need }) => need).sort((a, b) => compareIds(a.row.instanceId, b.row.instanceId));
    const foragers = new Map([...(await this.foragersByHouse(rows))].filter(([, count]) => count > 0));
    return { houses, foragers };
  }

  /** The pieces of nature that can give a food in this season, with the foods they hold then. */
  async #natureInSeason(season) {
    const kinds = Object.keys(WILD_FOODS).filter((kind) => WILD_FOODS[kind].gatheredIn.includes(season));
    return (await this.buildings.listNatureItems())
      .map((row) => ({ id: row.instanceId, x: row.x, y: row.y, stocks: { ...row.stocks }, kinds: kinds.filter((kind) => row.stocks?.[kind] > 0) }))
      .filter((piece) => piece.kinds.length > 0);
  }
}

/** The pieces of nature that hold wild food around a house, the nearest first: one entry per kind of food. */
function wildFoodInReach(house, nature) {
  return nature
    .filter((piece) => isWithinRange(house, piece, FORAGING_RANGE))
    .flatMap((piece) => piece.kinds.filter((kind) => piece.stocks[kind] > 0).map((kind) => ({ piece, kind, held: piece.stocks[kind] })))
    .sort((a, b) => manhattanDistance(house, a.piece) - manhattanDistance(house, b.piece)
      || a.piece.y - b.piece.y || a.piece.x - b.piece.x || compareIds(a.piece.id, b.piece.id) || (a.kind < b.kind ? -1 : 1));
}
