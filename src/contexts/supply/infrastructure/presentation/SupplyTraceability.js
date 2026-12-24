import {
  getAnnualSupplyEntry,
  getResourceRoles,
  getResourceStockShape,
  getSuppliedCategories,
  hasQuantityConsumer,
  isRoadNeedMet,
} from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { isOperational } from '../../domain/policies/OperationalGatePolicy.js';
import { getBuildingDefinition } from '../../../../shared/building-catalog/buildingCatalog.js';

/**
 * The game turn a time context stands for: the time info the game builds carries the
 * day count as `days`, which is what the accounting journal calls the turn.
 * @param {{ turn?: number, days?: number }} timeInfo
 * @returns {number}
 */
const turnOf = (timeInfo) => timeInfo.turn ?? timeInfo.days ?? 0;

/**
 * Side-effect adapter — records supply chain movements in the traceability log.
 */
export class SupplyTraceability {
  /**
   * @param {object} deps
   * @param {import('../dexie/DexieSupplyTraceabilityRepository.js').DexieSupplyTraceabilityRepository} deps.supplyTraceabilityRepository
   * @param {import('../../application/ports/SupplyBuildingRepository.js').SupplyBuildingRepository} deps.supplyBuildingRepository
   */
  constructor({ supplyTraceabilityRepository, supplyBuildingRepository, priceBook }) {
    if (!priceBook) throw new Error('[supply] the traceability needs the price book: it logs every transfer at its seller\'s price');
    this.traceabilityRepository = supplyTraceabilityRepository;
    this.supplyBuildingRepository = supplyBuildingRepository;
    this.priceBook = priceBook;
  }

  /**
   * What the last `chain_state` / `population_state` row of each building says, and for which month: `${kind}|${buildingId}|${category}` → `{ month, value }`.
   * The readers (SupplyTraceabilityPresenter, SupplyTraceabilityPanel) keep, for a month, the LAST row of each building: a row that repeats the one before
   * it in the same month changes nothing they show, so it is not written (it was one row per building per day, ~3 000 rows a month for a 100-building town).
   */
  #lastState = new Map();
  #lastStateTurn = -Infinity;

  /**
   * Whether this state is worth a row: the first of its month for that building, or a value that differs from the last one written.
   * A turn that goes back (a new game in the same session) starts the memory again: the rows it remembers are gone.
   * @param {number} turn
   * @param {string} kind
   * @param {string} buildingId
   * @param {string} category
   * @param {{ year?: number, monthIndex?: number }} timeInfo
   * @param {number} value
   * @returns {boolean}
   */
  #stateChanged(turn, kind, buildingId, category, timeInfo, value) {
    if (turn < this.#lastStateTurn) this.#lastState.clear();
    this.#lastStateTurn = turn;
    const key = `${kind}|${buildingId}|${category}`;
    const month = `${timeInfo.year || 0}-${timeInfo.monthIndex || 0}`;
    const last = this.#lastState.get(key);
    if (last && last.month === month && last.value === value) return false;
    this.#lastState.set(key, { month, value });
    return true;
  }

  /**
   * @param {object} timeInfo
   * @param {string} distributorId
   * @param {object[]} transfers
   */
  async recordHubToDistributorTransfers(timeInfo, distributorId, transfers = []) {
    if (transfers.length === 0) return;

    const distributorData = await this.supplyBuildingRepository.findRowById(distributorId);
    if (!distributorData) return;
    await this.priceBook.ensure(timeInfo);

    for (const transfer of transfers) {
      const hubData = await this.supplyBuildingRepository.findRowById(transfer.hubId);
      if (!hubData) continue;
      if (!Number.isFinite(transfer.unitPrice)) throw new Error(`[supply] the transfer of ${transfer.category} from ${transfer.hubId} to ${distributorId} carries no unit price`);

      await this.traceabilityRepository.recordSourceToDistributor(
        turnOf(timeInfo),
        timeInfo.monthIndex || 0,
        timeInfo.year || 0,
        {
          id: transfer.hubId,
          x: hubData.x,
          y: hubData.y,
          type: hubData.type,
        },
        {
          id: distributorId,
          x: distributorData.x,
          y: distributorData.y,
          type: distributorData.type,
        },
        transfer.category,
        transfer.amount,
        transfer.unitPrice
      );
    }
  }

