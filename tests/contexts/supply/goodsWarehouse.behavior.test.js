/**
 * Behavior tests — Supply: a goods warehouse is a hub like the windmill, but the catalog says what it
 * accepts, how far it reaches and when it collects. Real catalog (Warehouse, Lumberjack, Windmill-001,
 * Factory-Furniture); what is under test is that two hubs coexist and that a recipe draws from one.
 */

import { HubServing } from '../../../src/contexts/supply/application/services/HubServing.js';
import { describe, test, expect } from '@jest/globals';
import { createSupplyBuildingSnapshot } from '../../../src/contexts/supply/domain/SupplyBuildingSnapshot.js';
import { createSupplyStock } from '../../../src/contexts/supply/domain/value-objects/SupplyStock.js';
import { hasResourceRole } from '../../../src/contexts/supply/domain/policies/ResourceRolePolicy.js';
import { getMaxStockForBuilding } from '../../../src/shared/building-catalog/resourceRoleQueries.js';
import { CollectResourceToHub } from '../../../src/contexts/supply/application/commands/surplus/CollectResourceToHub.js';
import { SetHubCollectingFlag } from '../../../src/contexts/supply/application/commands/surplus/SetHubCollectingFlag.js';
import { MarkSourceCollectedByHub } from '../../../src/contexts/supply/application/commands/surplus/MarkSourceCollectedByHub.js';
import { MarkHubCollectingSchedule } from '../../../src/contexts/supply/application/commands/surplus/MarkHubCollectingSchedule.js';
import { ResetSourcesCollectedFlag } from '../../../src/contexts/supply/application/commands/surplus/ResetSourcesCollectedFlag.js';
import { ProcessHubCollection } from '../../../src/contexts/supply/application/commands/surplus/ProcessHubCollection.js';
import { RunHubSurplusCycle } from '../../../src/contexts/supply/application/commands/surplus/RunHubSurplusCycle.js';
import { EmptyHubGoods } from '../../../src/contexts/supply/application/commands/surplus/EmptyHubGoods.js';
import { createBuildingInstanceId } from '../../../src/shared/building-identity/index.js';
import { ProduceResource } from '../../../src/contexts/supply/application/commands/harvest/ProduceResource.js';
import { QuoteHubTransfer } from '../../../src/contexts/supply/application/queries/QuoteHubTransfer.js';
import { PriceBook } from '../../../src/contexts/supply/application/services/PriceBook.js';
import { openingUnitCost, priceFromCost, unitPriceOf } from '../../../src/shared/resource-catalog/ValueChainCatalog.js';
import { referencePriceBook } from '../../helpers/referencePriceBook.js';

class InMemoryRepository {
  constructor(buildings) {
    this.raw = new Map(buildings.map((b) => [b.id, { flags: {}, roadCount: 1, worker: 2, workerNeed: 2, ...b }]));
  }

  #snapshot(b) {
    return createSupplyBuildingSnapshot({ ...b, stocks: createSupplyStock(b.stocks ?? {}), maxStock: getMaxStockForBuilding(b.type) });
  }

  async findById(id) {
    const b = this.raw.get(id);
    return b ? this.#snapshot(b) : null;
  }

  async findSupplyView(id) {
    const b = this.raw.get(id);
    return b && { id, collectedByHub: b.flags.collectedByHub === true, isCollecting: b.flags.isCollecting === true };
  }

  async findByResourceRole(role, categories) {
    return [...this.raw.values()].filter((b) => hasResourceRole(b.type, role, categories)).map((b) => this.#snapshot(b));
  }

  async saveStocks(id, stocks) {
    this.raw.get(id).stocks = { ...createSupplyStock(stocks) };
  }

  async saveSupplyFlags(id, flags) {
    const b = this.raw.get(id);
    b.flags = { ...b.flags, ...flags };
  }

  async updateBuildingFields(id, fields) {
    Object.assign(this.raw.get(id), fields);
  }

  async saveHubLastCollection(id, lastCollection) {
    this.raw.get(id).lastCollection = lastCollection;
  }

  async recordSourceSaleToHub() {}

  async resetSourceSalesForYear() {}
}

function cycleOver(repo) {
  const process = new ProcessHubCollection(
    repo,
    new CollectResourceToHub(repo, new HubServing(repo), { priceBook: referencePriceBook, purchasingPower: async () => Infinity }),
    new SetHubCollectingFlag(repo),
    new MarkSourceCollectedByHub(repo)
  );
  return new RunHubSurplusCycle(repo, new MarkHubCollectingSchedule(repo), new ResetSourcesCollectedFlag(repo), process);
}

const period = { turn: 1, year: 1, monthIndex: 6 };
const potPrice = unitPriceOf('Warehouse', 'pot');

