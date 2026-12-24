import { HubServing } from '../../src/contexts/supply/application/services/HubServing.js';
import { ProduceResource } from '../../src/contexts/supply/application/commands/harvest/ProduceResource.js';
import { ConsumeResource } from '../../src/contexts/supply/application/commands/consumption/ConsumeResource.js';
import { DistributeResourceToConsumers } from '../../src/contexts/supply/application/commands/distribution/DistributeResourceToConsumers.js';
import { UpdateConsumerDistributorReach } from '../../src/contexts/supply/application/commands/distribution/UpdateConsumerDistributorReach.js';
import { TransferHubToHub } from '../../src/contexts/supply/application/commands/procurement/TransferHubToHub.js';
import { UpdateDistributorHubLink } from '../../src/contexts/supply/application/commands/procurement/UpdateDistributorHubLink.js';
import { RunCityResourceCycle } from '../../src/contexts/supply/application/commands/procurement/RunCityResourceCycle.js';
import { RunResourceCommandForRole } from '../../src/contexts/supply/application/commands/RunResourceCommandForRole.js';
import { RebalanceHubAllocations } from '../../src/contexts/supply/application/commands/links/RebalanceHubAllocations.js';
import { AssignDistributorToHub } from '../../src/contexts/supply/application/commands/links/AssignDistributorToHub.js';
import { DetachDistributorFromHub } from '../../src/contexts/supply/application/commands/links/DetachDistributorFromHub.js';
import { CascadeDestroyHubDistributors } from '../../src/contexts/supply/application/commands/links/CascadeDestroyHubDistributors.js';
import { CollectResourceToHub } from '../../src/contexts/supply/application/commands/surplus/CollectResourceToHub.js';
import { DiscardMerchantDeals } from '../../src/contexts/supply/application/commands/surplus/DiscardMerchantDeals.js';
import { EmptyHubGoods } from '../../src/contexts/supply/application/commands/surplus/EmptyHubGoods.js';
import { GiveUpDeals } from '../../src/contexts/supply/application/commands/surplus/GiveUpDeals.js';
import { MarkFailedSales } from '../../src/contexts/supply/application/commands/surplus/MarkFailedSales.js';
import { MarkHubCollectingSchedule } from '../../src/contexts/supply/application/commands/surplus/MarkHubCollectingSchedule.js';
import { MarkSourceCollectedByHub } from '../../src/contexts/supply/application/commands/surplus/MarkSourceCollectedByHub.js';
import { ProcessHubCollection } from '../../src/contexts/supply/application/commands/surplus/ProcessHubCollection.js';
import { ResetSourcesCollectedFlag } from '../../src/contexts/supply/application/commands/surplus/ResetSourcesCollectedFlag.js';
import { RunHubSurplusCycle } from '../../src/contexts/supply/application/commands/surplus/RunHubSurplusCycle.js';
import { SetHubCollectingFlag } from '../../src/contexts/supply/application/commands/surplus/SetHubCollectingFlag.js';
import { RunMonthlyResourceCycle } from '../../src/contexts/supply/application/workflows/RunMonthlyResourceCycle.js';
import { hasResourceRole, getAllCategoriesForRole, getCategoriesForRole } from '../../src/contexts/supply/domain/policies/ResourceRolePolicy.js';
import { getSuppliedCategories } from '../../src/shared/building-catalog/resourceRoleQueries.js';
import { lotOrigin } from '../../src/contexts/supply/domain/policies/HubLotsPolicy.js';
import { TRADE_CATALOG } from '../../src/shared/trade-catalog/TradeCatalog.js';

/** The building table in memory, writing what the game's repository writes. */
function repositoryOver(rows) {
  const copy = (row) => (row ? structuredClone(row) : null);
  const put = (id, fields) => {
    if (rows.has(id)) rows.set(id, { ...rows.get(id), ...structuredClone(fields) });
  };
  const all = async () => [...rows.values()].map(copy);
  return {
    findById: async (id) => copy(rows.get(id)),
    findBuildingRow: async (id) => copy(rows.get(id)),
    findSupplyView: async (id) => copy(rows.get(id)),
    listAllBuildingRows: all,
    listNaturalResources: all,
    findByResourceRole: async (role, categories) => [...rows.values()].filter((row) => hasResourceRole(row.type, role, categories)).map(copy),
    updateBuildingFields: async (id, fields) => put(id, fields),
    saveSupplyFlags: async (id, flags) => put(id, flags),
    saveStocks: async (id, stocks) => put(id, { stocks: { ...rows.get(id).stocks, ...stocks } }),
    saveDistributorHubId: async (id, hubId, field) => put(id, { [field]: hubId || null }),
    saveHubLastCollection: async (id, lastCollection) => put(id, { lastCollection }),
    saveHubLinkedDistributors: async (id, links) => {
      const made = getAllCategoriesForRole('producer');
      put(id, {
        linkedDistributors: links.map(({ distributorId, x, y, allocatedStocks }) => ({
          distributorId, x, y,
          allocatedStocks: Object.fromEntries(made.map((good) => [good, Math.max(0, Math.floor(allocatedStocks?.[good] ?? 0))])),
        })),
      });
    },
    recordSourceSaleToHub: async (id, { year, productType, quantity, hubId }) => {
      const sales = structuredClone(rows.get(id).salesToHub ?? []);
      const same = sales.find((sale) => sale.year === year && sale.productType === productType);
      if (same) Object.assign(same, { quantity: same.quantity + quantity, count: same.count + 1 });
      else sales.push({ year, productType, quantity, count: 1, hubId });
      put(id, { salesToHub: sales.filter((sale) => sale.year === year) });
    },
    resetSourceSalesForYear: async (year) => {
      for (const row of [...rows.values()].filter((each) => hasResourceRole(each.type, 'producer'))) {
        put(row.id, { salesToHub: (row.salesToHub ?? []).filter((sale) => sale.year === year) });
      }
    },
  };
}

