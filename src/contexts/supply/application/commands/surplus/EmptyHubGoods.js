import { rankHubDestinations } from '../../../domain/policies/HubDestinationPolicy.js';
import { hubRoomFor, planHubStorage } from '../../../domain/policies/HubStorageOrdersPolicy.js';
import { isOperational } from '../../../domain/policies/OperationalGatePolicy.js';
import { getCategoriesForRole, getRoleEntry, getTotalKeyForRole } from '../../../domain/policies/ResourceRolePolicy.js';
import { addCategoryAmount, createResourceStock, takeCategoryAmount } from '../../../domain/value-objects/ResourceStock.js';
import { movedAgeBooks } from '../../../domain/policies/StockAgingPolicy.js';

/**
 * Command: a hub whose order for a good is "empty" gives that good to the other hubs, a little each tick (the
 * catalog's `emptyRate` on its 'hub' role), to the best destination first (see HubDestinationPolicy). What moves
 * keeps its provenance. When no hub can take it, nothing moves and the order is reported "blocked": the goods stay
 * where they are, nothing is lost. `hubEmptying` on the hub says, per good, whether it is moving or blocked, for the
 * hub's info panel.
 *
 * What the player sent himself goes first, at the same pace: `hubTransfers` on the hub, a list of `{ good, toId, units, state }` where `units` is what is left to move
 * and `state` tells whether it is `moving` or `blocked` (the other hub has no room, or does not work). An entry ends when it is done, when there is none of the good
 * left, or when the other hub is gone.
 */
export class EmptyHubGoods {
  /**
   * @param {import('../../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} supplyBuildingRepository
   * @param {import('../../services/HubServing.js').HubServing} hubServing
   */
  constructor(supplyBuildingRepository, hubServing) {
    this.supplyBuildingRepository = supplyBuildingRepository;
    this.hubServing = hubServing;
  }

  /**
   * @param {{ turn?: number }} [params] the tick, which dates the age of the goods that move
   * @returns {Promise<{ moved: number }>} Units moved this tick.
   */
  async execute({ turn } = {}) {
    const hubs = await this.supplyBuildingRepository.findByResourceRole('hub');
    let movedTotal = 0;

    for (const hub of hubs) {
      const rate = getRoleEntry(hub.type, 'hub')?.emptyRate;
      if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error(`[EmptyHubGoods] "${hub.type}" declares no emptyRate on its hub role in buildingEconomy.js`);
      }
      const sent = await this.#runTransfers(hub, rate, turn);
      for (const units of Object.values(sent)) movedTotal += units;

      const emptying = {};
      for (const good of planHubStorage(hub, hub.stocks ?? {}).lines.filter((line) => line.mode === 'empty').flatMap((line) => line.goods)) {
        const stock = (hub.stocks?.[good] ?? 0) - (sent[good] ?? 0);
        if (stock <= 0) continue;

        let left = Math.min(stock, rate - (sent[good] ?? 0));
        let moved = 0;
        const others = await this.supplyBuildingRepository.findByResourceRole('hub');
        for (const { hub: destination, room } of rankHubDestinations({ hubs: others, category: good, from: hub, excludeId: hub.id })) {
          const amount = Math.min(left, room);
          if (amount <= 0) continue;
          await this.#move(hub.id, destination.id, good, amount, turn);
          left -= amount;
          moved += amount;
          if (left <= 0) break;
        }

        emptying[good] = moved > 0 || sent[good] > 0 ? 'moving' : 'blocked';
        movedTotal += moved;
      }

      if (JSON.stringify(emptying) !== JSON.stringify(hub.hubEmptying ?? {})) {
        await this.supplyBuildingRepository.updateBuildingFields(hub.id, { hubEmptying: emptying });
      }
    }

    return { moved: movedTotal };
  }

  /** The day's part of what the player sent to other hubs. @returns {Promise<Record<string, number>>} the units that left, by good */
  async #runTransfers(hub, rate, turn) {
    const sent = {};
    if (!(hub.hubTransfers?.length > 0)) return sent;
    const left = [];
    for (const transfer of hub.hubTransfers) {
      const { good, toId } = transfer;
      const destination = await this.supplyBuildingRepository.findById(toId);
      const stock = (hub.stocks?.[good] ?? 0) - (sent[good] ?? 0);
      if (!destination || stock <= 0) continue;
      const today = Math.min(transfer.units, stock, rate - (sent[good] ?? 0));
      if (today <= 0) {
        left.push({ good, toId, units: transfer.units, state: 'moving' });
        continue;
      }
      const works = isOperational({ type: destination.type, roadCount: destination.roadCount, worker: destination.worker, workerNeed: destination.workerNeed });
      const amount = works ? Math.min(today, hubRoomFor(destination, good, destination.stocks ?? {})) : 0;
      if (amount > 0) {
        await this.#move(hub.id, toId, good, amount, turn);
        sent[good] = (sent[good] ?? 0) + amount;
      }
      if (transfer.units > amount) left.push({ good, toId, units: transfer.units - amount, state: amount > 0 ? 'moving' : 'blocked' });
    }
    await this.supplyBuildingRepository.updateBuildingFields(hub.id, { hubTransfers: left });
    return sent;
  }

  async #move(fromId, toId, good, amount, turn) {
    // The lots first (the receiving hub's are brought in step with the stock it still holds), then both stocks,
    // each under the aggregate its own hub role files the good under.
    await this.hubServing.moveLots({ fromId, toId, category: good, amount });

    const from = await this.supplyBuildingRepository.findById(fromId);
    const to = await this.supplyBuildingRepository.findById(toId);
    const fromCategories = getCategoriesForRole(from.type, 'hub');
    const fromKey = getTotalKeyForRole(from.type, 'hub');
    const toCategories = getCategoriesForRole(to.type, 'hub');
    const toKey = getTotalKeyForRole(to.type, 'hub');

    await this.supplyBuildingRepository.saveStocks(
      fromId,
      takeCategoryAmount(createResourceStock(from.stocks, fromCategories, fromKey), good, amount, fromCategories, fromKey)
    );
    await this.supplyBuildingRepository.saveStocks(
      toId,
      addCategoryAmount(createResourceStock(to.stocks, toCategories, toKey), good, amount, toCategories, toKey)
    );

    // What moves keeps its age (see StockAgingPolicy.js).
    const books = movedAgeBooks({
      category: good,
      amount,
      turn,
      from: { book: from.stockAges, stock: from.stocks?.[good] ?? 0 },
      to: { book: to.stockAges, stock: to.stocks?.[good] ?? 0 },
    });
    if (books.from !== from.stockAges) await this.supplyBuildingRepository.updateBuildingFields(fromId, { stockAges: books.from });
    if (books.to !== to.stockAges) await this.supplyBuildingRepository.updateBuildingFields(toId, { stockAges: books.to });
  }
}