/** The emptying of the hubs, the sales between them kept in `sales`. */
const emptyingOver = (repo, { sales, purchasingPower = async () => Infinity }) =>
  new EmptyHubGoods(repo, new HubServing(repo), { priceBook: referencePriceBook, purchasingPower, recordHubSale: async (sale) => { sales.push(sale); } });

const ids = (...names) => Object.fromEntries(names.map((name) => [name, createBuildingInstanceId()]));

/** What each recipe drew from a hub and so bought (see ProduceResource's recordInputPurchase). */
const purchases = [];

describe('Supply — goods warehouse', () => {
  test('collects the goods of producers in range all year, while the windmill waits for its own month', async () => {
    const id = ids('wh', 'near', 'far', 'mill', 'farm');
    const repo = new InMemoryRepository([
      { id: id.wh, type: 'Warehouse', x: 0, y: 0, stocks: {} },
      { id: id.near, type: 'Lumberjack', x: 5, y: 0, stocks: { wood: 10 } },
      { id: id.far, type: 'Lumberjack', x: 40, y: 0, stocks: { wood: 10 } },
      { id: id.mill, type: 'Windmill-001', x: 20, y: 20, stocks: {} },
      { id: id.farm, type: 'Farm-Wheat', x: 21, y: 20, stocks: { wheat: 50, food: 50 } },
    ]);

    // July: not the windmill's month.
    await cycleOver(repo).execute({ month: 'july', monthIndex: 6, dayInMonth: 5, year: 1, turn: 1 });

    expect(repo.raw.get(id.wh).stocks.wood).toBe(10);
    expect(repo.raw.get(id.near).stocks.wood).toBe(0);
    expect(repo.raw.get(id.far).stocks.wood).toBe(10); // beyond the warehouse's range
    expect(repo.raw.get(id.mill).stocks.wheat ?? 0).toBe(0);
    expect(repo.raw.get(id.farm).stocks.wheat).toBe(50);
    expect(repo.raw.get(id.mill).flags.isCollecting).toBe(false);
  });

  test('a workshop draws its wood from a warehouse in range for its first step, and idles when there is none', async () => {
    const id = ids('wh', 'shop', 'lonely');
    const repo = new InMemoryRepository([
      { id: id.wh, type: 'Warehouse', x: 0, y: 0, stocks: { wood: 25, goods: 25 } },
      { id: id.shop, type: 'Factory-Furniture', x: 3, y: 3, stocks: {} },
      { id: id.lonely, type: 'Factory-Furniture', x: 50, y: 50, stocks: {} },
    ]);
    const produce = new ProduceResource(repo, { hubServing: new HubServing(repo), recordInputPurchase: async (purchase) => { purchases.push(purchase); } });
    const day = (monthIndex) => ({ season: 'spring', month: 'january', monthIndex, year: 1, dayInMonth: 1 });

    purchases.length = 0;
    await produce.execute({ buildingId: id.shop, period: day(0) });
    expect(repo.raw.get(id.wh).stocks.wood).toBe(15);
    // What the workshop drew is bought from the warehouse: the draw is logged as a purchase, never free.
    expect(purchases).toEqual([expect.objectContaining({ buyerId: id.shop, hubId: id.wh, category: 'wood', quantity: 10 })]);

    const made = await produce.execute({ buildingId: id.shop, period: day(1) });
    expect(made.produced).toBe(true);
    expect(repo.raw.get(id.shop).stocks.furniture).toBe(10);

    // Too far from any warehouse: nothing to cut, so nothing moves and nothing is taken.
    await produce.execute({ buildingId: id.lonely, period: day(0) });
    const out = await produce.execute({ buildingId: id.lonely, period: day(1) });
    expect(out.produced).toBe(false);
    expect(repo.raw.get(id.wh).stocks.wood).toBe(15);
  });

  test('a producer with a sale window is only collected inside it', async () => {
    const id = ids('wh', 'pots');
    const repo = new InMemoryRepository([
      { id: id.wh, type: 'Warehouse', x: 0, y: 0, stocks: {} },
      { id: id.pots, type: 'Factory-Pot', x: 4, y: 0, stocks: { pot: 10 } },
    ]);

    // Even month: the workshop's cycle is not complete, its window is closed.
    await cycleOver(repo).execute({ month: 'january', monthIndex: 0, dayInMonth: 5, year: 1 });
    expect(repo.raw.get(id.wh).stocks.pot ?? 0).toBe(0);

    // Odd month: window open, the hub takes it and the producer shows it was collected.
    await cycleOver(repo).execute({ month: 'february', monthIndex: 1, dayInMonth: 5, year: 1 });
    expect(repo.raw.get(id.wh).stocks.pot).toBe(10);
    expect(repo.raw.get(id.pots).flags.collectedByHub).toBe(true);

    // The window closes: the flag goes with it.
    await cycleOver(repo).execute({ month: 'march', monthIndex: 2, dayInMonth: 5, year: 1 });
    expect(repo.raw.get(id.pots).flags.collectedByHub).toBe(false);
  });

  test('an oil press lives off the olives sold in one go: it presses while they last, then stops until more arrive', async () => {
    const id = ids('wh', 'press');
    const repo = new InMemoryRepository([
      { id: id.wh, type: 'Warehouse', x: 0, y: 0, stocks: { olive: 20, goods: 20 } },
      { id: id.press, type: 'Factory-Oil', x: 3, y: 3, stocks: {} },
    ]);
    const produce = new ProduceResource(repo, { hubServing: new HubServing(repo), recordInputPurchase: async (purchase) => { purchases.push(purchase); } });
    const month = (monthIndex) => ({ season: 'spring', month: 'january', monthIndex, year: 1, dayInMonth: 1 });
    const run = async (from, to) => {
      for (let monthIndex = from; monthIndex <= to; monthIndex += 1) {
        await produce.execute({ buildingId: id.press, period: month(monthIndex) });
      }
    };

    await run(0, 3); // two cycles: 10 olives each
    expect(repo.raw.get(id.press).stocks.oil).toBe(20);
    expect(repo.raw.get(id.wh).stocks.olive).toBe(0);

    await run(4, 5); // no olives left: nothing is pressed, nothing is made
    expect(repo.raw.get(id.press).stocks.oil).toBe(20);

    repo.raw.get(id.wh).stocks = { olive: 10, goods: 10 }; // a new harvest is sold
    await run(6, 7);
    expect(repo.raw.get(id.press).stocks.oil).toBe(30);
  });

  describe('storage orders decide where goods go', () => {
    const inOddMonth = { month: 'february', monthIndex: 1, dayInMonth: 5, year: 1 };
    const fetchPots = { pot: { mode: 'fetch', maxPercent: 100 } };
    const orderFor = (mode) => ({ pot: { mode, maxPercent: 100 } });

    test('a producer sells to the hub ordered to "fetch" its goods, not to the nearer one', async () => {
      const id = ids('near', 'far', 'pots');
      const repo = new InMemoryRepository([
        { id: id.near, type: 'Warehouse', x: 0, y: 0, stocks: {} },
        { id: id.far, type: 'Warehouse', x: 16, y: 0, stocks: {}, hubStorageOrders: fetchPots },
        { id: id.pots, type: 'Factory-Pot', x: 5, y: 0, stocks: { pot: 10 } },
      ]);
      await cycleOver(repo).execute(inOddMonth);
      expect(repo.raw.get(id.far).stocks.pot).toBe(10);
      expect(repo.raw.get(id.near).stocks.pot ?? 0).toBe(0);
    });

    test('a hub that refuses a good is not sold it: the goods go to the next hub', async () => {
      const id = ids('near', 'far', 'pots');
      const repo = new InMemoryRepository([
        { id: id.near, type: 'Warehouse', x: 0, y: 0, stocks: {}, hubStorageOrders: orderFor('refuse') },
        { id: id.far, type: 'Warehouse', x: 16, y: 0, stocks: {} },
        { id: id.pots, type: 'Factory-Pot', x: 5, y: 0, stocks: { pot: 10 } },
      ]);
      await cycleOver(repo).execute(inOddMonth);
      expect(repo.raw.get(id.near).stocks.pot ?? 0).toBe(0);
      expect(repo.raw.get(id.far).stocks.pot).toBe(10);
    });

    test('what a nearly full hub cannot take goes to the next hub in the same pass', async () => {
      const id = ids('near', 'far', 'pots');
      const repo = new InMemoryRepository([
        { id: id.near, type: 'Warehouse', x: 0, y: 0, stocks: { goods: 496, wood: 496 } },
        { id: id.far, type: 'Warehouse', x: 16, y: 0, stocks: {} },
        { id: id.pots, type: 'Factory-Pot', x: 5, y: 0, stocks: { pot: 10 } },
      ]);
      await cycleOver(repo).execute(inOddMonth);
      expect(repo.raw.get(id.near).stocks.pot).toBe(4);
      expect(repo.raw.get(id.far).stocks.pot).toBe(6);
    });

    test('a hub ordered to empty a good gives it away a little each tick, with where it came from, and says when it cannot', async () => {
      const id = ids('source', 'target');
      const repo = new InMemoryRepository([
        { id: id.source, type: 'Warehouse', x: 0, y: 0, stocks: { pot: 50, goods: 50 }, lots: { pot: { 'Factory-Pot': 50 } }, hubStorageOrders: orderFor('empty') },
        { id: id.target, type: 'Warehouse', x: 4, y: 0, stocks: {} },
      ]);
      const sales = [];
      const empty = emptyingOver(repo, { sales });

      await empty.execute(period);
      expect(repo.raw.get(id.source).stocks.pot).toBe(30); // one tick's worth: the catalog's emptyRate
      expect(repo.raw.get(id.target).stocks.pot).toBe(20);
      expect(repo.raw.get(id.target).stocks.goods).toBe(20);
      // Where it came from is kept, and so is the hub it came through.
      expect(repo.raw.get(id.target).lots.pot).toEqual({ 'Factory-Pot|Warehouse': 20 });
      expect(repo.raw.get(id.source).hubEmptying).toEqual({ pot: 'moving' });
      // Two companies: what moved was sold, at the warehouse's price.
      expect(sales).toEqual([expect.objectContaining({ sellerId: id.source, buyerId: id.target, category: 'pot', quantity: 20, unitPrice: potPrice })]);

      repo.raw.get(id.target).hubStorageOrders = orderFor('refuse'); // nobody can take it any more
      await empty.execute(period);
      expect(repo.raw.get(id.source).stocks.pot).toBe(30); // nothing lost, nothing moved
      expect(repo.raw.get(id.source).hubEmptying).toEqual({ pot: 'blocked' });
      expect(sales).toHaveLength(1);
    });

    test('a surplus sent by the player is bought as far as the other hub can pay, then waits for its money', async () => {
      const id = ids('source', 'target');
      const repo = new InMemoryRepository([
        { id: id.source, type: 'Warehouse', x: 0, y: 0, stocks: { pot: 50, goods: 50 }, hubTransfers: [{ good: 'pot', toId: id.target, units: 15, state: 'moving' }] },
        { id: id.target, type: 'Warehouse', x: 4, y: 0, stocks: {} },
      ]);
      const sales = [];
      // Enough for five units, and what is bought is no longer there to spend.
      const purchasingPower = async () => Math.max(0, potPrice * 5.5 - sales.reduce((sum, sale) => sum + sale.quantity * sale.unitPrice, 0));
      const empty = emptyingOver(repo, { sales, purchasingPower });

      await empty.execute(period);
      expect(repo.raw.get(id.target).stocks.pot).toBe(5);
      expect(repo.raw.get(id.source).hubTransfers).toEqual([{ good: 'pot', toId: id.target, units: 10, state: 'moving' }]);

      await empty.execute(period);
      expect(repo.raw.get(id.target).stocks.pot).toBe(5);
      expect(repo.raw.get(id.source).hubTransfers).toEqual([{ good: 'pot', toId: id.target, units: 10, state: 'unpaid' }]);
    });

    test('the forecast of a transfer tells what each company pays or earns, and the price the buyer will sell at', async () => {
      const id = ids('source', 'target');
      const repo = new InMemoryRepository([
        { id: id.source, type: 'Warehouse', x: 0, y: 0, stocks: { pot: 50, goods: 50 } },
        { id: id.target, type: 'Warehouse', x: 4, y: 0, stocks: {} },
      ]);
      // The buyer has paid 10 units 3 € so far; the seller's pots cost it the opening cost.
      const priceBook = new PriceBook({
        sumInflowCosts: async ({ toKey }) => (toKey === 18 ? [{ buyerId: id.target, category: 'pot', stage: 'hub', quantity: 10, amount: 30 }] : []),
        loadProducerCosting: async () => ({}),
        loadScarcity: async () => new Map(),
      });
      const quote = await new QuoteHubTransfer(repo, { priceBook, purchasingPower: async () => 100, cashOf: async () => 80 })
        .execute({ hubId: id.source, move: { good: 'pot', units: 30, hubs: [{ id: id.target }] }, period });

      const cost = openingUnitCost('hub', 'pot');
      const { seller, buyers, affordable } = quote.forecast([{ toId: id.target, units: 10 }]);
      expect(seller.revenue).toBeCloseTo(potPrice * 10, 2);
      expect(seller.gain).toBeCloseTo((potPrice - cost) * 10, 2);
      expect(buyers[id.target].cashAfter).toBeCloseTo(80 - potPrice * 10, 2);
      expect(buyers[id.target].priceBefore).toBeCloseTo(priceFromCost('hub', 3), 2);
      expect(buyers[id.target].priceAfter).toBeCloseTo(priceFromCost('hub', (3 + potPrice) / 2), 2);
      expect(affordable).toBe(true);
      expect(quote.forecast([{ toId: id.target, units: 30 }]).affordable).toBe(false);
    });
  });
});
