import { requireActiveHamletId } from '../core/persistence/hamlet/hamletSession.js';
import { DexieSupplyBuildingRepository } from '../contexts/supply/infrastructure/dexie/DexieSupplyBuildingRepository.js';
import { GetClientPriorityBoardForBuilding } from '../contexts/supply/application/queries/GetClientPriorityBoardForBuilding.js';
import { EmptyHubGoods } from '../contexts/supply/application/commands/surplus/EmptyHubGoods.js';
import { GiveUpDeals } from '../contexts/supply/application/commands/surplus/GiveUpDeals.js';
import { DescribeHubMoves } from '../contexts/supply/application/queries/DescribeHubMoves.js';
import { QuoteHubTransfer } from '../contexts/supply/application/queries/QuoteHubTransfer.js';
import { MarkFailedSales } from '../contexts/supply/application/commands/surplus/MarkFailedSales.js';
import { HubServing } from '../contexts/supply/application/services/HubServing.js';
import { TransferHubToHub } from '../contexts/supply/application/commands/procurement/TransferHubToHub.js';
import { DistributeResourceToConsumers } from '../contexts/supply/application/commands/distribution/DistributeResourceToConsumers.js';
import { CollectResourceToHub } from '../contexts/supply/application/commands/surplus/CollectResourceToHub.js';
import { UpdateConsumerDistributorReach } from '../contexts/supply/application/commands/distribution/UpdateConsumerDistributorReach.js';
import { UpdateDistributorHubLink } from '../contexts/supply/application/commands/procurement/UpdateDistributorHubLink.js';
import { RebalanceHubAllocations } from '../contexts/supply/application/commands/links/RebalanceHubAllocations.js';
import { AssignDistributorToHub } from '../contexts/supply/application/commands/links/AssignDistributorToHub.js';
import { DetachDistributorFromHub } from '../contexts/supply/application/commands/links/DetachDistributorFromHub.js';
import { CascadeDestroyHubDistributors } from '../contexts/supply/application/commands/links/CascadeDestroyHubDistributors.js';
import { MarkHubCollectingSchedule } from '../contexts/supply/application/commands/surplus/MarkHubCollectingSchedule.js';
import { ResetSourcesCollectedFlag } from '../contexts/supply/application/commands/surplus/ResetSourcesCollectedFlag.js';
import { SetHubCollectingFlag } from '../contexts/supply/application/commands/surplus/SetHubCollectingFlag.js';
import { MarkSourceCollectedByHub } from '../contexts/supply/application/commands/surplus/MarkSourceCollectedByHub.js';
import { ProduceResource } from '../contexts/supply/application/commands/harvest/ProduceResource.js';
import { FeedHouses } from '../contexts/supply/application/commands/FeedHouses.js';
import { ConsumeResource } from '../contexts/supply/application/commands/consumption/ConsumeResource.js';
import { RunResourceCommandForRole } from '../contexts/supply/application/commands/RunResourceCommandForRole.js';
import { ProcessHubCollection } from '../contexts/supply/application/commands/surplus/ProcessHubCollection.js';
import { RunHubSurplusCycle } from '../contexts/supply/application/commands/surplus/RunHubSurplusCycle.js';
import { RunCityResourceCycle } from '../contexts/supply/application/commands/procurement/RunCityResourceCycle.js';
import { RunMonthlyResourceCycle } from '../contexts/supply/application/workflows/RunMonthlyResourceCycle.js';
import { DexieSupplyTraceabilityRepository } from '../contexts/supply/infrastructure/dexie/DexieSupplyTraceabilityRepository.js';
import { TRADE_CATALOG } from '../shared/trade-catalog/TradeCatalog.js';
import { lotOrigin } from '../contexts/supply/domain/policies/HubLotsPolicy.js';
import { roundToCentime } from '../shared/money/roundToCentime.js';
import { DiscardMerchantDeals } from '../contexts/supply/application/commands/surplus/DiscardMerchantDeals.js';
import { getWorldCityById } from '../contexts/geography/domain/catalogs/WorldCityCatalog.js';
import { resolveGetTimeInfo } from './gameTimeBridge.js';
import { syncRemovedBuilding } from './parcelsOps.js';
import { SiteMaterials } from '../contexts/supply/application/services/SiteMaterials.js';
import { instanceIdFromHouseRow } from '../shared/building-identity/index.js';
import { getNaturalSources, getQuantityConsumerEntries, getSuppliedCategories, getTotalKeyForCategory } from '../shared/building-catalog/resourceRoleQueries.js';
import { YearClimate } from '../contexts/supply/application/services/YearClimate.js';
import { cropHarvestFactor } from '../shared/climate/ClimatePolicy.js';
import { ClimateRepository } from '../contexts/supply/infrastructure/dexie/ClimateRepository.js';
import { coverOf, scarcityFactorOf } from '../contexts/supply/domain/policies/ScarcityPolicy.js';
import { SCARCE_NEEDS } from '../shared/resource-catalog/ScarcityCatalog.js';
import { monthsToHarvestAt } from './harvestTiming.js';
import { depositKindsOf } from '../shared/building-catalog/depositQueries.js';
import { listClientTypes } from '../shared/building-catalog/clientQueries.js';
import { findNaturalSourcesInRange, isWithinRange } from '../contexts/supply/domain/policies/ResourceRangePolicy.js';
import { SupplyTraceability } from '../contexts/supply/infrastructure/presentation/SupplyTraceability.js';
import { GetBuildingSupplyView } from '../contexts/supply/application/queries/GetBuildingSupplyView.js';
import { DescribeActivitySupplyAccess } from '../contexts/supply/application/queries/DescribeActivitySupplyAccess.js';
import { DescribeFoodAtHand } from '../contexts/supply/application/queries/DescribeFoodAtHand.js';
import { DescribeFoodForecast } from '../contexts/supply/application/queries/DescribeFoodForecast.js';
import { DescribeSupplyBalance } from '../contexts/supply/application/queries/DescribeSupplyBalance.js';
import { purchasesOfDeliveries } from '../contexts/supply/domain/policies/DeliveryPurchasePolicy.js';
import { getSessionGameTime } from './sessionRuntime.js';
import { mealsOfHouses } from '../shared/population/HouseMealPolicy.js';
import { MONTHS_PER_YEAR, SEASON_IDS } from '../shared/time/TimeCalendar.js';
import { isLoseMode } from '../config/loseMode.js';
import { TimeManager } from '../shared/time/TimeManager.js';
import { getOrCreateCitizenRegistry } from './citizenRegistry.js';
import { getOrCreateEmploymentContext } from './createEmploymentContext.js';
import { DescribeShelfLife } from '../contexts/supply/application/queries/DescribeShelfLife.js';
import { ListSupplyMapBuildings } from '../contexts/supply/application/queries/ListSupplyMapBuildings.js';
import { ListHubSupplyViews } from '../contexts/supply/application/queries/ListHubSupplyViews.js';
import { ListSupplyStockSnapshots } from '../contexts/supply/application/queries/ListSupplyStockSnapshots.js';
import { GetHubStorageInfoView } from '../contexts/supply/application/queries/GetHubStorageInfoView.js';
import {
  adjustHubStoragePercent,
  cycleHubStorageMode,
  hubOrdersOf,
} from '../contexts/supply/domain/policies/HubStorageOrdersPolicy.js';
import { getCategoriesForRole } from '../contexts/supply/domain/policies/ResourceRolePolicy.js';
import { DescribeResidentBasket } from '../contexts/supply/application/queries/DescribeResidentBasket.js';
import { PriceBook } from '../contexts/supply/application/services/PriceBook.js';
import { purchasingPower } from '../contexts/supply/domain/policies/SupplierCreditPolicy.js';
import { SUPPLIER_CREDIT_MONTHS_BY_STAGE, stageOfBuildingType } from '../shared/resource-catalog/ValueChainCatalog.js';
import { getGoodCategories, getResourceBaseValue, getServiceCategories } from '../shared/resource-catalog/ResourceCategoryCatalog.js';
import { getSharedEventBus } from './sharedEventBus.js';
import {
  hasResourceRole,
  getPlacementRequirements,
  getAllCategoriesForRole,
  getMaxStockForBuilding,
  listRoleEntries,
} from '../contexts/supply/domain/policies/ResourceRolePolicy.js';