/** The supply commands composed as the game composes them (createSupplyContext.js), what the rest of the game tells being given. */
export function createSupplyContext({ rows, money, priceBook, purchasingPower, serviceQueue, hash, price, turn, events, centimes, needs }) {
  const repository = repositoryOver(rows);
  const hubServing = new HubServing(repository, {
    listExternalClients: (category) =>
      TRADE_CATALOG.filter((entry) => entry.wants.some((want) => want.merchantGood === category)).map((entry) => ({ id: `city:${entry.cityId}`, type: 'TradeCity', label: entry.cityId })),
    lotUnitPrice: async ({ lotKey, category }) => {
      const { producerId } = lotOrigin(lotKey);
      if (!producerId) return null;
      if (producerId.startsWith('city:')) return price(category, producerId);
      return rows.has(producerId) ? price(category, producerId) : null;
    },
  });
  const rebalance = new RebalanceHubAllocations(repository);
  const assignDistributorToHub = new AssignDistributorToHub(repository, rebalance);
  const collect = new CollectResourceToHub(repository, hubServing, { priceBook, purchasingPower });
  const surplus = new RunHubSurplusCycle(
    repository,
    new MarkHubCollectingSchedule(repository),
    new ResetSourcesCollectedFlag(repository),
    new ProcessHubCollection(repository, collect, new SetHubCollectingFlag(repository), new MarkSourceCollectedByHub(repository)),
    { execute: async ({ hubId }) => rebalance.execute({ hubId, categories: getCategoriesForRole(rows.get(hubId).type, 'hub') }) },
    new MarkFailedSales(repository),
    new EmptyHubGoods(repository, hubServing, {
      priceBook,
      purchasingPower,
      recordHubSale: async ({ sellerId, buyerId, category, quantity, unitPrice }) => events().push({ type: 'hubSale', seller: sellerId, buyer: buyerId, category, quantity, unitPrice: Math.round(unitPrice * 100) }),
    }),
    new GiveUpDeals(repository, hubServing),
  );
  const hubLink = new UpdateDistributorHubLink(repository);
  const city = new RunCityResourceCycle(repository, new DistributeResourceToConsumers(repository, money, priceBook, serviceQueue), null, {
    transferHubToHub: new TransferHubToHub(repository, hubServing, priceBook, purchasingPower),
    linkDistributorEntry: (params) => assignDistributorToHub.linkEntryToAnyHub(params),
    onHubLinkResolved: (distributorId, hasHubLink) => hubLink.execute({ distributorId, hasHubLink }),
    onHubTransfer: async (distributor, transfers) => events().push({ type: 'restocked', distributor, transfers: centimes(transfers) }),
    onDistribute: async (distributor, transfers) => events().push({ type: 'delivered', distributor, transfers: centimes(transfers) }),
  });
  const produce = new ProduceResource(repository, {
    hubServing,
    dealGate: { isOpen: async (category) => hash(`d ${category} ${turn()}`) % 3 !== 0 },
    recordInputPurchase: async ({ buyerId, hubId, category, quantity }) => events().push({ type: 'input', buyer: buyerId, hub: hubId, category, quantity }),
    removeBuilding: async ({ instanceId }) => rows.delete(instanceId),
    yieldFactors: { climate: async ({ category, period }) => (50 + (hash(`y ${category} ${period.year}`) % 100)) / 100 },
  });
  let needIndex = 0;
  const traceability = {
    recordChainStates: async () => {},
    recordPopulationStates: async () => {},
    recordHarvestSales: async () => {},
    recordHubCollections: async (_time, hubs) => {
      for (const hub of hubs ?? []) if (hub.collected) events().push({ type: 'collected', hub: hub.hubId, transfers: hub.transfers });
    },
    recordHouseConsumptions: async (_time, results) => {
      const need = needs[needIndex % needs.length].categories[0];
      needIndex += 1;
      for (const { houseId } of results) events().push({ type: 'consumed', house: houseId, need });
    },
  };
  const cycle = new RunMonthlyResourceCycle(
    new RunResourceCommandForRole(repository, produce),
    city,
    new UpdateConsumerDistributorReach(repository),
    surplus,
    new RunResourceCommandForRole(repository, new ConsumeResource(repository)),
    traceability,
    {
      supplyBuildingRepository: repository,
      recordSpoilage: async ({ building, category, quantity }) => events().push({ type: 'spoiled', building: building.id, category, quantity }),
    },
    { categories: getAllCategoriesForRole('distributor'), reachCategories: getSuppliedCategories() },
  );
  return {
    assignDistributorToHub,
    detachDistributorFromHub: new DetachDistributorFromHub(repository, rebalance),
    cascadeDestroyHubDistributors: new CascadeDestroyHubDistributors(repository),
    discardMerchantDeals: new DiscardMerchantDeals({
      supplyBuildingRepository: repository,
      hubServing,
      dealCategories: new Set(TRADE_CATALOG.flatMap((entry) => [...entry.wants, ...entry.offers].map((line) => line.merchantGood).filter(Boolean))),
    }),
    run: async (period) => {
      hubServing.invalidateCache();
      await cycle.execute({ season: period.season, month: period.month, timeInfo: period });
    },
  };
}
