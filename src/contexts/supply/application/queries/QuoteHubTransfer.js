import { freshUnitPricer } from '../services/FreshUnitPricer.js';
import { getGoodCategories } from '../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { roundToCentime } from '../../../../shared/money/roundToCentime.js';

/**
 * Query: what sending part of a hub's surplus to other hubs would do to each company, before the player says yes. A transfer is a sale (EmptyHubGoods): the seller is
 * paid and loses what the goods cost it; the buyer pays, and what it paid raises (or lowers) the price it sells the good at to its own clients.
 *
 * It is a forecast at today's prices: the goods leave over several days, and a price can change with the month.
 *
 * @typedef {object} HubTransferForecast
 * @property {{ revenue: number, gain: number }} seller `gain`: what it is paid less what the goods cost it, negative when it sells at a loss
 * @property {Record<string, { pays: number, cashAfter: number, priceBefore: number, priceAfter: number }>} buyers by hub; the prices are those of next month, without and with the purchase
 * @property {boolean} affordable whether every buyer can pay its part
 */
export class QuoteHubTransfer {
  /**
   * @param {import('../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} supplyBuildingRepository
   * @param {object} deps
   * @param {import('../services/PriceBook.js').PriceBook} deps.priceBook
   * @param {(params: { buyerId: string, period: object }) => Promise<number>} deps.purchasingPower
   * @param {(buildingId: string) => Promise<number>} deps.cashOf
   */
  constructor(supplyBuildingRepository, { priceBook, purchasingPower, cashOf }) {
    this.supplyBuildingRepository = supplyBuildingRepository;
    this.priceBook = priceBook;
    this.purchasingPower = purchasingPower;
    this.cashOf = cashOf;
  }

  /**
   * @param {{ hubId: string, move: { good: string, units: number, hubs: ReadonlyArray<{ id: string }> }, period: { turn: number, year: number, monthIndex: number } }} params `move`: a line of DescribeHubMoves
   * @returns {Promise<{ cash: Record<string, number>, forecast: (choices: ReadonlyArray<{ toId: string, units: number }>) => HubTransferForecast } | null>} null for a deal, which has no price
   */
  async execute({ hubId, move, period }) {
    const { good, units, hubs } = move;
    if (!getGoodCategories().includes(good)) return null;
    const seller = await this.supplyBuildingRepository.findById(hubId);
    if (!seller) throw new Error(`[hub storage] no hub ${hubId} to quote a transfer from`);
    await this.priceBook.ensure(period);
    const unitPriceOf = freshUnitPricer({ seller, stock: seller.stocks, priceBook: this.priceBook, period });
    const unitCost = this.priceBook.stockUnitCost(seller, good, period);
    // What the first n units are sold for: the oldest go first.
    const soldFor = [0];
    for (let nth = 0; nth < units; nth += 1) soldFor.push(roundToCentime(soldFor[nth] + unitPriceOf(good, nth)));

    const buyers = new Map();
    for (const { id } of hubs) {
      const buyer = await this.supplyBuildingRepository.findById(id);
      const [cash, power, nextPrice] = await Promise.all([this.cashOf(id), this.purchasingPower({ buyerId: id, period }), this.priceBook.nextPriceOf(buyer, good, period)]);
      buyers.set(id, { cash, power, nextPrice });
    }

    const forecast = (choices) => {
      const sent = new Map(choices.map((choice) => [choice.toId, choice.units]));
      const result = {};
      let gone = 0;
      let affordable = true;
      for (const [id, { cash, power, nextPrice }] of buyers) {
        const quantity = sent.get(id) ?? 0;
        if (gone + quantity > units) throw new Error(`[hub storage] a transfer of more than the ${units} units of ${good} in surplus was quoted`);
        const pays = roundToCentime(soldFor[gone + quantity] - soldFor[gone]);
        gone += quantity;
        if (pays > power) affordable = false;
        result[id] = { pays, cashAfter: roundToCentime(cash - pays), priceBefore: nextPrice({ quantity: 0, amount: 0 }), priceAfter: nextPrice({ quantity, amount: pays }) };
      }
      return { seller: { revenue: soldFor[gone], gain: roundToCentime(soldFor[gone] - gone * unitCost) }, buyers: result, affordable };
    };
    return { cash: Object.fromEntries([...buyers].map(([id, { cash }]) => [id, cash])), forecast };
  }
}