/**
 * Composition root — Supply bounded context. No good is named anywhere: the
 * category lists below are derived from the catalog's `resourceRoles`, and
 * every class (RunMonthlyResourceCycle, RunHubSurplusCycle, ...) is
 * resource-agnostic and only takes the resulting category list as config. Once-per-period locking and hub-link storage
 * field names are no longer wired here at all — each command self-resolves
 * them from the building's own catalog facts (`periodLock`/`hubLink` — see
 * docs/period-lock-catalog-refactor.md in the supply context).
 *
 * @param {object} [deps]
 * @param {import('../contexts/supply/application/ports/SupplyBuildingRepository.js').SupplyBuildingRepository} [deps.supplyBuildingRepository]
 * @param {import('../contexts/supply/infrastructure/dexie/DexieSupplyTraceabilityRepository.js').DexieSupplyTraceabilityRepository} [deps.supplyTraceabilityRepository]
 * @param {(turn: number) => object} [deps.getTimeInfo]
 * @param {{ order: Function }} [deps.serviceQueue] the order houses are served in by a service building whose capacity cannot reach them all
 *   (see serviceQueuePort.js): needed by the game, which has such services; asked without it, the distribution throws.
 */
export function createSupplyContext({
  supplyBuildingRepository,
  supplyTraceabilityRepository,
  getTimeInfo: getTimeInfoDep,
  consumerMoney,
  serviceQueue = null,
} = {}) {
  if (!consumerMoney) throw new Error('[supply] createSupplyContext needs consumerMoney: the consumers\' accounts (fundsOf, recordPurchases)');
  const getTimeInfo = getTimeInfoDep ?? resolveGetTimeInfo();
  // Goods that travel the production → hub → market chain (what the citizens eat that a hub
  // stores) — NOT every producible good (household gathering never enters a hub) and not every
  // hub's goods (a goods warehouse has its own, and no market draws on it).
  const producerCategories = getSuppliedCategories();
  // Every category any distributor covers — food (has a producer/hub leg)
  // and any hub-less service like the water tank's 'water' (none) alike. Kept
  // separate from producerCategories: the hub-link plumbing below
  // (assign/detach/rebalance) is specifically about the production→hub
  // chain, which a hub-less service never enters.
  const distributionCategories = getAllCategoriesForRole('distributor');
  const supplyBuildingRepositoryImpl =
    supplyBuildingRepository ?? new DexieSupplyBuildingRepository();
  const supplyTraceabilityRepositoryImpl =
    supplyTraceabilityRepository ?? new DexieSupplyTraceabilityRepository();
  // A merchant's deal goods (dealWood/dealDecoratedPot/dealBook) are bought by an external trade
  // city (TradeCatalog.js, geography BC), never by a building — a city is a client exactly like a
  // market or workshop is: same priority board, same HubServing allocation engine, just sourced
  // from a different bounded context. This composition root is the one place supply is allowed to
  // reach into geography's catalog to say so (see RunMonthlyCityTradeCycle.js for the reverse: it
  // already reaches into supply's ResourceCategoryCatalog for baseValue the same way).
  function listExternalClientsForCategory(category) {
    return TRADE_CATALOG.filter((entry) => entry.wants.some((want) => want.merchantGood === category)).map(
      (entry) => ({
        id: `city:${entry.cityId}`,
        type: 'TradeCity',
        label: getWorldCityById(entry.cityId)?.name ?? entry.cityId,
      })
    );
  }
  // What a lot costs at the hub, so the cheapest is served first: the price its producer sells at (the price book), or the landed price of an import (the trade context
  // registers how an import is priced, as it does the open-deal check). A producer that no longer stands, or an import nobody prices, leaves its lot without a price: served last.
  let importLotPricer = null;
  const lotUnitPrice = async ({ lotKey, category, turn }) => {
    const { producerId } = lotOrigin(lotKey);
    if (!producerId) return null;
    if (producerId.startsWith('city:')) return importLotPricer ? importLotPricer({ cityId: producerId.slice('city:'.length), good: category, turn }) : null;
    const producer = await supplyBuildingRepositoryImpl.findById(producerId);
    if (!producer) return null;
    const period = getTimeInfo(turn);
    await priceBook.ensure(period);
    return priceBook.sellingPrice(producer, category, period);
  };
  const hubServing = new HubServing(supplyBuildingRepositoryImpl, {
    listExternalClients: listExternalClientsForCategory,
    lotUnitPrice,
  });
  const discardMerchantDeals = new DiscardMerchantDeals({
    supplyBuildingRepository: supplyBuildingRepositoryImpl,
    hubServing,
    dealCategories: new Set(TRADE_CATALOG.flatMap((entry) => [...entry.wants, ...entry.offers].map((line) => line.merchantGood).filter(Boolean))),
  });
  const rebalanceHubAllocations = new RebalanceHubAllocations(
    supplyBuildingRepositoryImpl
  );
  const assignDistributorToHub = new AssignDistributorToHub(
    supplyBuildingRepositoryImpl,
    rebalanceHubAllocations
  );
  const detachDistributorFromHub = new DetachDistributorFromHub(
    supplyBuildingRepositoryImpl,
    rebalanceHubAllocations
  );
  const cascadeDestroyHubDistributors = new CascadeDestroyHubDistributors(
    supplyBuildingRepositoryImpl
  );
  // Every seller's price is built on what its stock cost (see PriceBook): the traceability logs the transfers at it, the houses pay it.
  // The climate of the years (YearClimate.js): a crop yields what its year lets it.
  const yearClimate = new YearClimate({ repository: new ClimateRepository('climate'), random: Math.random });
  // The world's own climate, apart from the city's: it sets the world price of the crops (WorldMarket.js).
  const worldClimate = new YearClimate({ repository: new ClimateRepository('worldClimate'), random: Math.random });
  /**
   * How short or plentiful each need is now, and the factor it puts on the retail price of its goods: the city's stock of the need against the months it must last
   * (ScarcityPolicy.js). Read from the buildings' stocks and the citizens' needs; nothing is stored.
   * @returns {Promise<Array<{ need: string, categories: string[], stock: number, monthlyDemand: number, coverMonths: number, expectedMonths: number, gapMonths: number, factor: number }>>}
   */
  const describeScarcity = async () => {
    const views = await supplyBuildingRepositoryImpl.listAllSupplyViews();
    const monthsToHarvest = monthsToHarvestAt(getSessionGameTime(), views.map(({ type }) => type));
    return SCARCE_NEEDS.map((need) => {
      const categories = new Set();
      let monthlyDemand = 0;
      let stock = 0;
      for (const view of views) {
        stock += view.stocks?.[need] ?? 0;
        for (const entry of getQuantityConsumerEntries(view.type)) {
          if ((entry.totalKey ?? getTotalKeyForCategory(entry.categories[0])) !== need) continue;
          entry.categories.forEach((category) => categories.add(category));
          monthlyDemand += (view.pop ?? 0) * entry.amount;
        }
      }
      const cover = coverOf({ stock, monthlyDemand, monthsToHarvest });
      return { need, categories: [...categories], stock, monthlyDemand, ...cover, factor: scarcityFactorOf(cover.gapMonths) };
    });
  };
  const priceBook = new PriceBook({
    sumInflowCosts: (range) => supplyTraceabilityRepositoryImpl.sumInflowCosts(range),
    loadProducerCosting: () => consumerMoney.producerCosting(),
    // Every good has its factor: the scarce needs' (food) from the city's stock, 1 for the goods the catalog does not make scarce (ScarcityCatalog.js), said here and not guessed by the book.
    loadScarcity: async () => {
      const factors = new Map(getGoodCategories().map((category) => [category, 1]));
      for (const need of await describeScarcity()) for (const category of need.categories) factors.set(category, need.factor);
      return factors;
    },
  });
  // What a company can still buy from its suppliers: its cash plus the credit its stage gets (sales of the past months), less this month's unpaid purchases.
  // What a building sold in a month that is over does not change any more (the month's rows are only compacted, their sums are kept): it is read once, not on every purchase of every tick.
  const soldInClosedMonth = new Map();
  const closedMonthSales = async (buyerId, key) => {
    const cacheKey = `${buyerId}|${key}`;
    if (!soldInClosedMonth.has(cacheKey)) {
      soldInClosedMonth.set(cacheKey, (await supplyTraceabilityRepositoryImpl.sumTradeOf(buyerId, Math.floor(key / MONTHS_PER_YEAR), key % MONTHS_PER_YEAR)).sold);
    }
    return soldInClosedMonth.get(cacheKey);
  };
  const purchasingPowerOf = async ({ buyerId, period }) => {
    const buyer = await supplyBuildingRepositoryImpl.findRowById(buyerId);
    if (!buyer) throw new Error(`[supply] the purchasing power of ${buyerId} was asked, but no such building stands`);
    if (listRoleEntries(buyer.type, 'hub').some((entry) => entry.unlimitedSupplierCredit === true)) return Infinity;
    const creditMonths = SUPPLIER_CREDIT_MONTHS_BY_STAGE[stageOfBuildingType(buyer.type)];
    if (!(creditMonths > 0)) throw new Error(`[supply] ${buyer.type} buys at a stage with no supplier credit declared (SUPPLIER_CREDIT_MONTHS_BY_STAGE)`);
    const monthKey = period.year * MONTHS_PER_YEAR + period.monthIndex;
    // Only this month is read each time (its purchases grow as the day goes on); the months before it come from the cache.
    const [now, cash, ...past] = await Promise.all([
      supplyTraceabilityRepositoryImpl.sumTradeOf(buyerId, period.year, period.monthIndex),
      consumerMoney.companyFundsOf(buyerId),
      ...Array.from({ length: creditMonths }, (_, back) => closedMonthSales(buyerId, monthKey - 1 - back)),
    ]);
    return purchasingPower({ cash, creditLine: past.reduce((sum, sold) => sum + sold, 0), committed: now.bought });
  };
  const transferHubToHub = new TransferHubToHub(supplyBuildingRepositoryImpl, hubServing, priceBook, purchasingPowerOf);
  const distributeResourceToConsumers = new DistributeResourceToConsumers(
    supplyBuildingRepositoryImpl,
    consumerMoney,
    priceBook,
    serviceQueue
  );
  const collectResourceToHub = new CollectResourceToHub(supplyBuildingRepositoryImpl, hubServing, { priceBook, purchasingPower: purchasingPowerOf });
  const updateConsumerDistributorReach = new UpdateConsumerDistributorReach(
    supplyBuildingRepositoryImpl
  );
  const updateDistributorHubLink = new UpdateDistributorHubLink(
    supplyBuildingRepositoryImpl
  );
  const markHubCollectingSchedule = new MarkHubCollectingSchedule(
    supplyBuildingRepositoryImpl
  );
  const resetSourcesCollectedFlag = new ResetSourcesCollectedFlag(
    supplyBuildingRepositoryImpl
  );
  const setHubCollectingFlag = new SetHubCollectingFlag(
    supplyBuildingRepositoryImpl
  );
  const markSourceCollectedByHub = new MarkSourceCollectedByHub(
    supplyBuildingRepositoryImpl
  );
  // A used-up natural resource (a felled tree) leaves the game like any demolished building.
  // Which deals the merchants may make is the trade context's to say, and it is built after this one: it registers
  // its answer through `setOpenDealCheck`. Asked before that, the gate throws (see ProduceResource).
  let openDealCheck = null;
  // What the check may read once for a whole resource cycle (the relations, their events, the limits: nothing the cycle itself changes), set while a cycle runs
  // and null outside it: every recipe of every merchant house asks the same questions of the database, several times a day.
  let dealCheckCycleMemo = null;
  const dealGate = {
    isOpen: (category) => {
      if (!openDealCheck) throw new Error('[supply] the open-deal check was never set: the trade context must register it');
      return openDealCheck(category, dealCheckCycleMemo);
    },
  };
  const produceResource = new ProduceResource(supplyBuildingRepositoryImpl, {
    hubServing,
    dealGate,
    recordInputPurchase: (purchase) => traceability.recordInputPurchase(purchase),
    removeBuilding: (params) => syncRemovedBuilding(params),
    // A crop yields what the year lets it: the climate of the year, as much as the crop feels it (ClimatePolicy.js).
    yieldFactors: {
      climate: async ({ category, period }) => cropHarvestFactor({ category, yearFactor: (await yearClimate.of(period?.year ?? 0)).harvestFactor }),
    },
  });
  const runProducerCommand = new RunResourceCommandForRole(supplyBuildingRepositoryImpl, produceResource);
  const consumeResource = new ConsumeResource(supplyBuildingRepositoryImpl);
  const runConsumerCommand = new RunResourceCommandForRole(supplyBuildingRepositoryImpl, consumeResource);
  const processHubCollection = new ProcessHubCollection(
    supplyBuildingRepositoryImpl,
    collectResourceToHub,
    setHubCollectingFlag,
    markSourceCollectedByHub
  );
  const runHubSurplusCycle = new RunHubSurplusCycle(
    supplyBuildingRepositoryImpl,
    markHubCollectingSchedule,
    resetSourcesCollectedFlag,
    processHubCollection,
    {
      execute: async ({ hubId }) => {
        const hub = await supplyBuildingRepositoryImpl.findById(hubId);
        return rebalanceHubAllocations.execute({ hubId, categories: getCategoriesForRole(hub?.type, 'hub') });
      },
    },
    new MarkFailedSales(supplyBuildingRepositoryImpl),
    new EmptyHubGoods(supplyBuildingRepositoryImpl, hubServing, {
      priceBook,
      purchasingPower: purchasingPowerOf,
      recordHubSale: (sale) => traceability.recordHubSale(sale),
    }),
    new GiveUpDeals(supplyBuildingRepositoryImpl, hubServing)
  );
  const traceability = new SupplyTraceability({
    supplyTraceabilityRepository: supplyTraceabilityRepositoryImpl,
    supplyBuildingRepository: supplyBuildingRepositoryImpl,
    priceBook,
  });
  const runCityResourceCycle = new RunCityResourceCycle(
    supplyBuildingRepositoryImpl,
    distributeResourceToConsumers,
    getSharedEventBus(),
    {
      transferHubToHub,
      linkDistributorEntry: (params) => assignDistributorToHub.linkEntryToAnyHub(params),
      onHubLinkResolved: (distributorId, hasHubLink) =>
        updateDistributorHubLink.execute({ distributorId, hasHubLink }),
      onHubTransfer: (distributorId, transfers, timeInfo) =>
        traceability.recordHubToDistributorTransfers(
          timeInfo,
          distributorId,
          transfers.map((t) => ({ hubId: t.sourceId, category: t.category, amount: t.amount, unitPrice: t.unitPrice }))
        ),
      onDistribute: async (distributorId, transfers, timeInfo) => {
        await traceability.recordDistributorToConsumerTransfers(
          timeInfo,
          distributorId,
          transfers.map((t) => ({ houseId: t.consumerId, category: t.category, amount: t.amount, unitPrice: t.unitPrice }))
        );
        // Each unit of a GOOD is paid when it is delivered: one purchase per house and good, at the chain's
        // final price (TTC, extracted here). A service is not a good: it is a prestation, priced HT with the
        // VAT added on top, and settled once a month in arrears (subsidy, insolvency) by SettleProducerCharges
        // from sumServiceFlows — never here, or it would be billed twice (this instant TTC-shaped line, then
        // the arrears service_purchase line for the same delivery).
        const serviceCategories = getServiceCategories();
        const goodsTransfers = transfers.filter((t) => !serviceCategories.includes(t.category));
        if (goodsTransfers.length === 0) return;
        const distributor = await supplyBuildingRepositoryImpl.findById(distributorId);
        if (!distributor) throw new Error(`[supply] distributor ${distributorId} of a delivery is not in the city`);
        // A unit is paid at its own price (a stale one costs less), and the accounting keeps one line per house and good: see DeliveryPurchasePolicy.js.
        const purchases = purchasesOfDeliveries(goodsTransfers);
        await consumerMoney.recordPurchases({
          turn: timeInfo?.turn ?? timeInfo?.days ?? 0,
          timeInfo,
          distributorId,
          distributorType: distributor.type,
          purchases,
        });
      },
    }
  );
  const runMonthlyResourceCycle = new RunMonthlyResourceCycle(
    runProducerCommand,
    runCityResourceCycle,
    updateConsumerDistributorReach,
    runHubSurplusCycle,
    runConsumerCommand,
    traceability,
    { supplyBuildingRepository: supplyBuildingRepositoryImpl, recordSpoilage: (loss) => traceability.recordSpoilage(loss) },
    { categories: distributionCategories, reachCategories: producerCategories }
  );
  const getBuildingSupplyViewQuery = new GetBuildingSupplyView(
    supplyBuildingRepositoryImpl
  );
  const listSupplyMapBuildingsQuery = new ListSupplyMapBuildings(
    supplyBuildingRepositoryImpl
  );
  const listHubSupplyViewsQuery = new ListHubSupplyViews(
    supplyBuildingRepositoryImpl
  );
  const listSupplyStockSnapshotsQuery = new ListSupplyStockSnapshots(
    supplyBuildingRepositoryImpl
  );
  const getHubStorageInfoView = new GetHubStorageInfoView();
  const describeHubMovesQuery = new DescribeHubMoves(supplyBuildingRepositoryImpl);
  const quoteHubTransferQuery = new QuoteHubTransfer(supplyBuildingRepositoryImpl, {
    priceBook,
    purchasingPower: purchasingPowerOf,
    cashOf: (buildingId) => consumerMoney.companyFundsOf(buildingId),
  });
  /** The order of one line of a hub, changed by `change`. */
  const changeHubOrder = async (buildingId, lineId, change) => {
    const row = await supplyBuildingRepositoryImpl.findRowById(buildingId);
    const orders = hubOrdersOf(row.type, row.hubStorageOrders);
    if (!orders[lineId]) throw new Error(`[hub storage] "${lineId}" is no line of a ${row.type}`);
    await supplyBuildingRepositoryImpl.updateBuildingFields(buildingId, { hubStorageOrders: { ...orders, [lineId]: change(orders[lineId]) } });
  };
  const getClientPriorityBoardForBuildingQuery = new GetClientPriorityBoardForBuilding(supplyBuildingRepositoryImpl, {
    listExternalClients: listExternalClientsForCategory,
  });
  const describeActivitySupplyAccessQuery = new DescribeActivitySupplyAccess(supplyBuildingRepositoryImpl);
  const describeFoodForecastQuery = new DescribeFoodForecast(supplyBuildingRepositoryImpl);
  // The houses' daily meal: who lives there and who gathers is the population's and the employment's to say.
  const feedHouses = new FeedHouses({
    buildings: supplyBuildingRepositoryImpl,
    citizensByHouse: () => getOrCreateCitizenRegistry().forHamlet(requireActiveHamletId()),
    foragersByHouse: (rows) => getOrCreateEmploymentContext().foragersByHouse(rows),
    explorersByHouse: (rows) => getOrCreateEmploymentContext().explorersByHouse(rows),
    foundersCanDie: isLoseMode,
  });
  const describeSupplyBalanceQuery = new DescribeSupplyBalance(supplyBuildingRepositoryImpl, {
    readChainFlows: (range) => supplyTraceabilityRepositoryImpl.sumChainFlows(range),
    readWildMeals: async () => mealsOfHouses(await supplyBuildingRepositoryImpl.listAllBuildingRows()).wild,
    currentMonthKey: () => {
      const now = getTimeInfo(getSessionGameTime());
      return now.year * MONTHS_PER_YEAR + now.monthIndex;
    },
  });
  const describeShelfLifeQuery = new DescribeShelfLife(supplyBuildingRepositoryImpl, {
    sumShelfFlowsOf: (buildingId, range) => supplyTraceabilityRepositoryImpl.sumShelfFlowsOf(buildingId, range),
  });

  // What each seller of the hamlet charges per unit this month: its goods, or its services.
  const listPrices = async (period, { services: wantServices }) => {
    await priceBook.ensure(period);
    const serviceCategories = getServiceCategories();
    const prices = [];
    for (const role of ['producer', 'hub', 'distributor']) {
      for (const building of await supplyBuildingRepositoryImpl.findByResourceRole(role)) {
        // Every entry of the role: a market holds one per thing it sells (food, pottery…).
        for (const category of new Set(listRoleEntries(building.type, role).flatMap((entry) => entry.categories))) {
          if (serviceCategories.includes(category) !== wantServices) continue;
          // A good with no reference value (a trade deal, bandwidth…) has no price to list: nothing to mark up, nothing to read.
          if (!wantServices && !(getResourceBaseValue(category) > 0)) continue;
          prices.push({ stage: role, buildingId: building.id, category, price: priceBook.sellingPrice(building, category, period) });
        }
      }
    }
    return prices;
  };

  // The price a good sells at in the markets now: the average of the markets that sell it, null for a good none sells.
  const describeResidentBasketQuery = new DescribeResidentBasket(supplyBuildingRepositoryImpl, {
    marketPrices: async () => {
      const now = getTimeInfo(getSessionGameTime());
      const sold = (await listPrices({ year: now.year, monthIndex: now.monthIndex }, { services: false })).filter((price) => price.stage === 'distributor');
      return (category) => {
        const prices = sold.filter((price) => price.category === category).map((price) => price.price);
        return prices.length === 0 ? null : prices.reduce((sum, price) => sum + price, 0) / prices.length;
      };
    },
  });

  return {
    /** @param {(dealCategory: string) => Promise<boolean>} check whether the merchants may make this deal now */
    /** The trade context says how a lot of imported goods is priced at the hub (its landed price), so it competes with the goods made here. @param {(lot: { cityId: string, good: string, turn: number }) => Promise<number | null>} pricer */
    setImportLotPricer(pricer) {
      importLotPricer = pricer;
    },

    setOpenDealCheck(check) {
      openDealCheck = check;
    },
    supplyBuildingRepository: supplyBuildingRepositoryImpl,
    hubServing,
    // What a buyer may still spend with its suppliers and what a lot costs at its hub: read by the Rust parity (tests/parity/prefabPrices.test.js).
    purchasingPowerOf,
    lotUnitPrice,
    isDealOpen: (category) => dealGate.isOpen(category),
    transferHubToHub,
    assignDistributorToHub,
    detachDistributorFromHub,
    cascadeDestroyHubDistributors,
    rebalanceHubAllocations,
    distributeResourceToConsumers,
    collectResourceToHub,
    updateConsumerDistributorReach,
    updateDistributorHubLink,
    markHubCollectingSchedule,
    resetSourcesCollectedFlag,
    setHubCollectingFlag,
    markSourceCollectedByHub,
    produceResource,
    consumeResource,
    processHubCollection,
    runHubSurplusCycle,
    runCityResourceCycle,
    getBuildingSupplyViewQuery,
    listSupplyMapBuildingsQuery,
    listHubSupplyViewsQuery,
    listSupplyStockSnapshotsQuery,
    hasResourceRole,
    getPlacementRequirements,

    async assignDistributorToHub({ distributorId, distributorType, x, y }) {
      return assignDistributorToHub.execute({ distributorId, distributorType, x, y });
    },

    /** A hub just placed: the distributors still lacking a hub it may serve are linked to it. */
    async linkWaitingDistributors({ hubId }) {
      return assignDistributorToHub.linkWaitingDistributors({ hubId });
    },

    async detachDistributorFromHub({ distributorId }) {
      return detachDistributorFromHub.execute({ distributorId });
    },

    /** What demolishing this hub would take down, for the player to confirm before it happens. */
    /** The units of deals a merchant house has waiting in the warehouses (they leave with it). */
    async countMerchantDeals({ houseId }) {
      return discardMerchantDeals.count({ houseId });
    },

    async discardMerchantDeals({ houseId }) {
      return discardMerchantDeals.execute({ houseId });
    },

    async previewHubCascade({ hubId }) {
      return cascadeDestroyHubDistributors.findDependents({ hubId });
    },

    async cascadeDestroyHubDistributors({ hubId, city, bulldozeBuildingAtTile }) {
      return cascadeDestroyHubDistributors.execute({ hubId, city, bulldozeBuildingAtTile });
    },

    async initializeHubLinks({ hubId }) {
      await supplyBuildingRepositoryImpl.saveHubLinkedDistributors(hubId, []);
      return { initialized: true, hubId };
    },

    /** The Clients tab on one producer building: one board per good it produces, each its own candidate list and order. */
    async getClientPriorityBoardForBuilding(buildingId) {
      return getClientPriorityBoardForBuildingQuery.execute(buildingId);
    },

    /** This instance's own order (and refusals) among ONE good's candidate clients; effective from the next tick. */
    async saveClientPriorityForBuilding(buildingId, category, { order, disabled }) {
      const producer = await supplyBuildingRepositoryImpl.findById(buildingId);
      const saved = producer?.clientPriorityByGood?.[category] ?? {};
      await supplyBuildingRepositoryImpl.updateBuildingFields(buildingId, {
        // `...saved` keeps the player's `clientsOnly` choice: ordering clients does not undo it.
        clientPriorityByGood: { ...(producer?.clientPriorityByGood ?? {}), [category]: { ...saved, order, disabled } },
      });
    },

    /**
     * The player's choice for this instance and this good, over the catalog's defaults: sell to one buyer type alone
     * (`clientsOnly` true, `onlyClientType` required) or to every buyer by priority (false). Effective from the next tick.
     * The type chosen is kept when the box is unchecked, so checking it again finds it.
     */
    async setClientsOnlyForBuilding(buildingId, category, { clientsOnly, onlyClientType }) {
      if (typeof clientsOnly !== 'boolean') throw new Error(`[clients] setClientsOnlyForBuilding("${buildingId}", "${category}") needs a boolean clientsOnly, got ${typeof clientsOnly}`);
      const producer = await supplyBuildingRepositoryImpl.findById(buildingId);
      if (!producer) throw new Error(`[clients] setClientsOnlyForBuilding: building "${buildingId}" not found`);
      if (clientsOnly && !onlyClientType) throw new Error(`[clients] "${producer.type}" cannot sell "${category}" to one client only without a client chosen`);
      if (onlyClientType && !listClientTypes([category]).includes(onlyClientType)) {
        throw new Error(`[clients] "${onlyClientType}" does not buy "${category}": it cannot be its only client`);
      }
      const saved = producer.clientPriorityByGood?.[category] ?? {};
      await supplyBuildingRepositoryImpl.updateBuildingFields(buildingId, {
        clientPriorityByGood: {
          ...(producer.clientPriorityByGood ?? {}),
          [category]: { ...saved, clientsOnly, ...(onlyClientType ? { onlyClientType } : {}) },
        },
      });
    },

    /** Back to the default order for this instance, for that one good. */
    async resetClientPriorityForBuilding(buildingId, category) {
      const producer = await supplyBuildingRepositoryImpl.findById(buildingId);
      const clientPriorityByGood = { ...(producer?.clientPriorityByGood ?? {}) };
      delete clientPriorityByGood[category];
      await supplyBuildingRepositoryImpl.updateBuildingFields(buildingId, { clientPriorityByGood });
    },

    /**
     * The goods of the construction sites, for a day of work (see SiteMaterials.js).
     * @param {{ cashOf: (buyerId: string | null) => Promise<number>, onGathered: (params: object) => Promise<void>, onBought: (params: object) => Promise<void> }} deps
     */
    siteMaterials({ cashOf, onGathered, onBought }) {
      hubServing.invalidateCache();
      return new SiteMaterials({
        buildings: supplyBuildingRepositoryImpl,
        hubServing,
        removeBuilding: (params) => syncRemovedBuilding(params),
        priceOf: async (hub, good) => {
          const period = getTimeInfo(getSessionGameTime());
          await priceBook.ensure(period);
          return priceBook.sellingPrice({ id: hub.id, type: hub.type }, good, period);
        },
        cashOf,
        currentTurn: () => getSessionGameTime(),
        onGathered,
        onBought,
      });
    },

    async runMonthlyResourceCycle({ season, month, timeInfo }) {
      // One building-table snapshot for this whole tick (see HubServing.invalidateCache) instead
      // of a fresh full scan on every single producer's every single draw from a hub.
      hubServing.invalidateCache();
      const run = async () => {
        dealCheckCycleMemo = new Map();
        try {
          return await runMonthlyResourceCycle.execute({ season, month, timeInfo });
        } finally {
          dealCheckCycleMemo = null;
        }
      };
      // A repository with a unit of work reads each building once and writes what changed in one go at the end of the cycle (the cycle reads and rewrites the same
      // few dozen rows hundreds of times a day, each a transaction); one without runs the cycle as it always did.
      // The traceability rows the cycle adds go the same way: one write at the end instead of one per row.
      const traceabilityRun =
        typeof supplyTraceabilityRepositoryImpl.inUnitOfWork === 'function' ? () => supplyTraceabilityRepositoryImpl.inUnitOfWork(run) : run;
      return typeof supplyBuildingRepositoryImpl.inUnitOfWork === 'function' ? supplyBuildingRepositoryImpl.inUnitOfWork(traceabilityRun) : traceabilityRun();
    },

    // The origins of each good in the stock ("who delivered this part of the stock") names a producer
    // INSTANCE (see HubLotsPolicy.js's lot keys) that buildingName() can't read — it needs that
    // instance's catalog TYPE. This view has no repository of its own, so the one full-table read it
    // needs happens once, here, before the otherwise-pure GetHubStorageInfoView.execute() runs.
    async getHubStorageInfoView(hubKind, buildingRow, options = {}) {
      const rows = await supplyBuildingRepositoryImpl.listAllBuildingRows();
      const typeById = new Map(rows.map((row) => [row.id, row.type]));
      return getHubStorageInfoView.execute({
        hubKind,
        buildingRow,
        moves: buildingRow ? await describeHubMovesQuery.execute({ hubId: instanceIdFromHouseRow(buildingRow) }) : {},
        ...options,
        resolveProducerType: (producerId) => typeById.get(producerId) ?? null,
        // A lot filed under a trade city (`city:<id>`, see RunMonthlyCityTradeCycle's imports) is told by its name.
        resolveProducerName: (producerId) => (producerId.startsWith('city:') ? getWorldCityById(producerId.slice('city:'.length))?.name ?? null : null),
      });
    },

    /**
     * Runs `work` with the supply's buildings read once and kept (a unit of work of the repository), for a pass that asks many questions of them and changes none of
     * the supply's rows. A repository without a unit of work runs `work` as it is.
     * @template T
     * @param {() => Promise<T>} work
     * @returns {Promise<T>}
     */
    async readOnce(work) {
      return typeof supplyBuildingRepositoryImpl.inUnitOfWork === 'function' ? supplyBuildingRepositoryImpl.inUnitOfWork(work) : work();
    },

    /** Structural gaps in a building's own recipe(s) — see DescribeActivitySupplyAccess.js. */
    async describeActivitySupplyAccess(building) {
      return describeActivitySupplyAccessQuery.execute(building);
    },

    /** The climate of a year of the game: its phase and the factor on the fields' yield (drawn once, kept). @param {number} year */
    getClimateOfYear(year) {
      return yearClimate.of(year);
    },

    /** The world's climate of a year (apart from the city's). @param {number} year */
    getWorldClimateOfYear(year) {
      return worldClimate.of(year);
    },

    /** How short or plentiful the food is now, and the factor on its retail price (ScarcityPolicy.js). */
    describeScarcity() {
      return describeScarcity();
    },

    /** Whether the producers make what the citizens use up, need by need, and how many are missing — see DescribeSupplyBalance.js. */
    async describeSupplyBalance() {
      return describeSupplyBalanceQuery.execute();
    },

    /** What the basic needs of each house cost it in a month at the markets' prices — see DescribeResidentBasket.js. */
    async describeResidentBasket() {
      return describeResidentBasketQuery.execute();
    },

    /** A day of every house: its people gather and eat a meal — see FeedHouses.js. @param {object} timeInfo @param {number} turn */
    async feedHouses(timeInfo, turn) {
      const daysPerMonth = TimeManager.DAYS_PER_MONTH;
      const run = () => feedHouses.execute({ season: SEASON_IDS[timeInfo.seasonIndex], monthNumber: timeInfo.monthNumber, turn, daysPerMonth });
      const fed = await (typeof supplyBuildingRepositoryImpl.inUnitOfWork === 'function' ? supplyBuildingRepositoryImpl.inUnitOfWork(run) : run());
      // The month's figure of the diet: who had eaten his fill on its last day.
      if ((turn + 1) % daysPerMonth === 0) {
        for (const { totalKey, ...house } of fed) await traceability.recordHouseConsumptions(timeInfo, [house], totalKey);
      }
    },

    /** For how many groups an explorer can take provisions, and what the row of his house becomes then; null when it holds too little. @param {{ houseId: string, turn: number, groups: number, staying: number }} params */
    async packExplorerProvisions({ houseId, turn, groups, staying }) {
      return FeedHouses.provisionsOf({ house: await supplyBuildingRepositoryImpl.findRowById(houseId), turn, daysPerMonth: TimeManager.DAYS_PER_MONTH, groups, staying });
    },

    /** What a house keeps to eat, the hunger of its people, how many of them gather and the wild food around it. @param {string} houseId */
    async describeHouseMeals(houseId) {
      return feedHouses.describe({ houseId, season: SEASON_IDS[TimeManager.getTimeInfo(getSessionGameTime()).seasonIndex] });
    },

    /** Where the people of each house gather today, the nearest first. */
    async listGatheringPlaces() {
      return feedHouses.gatheringPlaces({ season: SEASON_IDS[TimeManager.getTimeInfo(getSessionGameTime()).seasonIndex] });
    },

    /** What the farms can expect in a year against the citizens' meals and the granaries' room — see DescribeFoodForecast.js. */
    async describeFoodAtHand() {
      return new DescribeFoodAtHand(supplyBuildingRepositoryImpl).execute({ daysPerMonth: TimeManager.DAYS_PER_MONTH });
    },

    async describeFoodForecast() {
      return describeFoodForecastQuery.execute();
    },

    /** How long the stock of one building has left to live, good by good — see DescribeShelfLife.js. */
    async describeShelfLife(params) {
      return describeShelfLifeQuery.execute(params);
    },

    /** The next mode for a line of a hub (accept, refuse, fetch, empty). */
    async cycleHubOrderMode(buildingId, lineId) {
      await changeHubOrder(buildingId, lineId, (order) => ({ ...order, mode: cycleHubStorageMode(order.mode) }));
    },

    /** Ten points more or less on a line's ceiling. It may go under what the hub holds: the player says where he wants to go, the stock follows. */
    async adjustHubOrderCeiling(buildingId, lineId, steps) {
      await changeHubOrder(buildingId, lineId, (order) => adjustHubStoragePercent(order, steps));
    },

    /** The lines the player ranked in a hub, the first first: each has its place kept. */
    async setHubStoragePriority(buildingId, lineIds) {
      const row = await supplyBuildingRepositoryImpl.findRowById(buildingId);
      const orders = hubOrdersOf(row.type, row.hubStorageOrders);
      if (lineIds.some((id) => !orders[id]) || new Set(lineIds).size !== lineIds.length) throw new Error(`[hub storage] wrong priority for a ${row.type}: ${lineIds.join(', ')}`);
      await supplyBuildingRepositoryImpl.updateBuildingFields(buildingId, { hubStoragePriority: [...lineIds] });
    },

    /** What sending a surplus would cost and bring to each hub, at today's prices (QuoteHubTransfer). @param {string} buildingId @param {object} move a line's `move` */
    async quoteHubTransfer(buildingId, move) {
      const turn = getSessionGameTime();
      return quoteHubTransferQuery.execute({ hubId: buildingId, move, period: { ...getTimeInfo(turn), turn } });
    },

    /**
     * Sends part of a line's surplus to other hubs, which buy it, a little each day (EmptyHubGoods).
     * @param {string} buildingId
     * @param {string} lineId
     * @param {ReadonlyArray<{ toId: string, units: number }>} choices
     */
    async sendHubSurplus(buildingId, lineId, choices) {
      const move = (await describeHubMovesQuery.execute({ hubId: buildingId }))[lineId];
      const total = choices.reduce((sum, choice) => sum + choice.units, 0);
      const fits = move && total > 0 && total <= move.units && choices.every(({ toId, units }) => units > 0 && units <= (move.hubs.find((hub) => hub.id === toId)?.room ?? 0));
      // The game goes on while the player chooses: what he saw may be gone.
      if (!fits) return { sent: false };
      const row = await supplyBuildingRepositoryImpl.findRowById(buildingId);
      await supplyBuildingRepositoryImpl.updateBuildingFields(buildingId, {
        hubTransfers: [...(row.hubTransfers ?? []), ...choices.map(({ toId, units }) => ({ good: move.good, toId, units, state: 'moving' }))],
      });
      return { sent: true };
    },

    /** Stops what was on its way out of a hub, for one good. */
    async stopHubTransfers(buildingId, good) {
      const row = await supplyBuildingRepositoryImpl.findRowById(buildingId);
      await supplyBuildingRepositoryImpl.updateBuildingFields(buildingId, { hubTransfers: (row.hubTransfers ?? []).filter((transfer) => transfer.good !== good) });
    },

    async getBuildingSupplyView(buildingId) {
      return getBuildingSupplyViewQuery.execute(buildingId);
    },

    /** The supply view without `hubLinks` and `hasHousesNearby` (each costs a scan): what the map's activity sprites read, for every building at every sweep. */
    async getBuildingActivityView(buildingId) {
      return getBuildingSupplyViewQuery.executeActivity(buildingId);
    },

    async listSupplyMapBuildings() {
      return listSupplyMapBuildingsQuery.execute();
    },

    async listHubSupplyViews() {
      return listHubSupplyViewsQuery.execute();
    },

    async listSupplyStockSnapshots() {
      return listSupplyStockSnapshotsQuery.execute();
    },

    /**
     * Ids of the raw-material producers with no natural resource left in range — the "no
     * resource" warning. Derived from the map every time it is asked (never stored), by the
     * same `source` rule ProduceResource works with, so it can neither lag nor flicker.
     */
    async listNoResourceBuildingIds() {
      const rows = await supplyBuildingRepositoryImpl.listAllBuildingRows();
      const naturals = await supplyBuildingRepositoryImpl.listNaturalResources();
      return rows
        .filter((row) => {
          const sources = getNaturalSources(row.type);
          // Warned when none of what it can draw on (a mine has several kinds) is left in range
          return sources.length > 0
            && sources.every((source) => findNaturalSourcesInRange(row, naturals, source).length < (source.consume ?? 1));
        })
        .map((row) => instanceIdFromHouseRow(row));
    },

    /**
     * The buildings that draw on a natural resource: the raw-material producers whose `source` is this resource's kind and
     * reaches it (the same range rule ProduceResource uses). Derived from the map every time, never stored.
     * @param {string} natureBuildingId
     * @returns {Promise<Array<{ id: string, type: string, x: number, y: number }>>}
     */
    async listNaturalCollectors(natureBuildingId) {
      const node = await supplyBuildingRepositoryImpl.findRowById(natureBuildingId);
      if (!node) throw new Error(`[supply] listNaturalCollectors: no building "${natureBuildingId}"`);
      // What the piece holds: a tree its wood, a rock its stone, iron, gold...; a piece with nothing to draw (a flower) has no collector
      const kinds = depositKindsOf(node.type);
      const rows = await supplyBuildingRepositoryImpl.listAllBuildingRows();
      return rows
        .filter((row) =>
          row.x != null && row.y != null
          && getNaturalSources(row.type).some((source) => kinds.includes(source.resource) && isWithinRange(row, node, source.range))
        )
        .map((row) => ({ id: instanceIdFromHouseRow(row), type: row.type, x: row.x, y: row.y }));
    },

    async listNatureResources() {
      return supplyBuildingRepositoryImpl.listNatureItems();
    },

    async getSupplyBuildingRow(buildingId) {
      return supplyBuildingRepositoryImpl.findRowById(buildingId);
    },

    async updateSupplyBuildingFields(buildingId, fields) {
      return supplyBuildingRepositoryImpl.updateBuildingFields(buildingId, fields);
    },

    async getAllSupplyTraceabilityTransactions(hamletId = null) {
      return supplyTraceabilityRepositoryImpl.getAllTransactions(hamletId);
    },

    async getSupplyTraceabilityTransactionsForMonth(turn, month = null) {
      return supplyTraceabilityRepositoryImpl.getTransactionsForMonth(turn, month);
    },

    async getSupplyTraceabilityTransactionsByMonth(turn) {
      return supplyTraceabilityRepositoryImpl.getTransactionsByMonth(turn);
    },

    /** A building was placed / demolished — kept in the city's history. */
    async recordBuildingEvent({ timeInfo, event, building }) {
      return traceability.recordBuildingEvent(timeInfo, event, building);
    },

    /** Houses that went up or down a level this month. */
    async recordHouseChanges(timeInfo, changes) {
      return traceability.recordHouseChanges(timeInfo, changes);
    },

    /** Inhabitants lost to famine this month. */

    /** The merchants' sale of an imported good to a warehouse — see SupplyTraceability.recordImportDelivery. */
    async recordImportDelivery(params) {
      return traceability.recordImportDelivery(params);
    },

    /**
     * The unit price (HT) a building sells a good or a service at in a month: a producer at its cost plus its margin, a warehouse and a market at
     * the average cost of their deliveries plus theirs (see PriceBook).
     * @param {{ id: string, type: string }} building
     * @param {string} category
     * @param {{ year?: number, monthIndex?: number }} period
     * @returns {Promise<number>}
     */
    async sellingPriceOf(building, category, period) {
      await priceBook.ensure(period);
      return priceBook.sellingPrice(building, category, period);
    },

    /**
     * What a building's stock is worth at cost, good by good (a service is not a stock): the units it holds times what a unit cost it (see PriceBook.stockUnitCost).
     * @param {string} buildingId
     * @param {{ year?: number, monthIndex?: number }} period
     * @returns {Promise<Array<{ category: string, amount: number, unitCost: number, value: number }>>}
     */
    async valueStockOf(buildingId, period) {
      const building = await supplyBuildingRepositoryImpl.findById(buildingId);
      if (!building) throw new Error(`[supply] building ${buildingId} is not in the hamlet: its stock cannot be valued`);
      await priceBook.ensure(period);
      const services = new Set(getServiceCategories());
      const seen = new Set();
      const items = [];
      for (const role of ['producer', 'hub', 'distributor']) {
        for (const entry of listRoleEntries(building.type, role)) {
          for (const category of entry.categories) {
            if (seen.has(category) || services.has(category)) continue;
            seen.add(category);
            const amount = building.stocks?.[category] ?? 0;
            if (!(amount > 0)) continue;
            const unitCost = priceBook.stockUnitCost({ id: building.id, type: building.type }, category, period);
            items.push({ category, amount, unitCost, value: roundToCentime(amount * unitCost) });
          }
        }
      }
      return items;
    },

    /**
     * What every producer, warehouse and market of the hamlet sells each of its goods at this month (HT), for the price panel.
     * @param {{ year?: number, monthIndex?: number }} period
     * @returns {Promise<Array<{ stage: 'producer' | 'hub' | 'distributor', buildingId: string, category: string, price: number }>>}
     */
    async listSellingPrices(period) {
      return listPrices(period, { services: false });
    },

    /**
     * What every seller of a service (a tank, a plant, a doctor's, a fire station...) charges per unit this month (HT, before the city's subsidy
     * and the VAT): the services `listSellingPrices` leaves out.
     * @param {{ year?: number, monthIndex?: number }} period
     * @returns {Promise<Array<{ stage: 'producer' | 'hub' | 'distributor', buildingId: string, category: string, price: number }>>}
     */
    async listServicePrices(period) {
      return listPrices(period, { services: true });
    },

    /** The building that made the goods of a hub's lot (a lot key), or null when it has none. */
    producerOfLot: (lotKey) => lotOrigin(lotKey).producerId ?? null,

    /** A merchant city-trade sale — records a merchant_sale traceability entry. */
    async recordMerchantSale(params) {
      return traceability.recordMerchantSale(params);
    },

    /** All merchant_sale traceability rows for a city partner, newest first. */
    async getMerchantSalesForCity(cityId) {
      return traceability.getMerchantSalesForCity(cityId);
    },
  };
}

/** @type {ReturnType<typeof createSupplyContext> | null} */
let sharedSupply = null;

/** @param {{ consumerMoney: object }} deps the consumers' accounts, from the accounting context (see consumerMoneyPort.js) */
export function getOrCreateSupplyContext(deps) {
  if (!sharedSupply) {
    sharedSupply = createSupplyContext(deps);
  }
  return sharedSupply;
}

/** @internal Tests only */
export function resetSupplyContextForTests() {
  sharedSupply = null;
}
