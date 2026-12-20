import { lotOrigin, takeFromLots } from '../../../domain/policies/HubLotsPolicy.js';
import { takeCategoryAmount } from '../../../domain/value-objects/ResourceStock.js';
import { getCategoriesForRole, getTotalKeyForRole } from '../../../domain/policies/ResourceRolePolicy.js';

/**
 * The deals a merchant house made and that still wait in the warehouses leave with it when it is demolished: the trade cycle books a deal on the account of the house
 * that made it, so one left behind would name a house that is gone. Only deals: the other goods a house delivered to a warehouse are the warehouse's.
 */
export class DiscardMerchantDeals {
  /**
   * @param {object} deps
   * @param {object} deps.supplyBuildingRepository
   * @param {object} deps.hubServing reads a hub's lots
   * @param {ReadonlySet<string>} deps.dealCategories the goods that are merchant deals (the trade catalog's `merchantGood`)
   */
  constructor({ supplyBuildingRepository, hubServing, dealCategories }) {
    this.supplyBuildingRepository = supplyBuildingRepository;
    this.hubServing = hubServing;
    this.dealCategories = dealCategories;
  }

  /**
   * @param {string} houseId
   * @returns {Promise<Array<{ hub: object, category: string, mine: Array<{ key: string, amount: number }> }>>} the house's deals, hub by hub
   */
  async #dealsOf(houseId) {
    if (!houseId) throw new Error('[supply] the deals of a merchant house need its id');
    const found = [];
    for (const hub of await this.supplyBuildingRepository.findByResourceRole('hub')) {
      for (const category of getCategoriesForRole(hub.type, 'hub')) {
        if (!this.dealCategories.has(category)) continue;
        const mine = Object.entries(this.hubServing.lotsOf(hub, category))
          .filter(([key]) => lotOrigin(key).producerId === houseId)
          .map(([key, amount]) => ({ key, amount }));
        if (mine.length > 0) found.push({ hub, category, mine });
      }
    }
    return found;
  }

  /** @param {{ houseId: string }} params @returns {Promise<number>} the units of deals the house has waiting */
  async count({ houseId }) {
    return (await this.#dealsOf(houseId)).reduce((total, { mine }) => total + mine.reduce((sum, { amount }) => sum + amount, 0), 0);
  }

  /** @param {{ houseId: string }} params */
  async execute({ houseId }) {
    const byHub = new Map();
    for (const { hub, category, mine } of await this.#dealsOf(houseId)) {
      const next = byHub.get(hub.id) ?? { hub, stocks: hub.stocks, lots: { ...hub.lots } };
      const amount = mine.reduce((sum, lot) => sum + lot.amount, 0);
      next.stocks = { ...next.stocks, ...takeCategoryAmount(next.stocks, category, amount, getCategoriesForRole(hub.type, 'hub'), getTotalKeyForRole(hub.type, 'hub')) };
      next.lots[category] = takeFromLots(this.hubServing.lotsOf(hub, category), mine);
      byHub.set(hub.id, next);
    }
    for (const [hubId, { stocks, lots }] of byHub) await this.supplyBuildingRepository.updateBuildingFields(hubId, { stocks, lots });
  }
}
