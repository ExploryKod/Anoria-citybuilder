import { getResourceRoles } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { FORAGING_RANGE, PORTIONS_PER_MEAL } from '../../../../shared/population/MealCatalog.js';
import { EXPEDITION_MAX_GROUPS, EXPEDITION_MEALS_PER_GROUP } from '../../../../shared/population/ImmigrationCatalog.js';
import { travellerOf } from '../../../../shared/population/ExpeditionPolicy.js';
import { consumptionOfMeals, mealDay, packProvisions } from '../../../../shared/population/HouseMealPolicy.js';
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
   * @param {(rows: ReadonlyArray<object>) => Promise<Map<string, number>>} deps.explorersByHouse the people of each house about to leave for an explorer's journey
   * @param {() => boolean} deps.foundersCanDie
   */
  constructor({ buildings, citizensByHouse, foragersByHouse, explorersByHouse, foundersCanDie }) {
    this.buildings = buildings;
    this.citizensByHouse = citizensByHouse;
    this.foragersByHouse = foragersByHouse;
    this.explorersByHouse = explorersByHouse;
    this.foundersCanDie = foundersCanDie;
  }

  /**
   * @param {{ season: string, monthNumber: number, turn: number, daysPerMonth: number }} params `season`: a season id of the calendar
   * @returns {Promise<Array<{ houseId: string, pop: number, taken: number, totalKey: string }>>} who has eaten, house by house
   */
  async execute({ season, monthNumber, turn, daysPerMonth }) {
    const { houses, foragers, rows } = await this.#houses();
    const explorers = await this.explorersByHouse(rows);
    const people = await this.citizensByHouse();
    const nature = foragers.size > 0 ? await this.#natureInSeason(season) : [];
    const touched = new Set();
    const fed = [];
    for (const { row, need } of houses) {
      const id = row.instanceId;
      const residents = (people.get(id) ?? []).map((citizen) => citizen.id).filter((citizenId) => citizenId !== travellerOf(row));
      if (residents.length === 0 && !row.mealTable) continue;
      const gatherers = Math.min(foragers.get(id) ?? 0, residents.length);
      const sources = gatherers > 0 ? wildFoodInReach(row, nature) : [];
      const { table, gathered, opened } = mealDay({
        table: row.mealTable ?? null,
        people: residents,
        foragers: gatherers,
        provisions: explorers.get(id) > 0 && travellerOf(row) === null ? EXPEDITION_MAX_GROUPS * EXPEDITION_MEALS_PER_GROUP * PORTIONS_PER_MEAL : 0,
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
      if (Object.keys(opened).length > 0) await this.buildings.saveStocks(id, stocksAfter(row, need, opened));
      const consumption = consumptionOfMeals({ table, before: row[need.outcomeField] ?? null, goods: need.categories, opened, monthNumber, turn, daysPerMonth });
      await this.buildings.updateBuildingFields(id, { mealTable: table, [need.outcomeField]: consumption });
      fed.push({ houseId: id, pop: residents.length, taken: consumption.taken, totalKey: need.totalKey });
    }
    for (const { id, stocks } of touched) await this.buildings.updateBuildingFields(id, { stocks });
    return fed;
  }

  /**
   * The meals an explorer would take along from his house, nothing written: for how many groups, and what the house's row becomes; null when it does not hold those of one group.
   * He leaves with those of one group whatever is left; he takes those of more only if each of those who stay still has a meal.
   * @param {{ house: { type: string, stocks: object, mealTable?: object }, turn: number, daysPerMonth: number, groups: number, staying: number }} params `groups`: the most he may look for
   * @returns {{ groups: number, fields: { mealTable: object, stocks: object } } | null}
   */
  static provisionsOf({ house, turn, daysPerMonth, groups, staying }) {
    const need = needOf(house.type);
    if (!need) throw new Error(`[meals] a "${house.type}" has no table: nobody can take provisions from it`);
    const market = need.categories.map((kind) => ({ kind, held: house.stocks[kind] ?? 0 }));
    const pack = (meals) => packProvisions({ table: house.mealTable ?? null, meals, mealsPerBasket: daysPerMonth, turn, market });
    for (let count = groups; count > 0; count -= 1) {
      const meals = count * EXPEDITION_MEALS_PER_GROUP;
      const packed = count === 1 || pack(meals + staying) !== null ? pack(meals) : null;
      if (packed) return { groups: count, fields: { mealTable: packed.table, stocks: stocksAfter(house, need, packed.opened) } };
    }
    return null;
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
    return { houses, foragers, rows };
  }

  /** The pieces of nature that can give a food in this season, with the foods they hold then. */
  async #natureInSeason(season) {
    const kinds = Object.keys(WILD_FOODS).filter((kind) => WILD_FOODS[kind].gatheredIn.includes(season));
    return (await this.buildings.listNatureItems())
      .map((row) => ({ id: row.instanceId, x: row.x, y: row.y, stocks: { ...row.stocks }, kinds: kinds.filter((kind) => row.stocks?.[kind] > 0) }))
      .filter((piece) => piece.kinds.length > 0);
  }
}

/** What is left of a house's stocks once it has opened these baskets. */
const stocksAfter = ({ stocks }, need, opened) =>
  Object.entries(opened).reduce((left, [kind, baskets]) => takeCategoryAmount(left, kind, baskets, need.categories, need.totalKey), stocks);

/** The pieces of nature that hold wild food around a house, the nearest first: one entry per kind of food. */
function wildFoodInReach(house, nature) {
  return nature
    .filter((piece) => isWithinRange(house, piece, FORAGING_RANGE))
    .flatMap((piece) => piece.kinds.filter((kind) => piece.stocks[kind] > 0).map((kind) => ({ piece, kind, held: piece.stocks[kind] })))
    .sort((a, b) => manhattanDistance(house, a.piece) - manhattanDistance(house, b.piece)
      || a.piece.y - b.piece.y || a.piece.x - b.piece.x || compareIds(a.piece.id, b.piece.id) || (a.kind < b.kind ? -1 : 1));
}