  /**
   * @param {object} timeInfo
   * @param {string} distributorId
   * @param {object[]} transfers
   */
  async recordSourceToDistributorTransfers(timeInfo, distributorId, transfers = []) {
    if (transfers.length === 0) return;

    const distributorData = await this.supplyBuildingRepository.findRowById(distributorId);
    if (!distributorData) return;
    await this.priceBook.ensure(timeInfo);

    for (const transfer of transfers) {
      const sourceData = await this.supplyBuildingRepository.findRowById(transfer.sourceId);
      if (!sourceData) continue;

      await this.traceabilityRepository.recordSourceToDistributor(
        turnOf(timeInfo),
        timeInfo.monthIndex || 0,
        timeInfo.year || 0,
        {
          id: transfer.sourceId,
          x: sourceData.x,
          y: sourceData.y,
          type: sourceData.type,
        },
        {
          id: distributorId,
          x: distributorData.x,
          y: distributorData.y,
          type: distributorData.type,
        },
        transfer.category,
        transfer.amount,
        this.priceBook.sellingPrice(sourceData, transfer.category, timeInfo)
      );
    }
  }

  /**
   * @param {object} timeInfo
   * @param {string} distributorId
   * @param {object[]} transfers
   */
  async recordDistributorToConsumerTransfers(timeInfo, distributorId, transfers = []) {
    if (transfers.length === 0) return;

    const distributorData = await this.supplyBuildingRepository.findRowById(distributorId);
    if (!distributorData) return;
    await this.priceBook.ensure(timeInfo);

    // A service rides the same chain as a good (a tank's water), so it is
    // logged like one — from the building that distributes it, which is not always a market.
    for (const transfer of transfers) {
      const houseData = await this.supplyBuildingRepository.findRowById(transfer.houseId);
      if (!houseData) continue;

      await this.traceabilityRepository.recordDistributorToConsumer(
        turnOf(timeInfo),
        timeInfo.monthIndex || 0,
        timeInfo.year || 0,
        {
          id: distributorId,
          x: distributorData.x,
          y: distributorData.y,
          type: distributorData.type,
        },
        {
          id: transfer.houseId,
          x: houseData.x,
          y: houseData.y,
          type: houseData.type,
        },
        transfer.category,
        transfer.amount,
        // A good is traced at the price its house paid for that unit; a service (a flag, nothing to pay on the spot) at its seller's price.
        transfer.unitPrice ?? this.priceBook.sellingPrice(distributorData, transfer.category, timeInfo)
      );
    }
  }

  /**
   * @param {object} timeInfo
   * @param {object[]} consumptions
   */
  async recordHouseConsumptions(timeInfo, consumptions = [], needTotalKey = null) {
    if (consumptions.length === 0) return;
    const totalKey = needTotalKey ?? getResourceStockShape().totalKey;

    for (const entry of consumptions) {
      if (!(entry.taken > 0)) continue;

      const houseData = await this.supplyBuildingRepository.findRowById(entry.houseId);
      if (!houseData) continue;

      const houseRef = {
        id: entry.houseId,
        x: houseData.x,
        y: houseData.y,
        type: houseData.type,
      };

      await this.traceabilityRepository.recordHouseConsumption(
        turnOf(timeInfo),
        timeInfo.monthIndex,
        timeInfo.year || 0,
        houseRef,
        totalKey,
        entry.taken,
        entry.pop
      );
    }
  }

