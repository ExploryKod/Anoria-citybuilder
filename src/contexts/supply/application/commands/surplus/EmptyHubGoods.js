import { rankHubDestinations } from '../../../domain/policies/HubDestinationPolicy.js';
import { hubRoomFor, planHubStorage } from '../../../domain/policies/HubStorageOrdersPolicy.js';
import { isOperational } from '../../../domain/policies/OperationalGatePolicy.js';
import { getCategoriesForRole, getRoleEntry, getTotalKeyForRole } from '../../../domain/policies/ResourceRolePolicy.js';
import { addCategoryAmount, createResourceStock, takeCategoryAmount } from '../../../domain/value-objects/ResourceStock.js';
import { movedAgeBooks } from '../../../domain/policies/StockAgingPolicy.js';
import { shareByExpenditure } from '../../../domain/policies/ExpenditureSharePolicy.js';
import { freshUnitPricer } from '../../services/FreshUnitPricer.js';
import { getGoodCategories } from '../../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { roundToCentime } from '../../../../../shared/money/roundToCentime.js';

/**
 * Command: a hub whose order for a good is "empty" sells that good to the other hubs, a little each tick (the
 * catalog's `emptyRate` on its 'hub' role), to the best destination first (see HubDestinationPolicy). What moves
 * keeps its provenance. When no hub can take it, nothing moves and the order is reported "blocked": the goods stay
 * where they are, nothing is lost. `hubEmptying` on the hub says, per good, whether it is moving, blocked (no room
 * elsewhere) or unpaid (there is room, but nobody has the money), for the hub's info panel.
 *
 * Two hubs are two companies, so what goes from one to the other is SOLD: at the hub's price by the freshness of the units, as to a market, and only as far as the
 * buyer's money and credit go. The sale is traced at once, so the next one of the tick finds the buyer's purse as this one left it. A deal is no good: it has no price
 * and changes hub for nothing.
 *
 * What the player sent himself goes first, at the same pace: `hubTransfers` on the hub, a list of `{ good, toId, units, state }` where `units` is what is left to move
 * and `state` tells whether it is `moving`, `blocked` (the other hub has no room, or does not work) or `unpaid` (it cannot pay). An entry ends when it is done, when
 * there is none of the good left, or when the other hub is gone.
 */
export class EmptyHubGoods {
  /**
   * @param {import('../../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} supplyBuildingRepository
   * @param {import('../../services/HubServing.js').HubServing} hubServing
   * @param {object} trade
   * @param {{ ensure: Function, sellingPrice: Function }} trade.priceBook
   * @param {(params: { buyerId: string, period: object }) => Promise<number>} trade.purchasingPower euros the buyer may still spend with its suppliers (see SupplierCreditPolicy)
   * @param {(sale: { period: object, sellerId: string, buyerId: string, category: string, quantity: number, unitPrice: number }) => Promise<void>} trade.recordHubSale
   */
  constructor(supplyBuildingRepository, hubServing, { priceBook, purchasingPower, recordHubSale }) {
    this.supplyBuildingRepository = supplyBuildingRepository;
    this.hubServing = hubServing;
    this.priceBook = priceBook;
    this.purchasingPower = purchasingPower;
    this.recordHubSale = recordHubSale;
  }

  /**
   * @param {{ turn: number, year: number, monthIndex: number }} period the tick, which dates the age of the goods that move, and its month, which prices them
   * @returns {Promise<{ moved: number }>} Units moved this tick.
   */
  async execute(period) {
    const hubs = await this.supplyBuildingRepository.findByResourceRole('hub');
    let movedTotal = 0;

    for (const hub of hubs) {
      const rate = getRoleEntry(hub.type, 'hub')?.emptyRate;
      if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error(`[EmptyHubGoods] "${hub.type}" declares no emptyRate on its hub role in buildingEconomy.js`);
      }
      const sent = await this.#runTransfers(hub, rate, period);
      for (const units of Object.values(sent)) movedTotal += units;

      const emptying = {};
      for (const good of planHubStorage(hub, hub.stocks ?? {}).lines.filter((line) => line.mode === 'empty').flatMap((line) => line.goods)) {
        const stock = (hub.stocks?.[good] ?? 0) - (sent[good] ?? 0);
        if (stock <= 0) continue;

        let left = Math.min(stock, rate - (sent[good] ?? 0));
        let moved = 0;
        let unpaid = false;
        const others = await this.supplyBuildingRepository.findByResourceRole('hub');
        for (const { hub: destination, room } of rankHubDestinations({ hubs: others, category: good, from: hub, excludeId: hub.id })) {
          const amount = Math.min(left, room);
          if (amount <= 0) continue;
          const bought = await this.#sell(hub.id, destination.id, good, amount, period);
          if (bought < amount) unpaid = true;
          left -= bought;
          moved += bought;
          if (left <= 0) break;
        }

        emptying[good] = moved > 0 || sent[good] > 0 ? 'moving' : unpaid ? 'unpaid' : 'blocked';
        movedTotal += moved;
      }

      if (JSON.stringify(emptying) !== JSON.stringify(hub.hubEmptying ?? {})) {
        await this.supplyBuildingRepository.updateBuildingFields(hub.id, { hubEmptying: emptying });
      }
    }

    return { moved: movedTotal };
  }

  /** The day's part of what the player sent to other hubs. @returns {Promise<Record<string, number>>} the units that left, by good */
  async #runTransfers(hub, rate, period) {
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
      const fits = works ? Math.min(today, hubRoomFor(destination, good, destination.stocks ?? {})) : 0;
      const amount = fits > 0 ? await this.#sell(hub.id, toId, good, fits, period) : 0;
      if (amount > 0) sent[good] = (sent[good] ?? 0) + amount;
      if (transfer.units > amount) left.push({ good, toId, units: transfer.units - amount, state: amount > 0 ? 'moving' : fits > 0 ? 'unpaid' : 'blocked' });
    }
    await this.supplyBuildingRepository.updateBuildingFields(hub.id, { hubTransfers: left });
    return sent;
  }

  /** One hub sells a good to another, as far as the buyer can pay. @returns {Promise<number>} the units that went */
  async #sell(sellerId, buyerId, good, amount, period) {
    if (!getGoodCategories().includes(good)) {
      await this.#move(sellerId, buyerId, good, amount, period.turn);
      return amount;
    }
    const seller = await this.supplyBuildingRepository.findById(sellerId);
    await this.priceBook.ensure(period);
    const unitPriceOf = freshUnitPricer({ seller, stock: seller.stocks, priceBook: this.priceBook, period });
    const budget = await this.purchasingPower({ buyerId, period });
    const { amounts: [quantity], spent: [spent] } = shareByExpenditure({ caps: [amount], units: amount, priceOf: (_, nth) => unitPriceOf(good, nth), budget });
    if (quantity === 0) return 0;
    await this.#move(sellerId, buyerId, good, quantity, period.turn);
    await this.recordHubSale({ period, sellerId, buyerId, category: good, quantity, unitPrice: roundToCentime(spent / quantity) });
    return quantity;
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
