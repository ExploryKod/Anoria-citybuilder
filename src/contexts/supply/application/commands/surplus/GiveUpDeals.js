import { dealsToGiveUp } from '../../../domain/policies/HubStorageOrdersPolicy.js';
import { getCategoriesForRole, getTotalKeyForRole } from '../../../domain/policies/ResourceRolePolicy.js';
import { takeCategoryAmount } from '../../../domain/value-objects/ResourceStock.js';
import { takeFromLots } from '../../../domain/policies/HubLotsPolicy.js';

/** Command: each hub drops the import deals whose place the player's orders give to something else (see `dealsToGiveUp`). A deal is no good: nothing is lost. */
export class GiveUpDeals {
  /**
   * @param {import('../../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} supplyBuildingRepository
   * @param {import('../../services/HubServing.js').HubServing} hubServing
   */
  constructor(supplyBuildingRepository, hubServing) {
    this.supplyBuildingRepository = supplyBuildingRepository;
    this.hubServing = hubServing;
  }

  async execute() {
    for (const hub of await this.supplyBuildingRepository.findByResourceRole('hub')) {
      const dropped = dealsToGiveUp(hub, hub.stocks ?? {});
      if (dropped.length === 0) continue;
      let stocks = hub.stocks;
      const lots = { ...hub.lots };
      for (const { deal, amount } of dropped) {
        const held = this.hubServing.lotsOf(hub, deal);
        let left = amount;
        const takes = Object.keys(held).sort().map((key) => {
          const taken = Math.min(held[key], left);
          left -= taken;
          return { key, amount: taken };
        }).filter((take) => take.amount > 0);
        lots[deal] = takeFromLots(held, takes);
        stocks = { ...stocks, ...takeCategoryAmount(stocks, deal, amount, getCategoriesForRole(hub.type, 'hub'), getTotalKeyForRole(hub.type, 'hub')) };
      }
      await this.supplyBuildingRepository.updateBuildingFields(hub.id, { stocks, lots });
    }
  }
}