  /**
   * Logs whether each building of the harvest chain — the annual producers
   * (farms) and the hubs that buy from them — can work on this monthly tick.
   * This is the state the supply panel shows per month, faithful to the
   * game: a building deleted later still shows as it was.
   * @param {object} timeInfo
   */
  async recordChainStates(timeInfo) {
    const [producers, hubs] = await Promise.all([
      this.supplyBuildingRepository.findByResourceRole('producer'),
      this.supplyBuildingRepository.findByResourceRole('hub'),
    ]);
    const suppliedGoods = new Set(getSuppliedCategories());
    const chain = [
      ...producers.map((building) => ({ building, category: getAnnualSupplyEntry(building.type)?.categories[0] })),
      // Only the hubs of the diet's goods belong to this harvest chain (a goods warehouse does not).
      ...hubs.map((building) => ({
        building,
        category: getResourceRoles(building.type).find((entry) => entry.role === 'hub')?.categories.find((good) => suppliedGoods.has(good)),
      })),
    ].filter(({ category }) => category);

    for (const { building, category } of chain) {
      const operational = isOperational({
        type: building.type,
        roadCount: building.roadCount,
        worker: building.worker,
        workerNeed: building.workerNeed,
      })
        ? 1
        : 0;
      if (!this.#stateChanged(turnOf(timeInfo), 'chain', building.id, category, timeInfo, operational)) continue;
      await this.traceabilityRepository.recordChainState(
        turnOf(timeInfo),
        timeInfo.monthIndex || 0,
        timeInfo.year || 0,
        { id: building.id, x: building.x, y: building.y, type: building.type },
        category,
        operational
      );
    }
  }

  /**
   * Logs the inhabitants of every house on this monthly tick, so the panel
   * shows the population each past month really had (not today's).
   * @param {object} timeInfo
   */
  async recordPopulationStates(timeInfo) {
    const consumers = await this.supplyBuildingRepository.findByResourceRole('consumer');
    const { totalKey } = getResourceStockShape();

    for (const building of consumers) {
      if (!hasQuantityConsumer(building.type)) continue;
      const population = Number.isFinite(building.pop) ? Math.max(0, Math.floor(building.pop)) : 0;
      if (!this.#stateChanged(turnOf(timeInfo), 'population', building.id, totalKey, timeInfo, population)) continue;
      await this.traceabilityRepository.recordPopulationState(
        turnOf(timeInfo),
        timeInfo.monthIndex || 0,
        timeInfo.year || 0,
        { id: building.id, x: building.x, y: building.y, type: building.type },
        totalKey,
        population
      );
    }
  }

  /**
   * Records every source→hub transfer for ALL categories (not just food).
   * Called each tick, alongside recordHarvestSales.
   * @param {object} timeInfo
   * @param {Array<{ hubId?: string, collected?: boolean, transfers?: Array<{ sourceId: string, category: string, amount: number }> }>} allHubResults
   */
  async recordHubCollections(timeInfo, allHubResults = []) {
    const turn = turnOf(timeInfo);
    const month = timeInfo.monthIndex || 0;
    const year = timeInfo.year || 0;
    await this.priceBook.ensure(timeInfo);

    for (const hubResult of allHubResults) {
      if (!hubResult?.transfers?.length) continue;
      const hubData = await this.supplyBuildingRepository.findRowById(hubResult.hubId);
      if (!hubData) continue;

      for (const transfer of hubResult.transfers) {
        const sourceData = await this.supplyBuildingRepository.findRowById(transfer.sourceId);
        if (!sourceData) continue;

        await this.traceabilityRepository.recordSourceToHub(
          turn,
          month,
          year,
          { id: transfer.sourceId, x: sourceData.x, y: sourceData.y, type: sourceData.type },
          { id: hubResult.hubId, x: hubData.x, y: hubData.y, type: hubData.type },
          transfer.category,
          transfer.amount,
          this.priceBook.sellingPrice(sourceData, transfer.category, timeInfo)
        );
      }
    }
  }

  /**
   * Logs each harvest a hub bought from a producer, on the turn of the sale —
   * and, for every annual producer no hub bought from on a collection turn,
   * why not. The cause is what a player can act on: no road, nothing
   * harvested (unstaffed during the season), a hub with no room left, or a
   * hub that cannot work.
   * @param {object} timeInfo
   * @param {Array<{ hubId?: string, collected?: boolean, reason?: string, transfers?: Array<{ sourceId: string, category: string, amount: number }> }>} hubResults
   */
  async recordHarvestSales(timeInfo, allHubResults = []) {
    // The harvest chain is the diet's: what another hub (a goods warehouse) collects is not a harvest sale.
    const suppliedGoods = new Set(getSuppliedCategories());
    const hubResults = [];
    for (const hubResult of allHubResults) {
      const hubRow = await this.supplyBuildingRepository.findRowById(hubResult?.hubId);
      const stores = getResourceRoles(hubRow?.type).find((entry) => entry.role === 'hub')?.categories ?? [];
      if (stores.some((good) => suppliedGoods.has(good))) hubResults.push(hubResult);
    }
    if (hubResults.length === 0) return;
    const turn = turnOf(timeInfo);
    const month = timeInfo.monthIndex || 0;
    const year = timeInfo.year || 0;
    const soldIds = new Set();

    for (const hubResult of hubResults) {
      if (!hubResult?.transfers?.length) continue;
      for (const transfer of hubResult.transfers) {
        soldIds.add(transfer.sourceId);
      }
    }

    const anyCollected = hubResults.some((hubResult) => hubResult.collected);
    const hubCause = anyCollected
      ? 'hub_full'
      : hubResults.some((hubResult) => hubResult.reason === 'hub_not_operational')
        ? 'hub_idle'
        : hubResults.some((hubResult) => hubResult.reason === 'hub_full')
          ? 'hub_full'
          : hubResults.some((hubResult) => hubResult.reason === 'no_budget')
            ? 'hub_no_money'
            : 'unknown';

    const producers = await this.supplyBuildingRepository.findByResourceRole('producer');
    for (const building of producers) {
      const entry = getAnnualSupplyEntry(building.type);
      if (!entry || soldIds.has(building.id)) continue;

      const category = entry.categories[0];
      const cause =
        !isRoadNeedMet(building.type, building.roadCount)
          ? 'no_road'
          : (building.stocks?.[category] ?? 0) <= 0
            ? 'no_workers'
            : hubCause;
      await this.traceabilityRepository.recordSaleMissed(
        turn,
        month,
        year,
        { id: building.id, x: building.x, y: building.y, type: building.type },
        category,
        cause
      );
    }
  }

  /**
   * A building was placed or demolished.
   * @param {object} timeInfo
   * @param {'placed' | 'demolished'} event
   * @param {{ id?: string | null, type: string, x?: number, y?: number }} building
   */
  async recordBuildingEvent(timeInfo, event, building) {
    await this.traceabilityRepository.recordGameEvent(
      turnOf(timeInfo),
      timeInfo.monthIndex || 0,
      timeInfo.year || 0,
      `building_${event}`,
      { id: building.id ?? null, x: building.x, y: building.y, type: building.type },
      1,
      // What it was, by the catalog's own category: a tree and a house are not the same loss
      { category: getBuildingDefinition(building.type)?.construction?.category ?? null }
    );
  }

  /**
   * Houses that went up or down a level.
   * @param {object} timeInfo
   * @param {Array<{ houseId: string, previousType?: string, targetType?: string, previousLevel?: number, targetLevel?: number, previousPop?: number, targetPop?: number, reason?: string }>} changes
   */
  async recordHouseChanges(timeInfo, changes = []) {
    for (const change of changes) {
      const row = await this.supplyBuildingRepository.findRowById(change.houseId);
      const rose =
        Number.isFinite(change.previousLevel) && Number.isFinite(change.targetLevel)
          ? change.targetLevel > change.previousLevel
          : null;
      await this.traceabilityRepository.recordGameEvent(
        turnOf(timeInfo),
        timeInfo.monthIndex || 0,
        timeInfo.year || 0,
        rose === null ? 'house_type_changed' : rose ? 'house_level_up' : 'house_level_down',
        { id: change.houseId, x: row?.x, y: row?.y, type: row?.type ?? change.targetType },
        change.targetPop ?? 0,
        {
          previousLevel: change.previousLevel,
          targetLevel: change.targetLevel,
          previousType: change.previousType,
          targetType: change.targetType,
          previousPop: change.previousPop,
          targetPop: change.targetPop,
          reason: change.reason,
          unmetRequirements: change.unmetRequirements ?? null,
        }
      );
    }
  }

  /**
   * A completed export sale to a partner city, by the hub whose stock supplied it. `netRevenue` is this
   * hub's own share (after customs, already split across hubs when more than one filled the order) — it is
   * what `sumGoodsFlowsByPair` reads to credit the hub exactly like any other seller in the chain.
   * @param {{ turn: number, monthIndex: number, year: number, cityId: string, hubId: string, hubX: number, hubY: number, hubType: string, good: string, dealGood: string, quantity: number, unitPrice: number, saleRatio: number, grossRevenue: number, netRevenue: number, customsCollected: number, customsRate: number }} params
   */
  async recordMerchantSale({ turn, monthIndex, year, cityId, hubId, hubX, hubY, hubType, good, dealGood, quantity, unitPrice, saleRatio, grossRevenue, netRevenue, customsCollected, customsRate }) {
    if (!hubId) throw new Error('[traceability] a merchant sale names no hub');
    await this.traceabilityRepository.addTransaction(
      turn,
      monthIndex,
      year,
      'merchant_sale',
      { id: hubId, x: hubX, y: hubY, type: hubType },
      { id: cityId, x: null, y: null, type: 'city' },
      dealGood,
      quantity,
      unitPrice,
      { cityId, good, saleRatio, grossRevenue, netRevenue, customsCollected, customsRate }
    );
  }

  /**
   * A recipe's input drawn from a hub: the hub sells it to the building at its price (the value chain's), logged like
   * any other sale of the chain so the month's settlement credits the hub and charges the building.
   * @param {{ period: object, buyerId: string, hubId: string, category: string, quantity: number }} purchase
   */
  async recordInputPurchase({ period, buyerId, hubId, category, quantity }) {
    const hub = await this.supplyBuildingRepository.findRowById(hubId);
    const buyer = await this.supplyBuildingRepository.findRowById(buyerId);
    if (!hub || !buyer) throw new Error(`[traceability] an input purchase names ${!hub ? `an unknown warehouse ${hubId}` : `an unknown building ${buyerId}`}`);
    await this.priceBook.ensure(period);
    await this.traceabilityRepository.recordHubToBuilding(
      turnOf(period),
      period.monthIndex || 0,
      period.year || 0,
      { id: hub.id, x: hub.x, y: hub.y, type: hub.type },
      { id: buyer.id, x: buyer.x, y: buyer.y, type: buyer.type },
      category,
      quantity,
      this.priceBook.sellingPrice(hub, category, period)
    );
  }

  /**
   * What a hub sold to another hub, at the average price of the units that went (they differ in freshness), logged like any other sale of the chain: the month's
   * settlement credits the seller and charges the buyer.
   * @param {{ period: object, sellerId: string, buyerId: string, category: string, quantity: number, unitPrice: number }} sale
   */
  async recordHubSale({ period, sellerId, buyerId, category, quantity, unitPrice }) {
    const seller = await this.supplyBuildingRepository.findRowById(sellerId);
    const buyer = await this.supplyBuildingRepository.findRowById(buyerId);
    if (!seller || !buyer) throw new Error(`[traceability] a sale between hubs names an unknown hub ${!seller ? sellerId : buyerId}`);
    await this.traceabilityRepository.recordHubToHub(
      turnOf(period),
      period.monthIndex,
      period.year,
      { id: seller.id, x: seller.x, y: seller.y, type: seller.type },
      { id: buyer.id, x: buyer.x, y: buyer.y, type: buyer.type },
      category,
      quantity,
      unitPrice
    );
  }

  /**
   * What the merchants sold to a warehouse when a city delivered an import: a sale from the importing house to the hub,
   * at the price the merchants set (the cost of the import plus their margin) — not at the value chain's ladder price —
   * so the month's settlement credits the house and charges the warehouse exactly that.
   * @param {{ turn: number, monthIndex: number, year: number, houseId: string, hubId: string, good: string, quantity: number, unitPrice: number }} params
   */
  async recordImportDelivery({ turn, monthIndex, year, houseId, hubId, good, quantity, unitPrice }) {
    const house = await this.supplyBuildingRepository.findRowById(houseId);
    const hub = await this.supplyBuildingRepository.findRowById(hubId);
    if (!house || !hub) throw new Error(`[traceability] an import delivery names ${!house ? `an unknown house ${houseId}` : `an unknown warehouse ${hubId}`}`);
    await this.traceabilityRepository.recordSourceToHub(
      turn,
      monthIndex,
      year,
      { id: house.id, x: house.x, y: house.y, type: house.type },
      { id: hub.id, x: hub.x, y: hub.y, type: hub.type },
      good,
      quantity,
      unitPrice
    );
  }

  /**
   * A stock that outlived its shelf life (see StockAgingPolicy.js) and was thrown away.
   * @param {{ period: object, building: { id: string, type: string, x?: number, y?: number }, category: string, quantity: number }} loss
   */
  async recordSpoilage({ period, building, category, quantity }) {
    await this.traceabilityRepository.recordGameEvent(
      turnOf(period),
      period.monthIndex || 0,
      period.year || 0,
      'goods_spoiled',
      { id: building.id, x: building.x, y: building.y, type: building.type },
      quantity,
      { good: category }
    );
  }

  /**
   * Inhabitants lost to famine this month.
   * @param {object} timeInfo
   * @param {number} deaths
   */
  async recordFamineDeaths(timeInfo, deaths) {
    if (!(deaths > 0)) return;
    await this.traceabilityRepository.recordGameEvent(
      turnOf(timeInfo),
      timeInfo.monthIndex || 0,
      timeInfo.year || 0,
      'famine_deaths',
      null,
      deaths
    );
  }

  /** All merchant_sale rows for a city partner, newest first. */
  async getMerchantSalesForCity(cityId) {
    return this.traceabilityRepository.getMerchantSalesForCity(cityId);
  }
}
