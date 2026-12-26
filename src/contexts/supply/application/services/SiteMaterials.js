import { SITE_GATHERING_RANGE } from '../../../../shared/construction-catalog/ConstructionSiteCatalog.js';
import { WILD_FOODS } from '../../../../shared/resource-catalog/WildFoodCatalog.js';
import { depositKindsOf } from '../../../../shared/building-catalog/depositQueries.js';
import { compareIds } from '../../../../shared/ordering/compareIds.js';
import { isOperational } from '../../domain/policies/OperationalGatePolicy.js';
import { isWithinRange, manhattanDistance } from '../../domain/policies/ResourceRangePolicy.js';
import { getCategoriesForRole, getTotalKeyForRole } from '../../domain/policies/ResourceRolePolicy.js';
import { takeCategoryAmount } from '../../domain/value-objects/ResourceStock.js';

const nearestTo = (place) => (a, b) => manhattanDistance(place, a) - manhattanDistance(place, b) || a.y - b.y || a.x - b.x || compareIds(a.id, b.id);

/**
 * Where the goods of a construction site come from: the trees and the rocks of the map around it first, which cost nothing, then the warehouses of the city, the nearest
 * first, which the construction company pays (the city, for the founders). The land a company planted is its own: nothing is taken there. The server does the same (anoria-rs/anoria-core/src/sites.rs).
 */
export class SiteMaterials {
  /**
   * @param {object} deps
   * @param {import('../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} deps.buildings
   * @param {import('./HubServing.js').HubServing} deps.hubServing
   * @param {(params: { instanceId: string }) => Promise<unknown>} deps.removeBuilding
   * @param {(hub: { id: string, type: string }, good: string) => Promise<number>} deps.priceOf euros a unit
   * @param {(buyerId: string | null) => Promise<number>} deps.cashOf what a construction company holds, or the city (null), in centimes
   * @param {() => number} deps.currentTurn
   * @param {(params: { site: object, good: string, units: number }) => Promise<void>} deps.onGathered what the founders took from the map
   * @param {(params: { site: object, hubId: string, good: string, units: number, unitPrice: number, buyerId: string | null }) => Promise<void>} deps.onBought
   */
  constructor(deps) {
    this.deps = deps;
  }

  /**
   * The units of each missing good that can be had today, with the money of who buys it.
   * @param {{ x: number, y: number, id: string }} site
   * @param {ReadonlyArray<{ good: string, missing: number }>} missing
   * @param {string | null} buyerId the construction company, null for the city
   * @returns {Promise<Record<string, number>>}
   */
  async available(site, missing, buyerId) {
    const purse = { centimes: await this.deps.cashOf(buyerId) };
    const available = {};
    for (const { good, missing: units } of missing) {
      available[good] = (await this.#plan(site, good, units, purse)).reduce((sum, draw) => sum + draw.units, 0);
    }
    return available;
  }

  /** @param {{ site: object, good: string, units: number, buyerId: string | null }} params no more than `available` said @returns {Promise<Array<{ units: number, x: number, y: number }>>} where they were taken */
  async take({ site, good, units, buyerId }) {
    const draws = await this.#plan(site, good, units, { centimes: await this.deps.cashOf(buyerId) });
    if (draws.reduce((sum, draw) => sum + draw.units, 0) !== units) throw new Error(`[sites] ${units} of "${good}" were planned for the site ${site.id} and are no longer there`);
    const gathered = draws.filter((draw) => draw.piece).reduce((sum, draw) => sum + draw.units, 0);
    for (const draw of draws) await (draw.piece ? this.#gather(draw.piece, good, draw.units) : this.#buy(site, draw, good, buyerId));
    // What a company takes from the map costs it nothing: its bill is the city's cost
    if (gathered > 0 && buyerId === null) await this.deps.onGathered({ site, good, units: gathered });
    return draws.map(({ piece, hub, units }) => ({ units, x: (piece ?? hub).x, y: (piece ?? hub).y }));
  }

  /** Takes a good from the map around a place, as much as there is. @param {{ x: number, y: number }} place @param {string} good @param {number} wanted @returns {Promise<number>} */
  async gatherAround(place, good, wanted) {
    const draws = wanted > 0 ? await this.#planOnMap(place, good, wanted) : [];
    for (const { piece, units } of draws) await this.#gather(piece, good, units);
    return draws.reduce((sum, { units }) => sum + units, 0);
  }

  /** @param {string} depotId @param {Record<string, number>} stocks */
  async saveYard(depotId, stocks) {
    await this.deps.buildings.saveStocks(depotId, stocks);
  }

  async #planOnMap(place, good, wanted) {
    const draws = [];
    let left = wanted;
    const pieces = (await this.deps.buildings.listNatureItems())
      .map((row) => ({ ...row, id: row.instanceId }))
      .filter((piece) => depositKindsOf(piece.type).includes(good) && piece.stocks[good] > 0 && piece.planted !== true && isWithinRange(place, piece, SITE_GATHERING_RANGE))
      .sort(nearestTo(place));
    for (const piece of pieces) {
      if (left === 0) break;
      const units = Math.min(left, piece.stocks[good]);
      draws.push({ piece, units });
      left -= units;
    }
    return draws;
  }

  async #plan(site, good, wanted, purse) {
    const { buildings, hubServing, priceOf, currentTurn } = this.deps;
    const draws = await this.#planOnMap(site, good, wanted);
    let left = wanted - draws.reduce((sum, { units }) => sum + units, 0);
    if (left === 0) return draws;
    const hubs = (await buildings.findByResourceRole('hub', good)).filter((hub) => isOperational(hub)).sort(nearestTo(site));
    for (const hub of hubs) {
      if (left === 0) break;
      const held = Math.min(left, await hubServing.availableTo(hub, good, site.id, currentTurn()));
      if (held <= 0) continue;
      const unitPrice = await priceOf(hub, good);
      const centimes = Math.round(unitPrice * 100);
      const units = centimes > 0 ? Math.min(held, Math.max(0, Math.floor(purse.centimes / centimes))) : held;
      if (units === 0) continue;
      purse.centimes -= units * centimes;
      draws.push({ hub, units, unitPrice });
      left -= units;
    }
    return draws;
  }

  /** A piece leaves the map once all it held that does not grow back is gone: a felled tree takes its game with it. */
  async #gather(piece, good, units) {
    const stocks = { ...piece.stocks, [good]: piece.stocks[good] - units };
    await this.deps.buildings.updateBuildingFields(piece.id, { stocks });
    if (Object.entries(stocks).every(([kind, held]) => kind in WILD_FOODS || !(held > 0))) await this.deps.removeBuilding({ instanceId: piece.id });
  }

  async #buy(site, { hub, units, unitPrice }, good, buyerId) {
    const { buildings, hubServing, currentTurn, onBought } = this.deps;
    await hubServing.take({ hubId: hub.id, category: good, client: site.id, amount: units, turn: currentTurn() });
    const { stocks } = await buildings.findById(hub.id);
    const shape = [getCategoriesForRole(hub.type, 'hub', good), getTotalKeyForRole(hub.type, 'hub', good)];
    await buildings.saveStocks(hub.id, { ...stocks, ...takeCategoryAmount(stocks, good, units, ...shape) });
    await onBought({ site, hubId: hub.id, good, units, unitPrice, buyerId });
  }
}
