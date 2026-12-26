import { DexieConstructionBuildingRepository } from '../contexts/construction/infrastructure/dexie/DexieConstructionBuildingRepository.js';
import { createEmptyStocks } from '../shared/building-catalog/resourceRoleQueries.js';
import { GetBuildingAtTile } from '../contexts/construction/application/queries/GetBuildingAtTile.js';
import { ListSceneBuildingTypes } from '../contexts/construction/application/queries/ListSceneBuildingTypes.js';
import { PlaceBuildingWithPayment } from '../contexts/construction/application/services/PlaceBuildingWithPayment.js';
import { PlaceBuildingAtTile } from '../contexts/construction/application/services/PlaceBuildingAtTile.js';
import { isWalkable, openTilesAround } from '../contexts/construction/domain/policies/OpenGroundPolicy.js';
import { OrderConstructionSite } from '../contexts/construction/application/services/OrderConstructionSite.js';
import { WorkConstructionSites } from '../contexts/construction/application/services/WorkConstructionSites.js';
import { DeliverFinishedSites } from '../contexts/construction/application/services/DeliverFinishedSites.js';
import { CancelConstructionSite } from '../contexts/construction/application/services/CancelConstructionSite.js';
import { DexieConstructionSiteRepository } from '../contexts/construction/infrastructure/dexie/DexieConstructionSiteRepository.js';
import { SITE_PRIORITY_BOXES } from '../shared/construction-catalog/ConstructionSiteCatalog.js';
import { foundersCanBuild } from '../shared/construction-catalog/constructionSiteQueries.js';
import { isSiteFinished, needsOfSite, siteOrder, stampSite } from '../contexts/construction/domain/policies/SiteWorkPolicy.js';
import { getDaysPerMonth } from '../config/events.js';
import { crewFactsOf } from '../shared/building-catalog/siteCrewQueries.js';
import { resolveFootprint } from '../shared/asset-footprint/resolveFootprint.js';
import { FIRST_HOUSES_SKILL } from '../shared/population/socialCategoryCatalog.js';
import { getFoundingCamp } from '../shared/gameplay/foundingCamp.js';
import { visibleTasksOf } from './visibleTasks.js';
import { requireActiveHamletId } from '../core/persistence/hamlet/hamletSession.js';
import { getOrCreateAccountingContext } from './createAccountingContext.js';
import { getOrCreateEmploymentContext } from './createEmploymentContext.js';
import { getOrCreateSupplyContext } from './createSupplyContext.js';
import { FoundCamp } from '../contexts/construction/application/services/FoundCamp.js';
import { BulldozeBuildingAtTile } from '../contexts/construction/application/services/BulldozeBuildingAtTile.js';
import { ReclaimStaleBuildingRecords } from '../contexts/construction/application/services/ReclaimStaleBuildingRecords.js';
import { SceneBuildingInventoryAdapter } from '../contexts/construction/infrastructure/adapters/three/SceneBuildingInventoryAdapter.js';
import { getDefaultEmployees } from '../contexts/employment/domain/policies/BuildingEmploymentDefaults.js';
import { buildingPlacementCatalog } from '../shared/building-catalog/index.js';
import { instanceIdFromHouseRow } from '../shared/building-identity/index.js';
import { canPlaceBuildingAtTileWithSupplyRules } from './canPlaceBuildingAtTileWithSupplyRules.js';
import {
  liquidateDemolishedBuilding,
  recordConstructionExpense,
  recordConstructionRefund,
} from './constructionTreasuryBridge.js';
import { awaitBudgetReady } from './budgetReadyGate.js';
import { getOrCreateCitizenRegistry } from './citizenRegistry.js';
import { getOrCreateParcelsContext } from './createParcelsContext.js';
import {
  registerSceneBuildingTypeListing,
  resetSceneBuildingInventoryBridgeForTests,
} from './sceneBuildingInventoryBridge.js';

/**
 * Composition root — Construction orchestration (Budget + row persist).
 *
 * @param {object} [deps]
 * @param {import('../contexts/construction/application/ports/ConstructionBuildingRepository.js').ConstructionBuildingRepository} [deps.buildingRepository]
 * @param {import('../contexts/construction/application/ports/ConstructionSiteRepository.js').ConstructionSiteRepository} [deps.siteRepository]
 * @param {import('../contexts/construction/application/ports/SceneBuildingInventoryPort.js').SceneBuildingInventoryPort} [deps.sceneBuildingInventory]
 * @param {(amount: number, reason: string, options?: { buildingInstanceId?: string }) => Promise<object>} [deps.recordExpense]
 * @param {(amount: number, reason: string) => Promise<object>} [deps.recordRefund]
 * @param {(params: { instanceId: string }) => Promise<unknown>} [deps.syncRemovedBuilding]
 * @param {(params: { instanceId: string, buildingType: string }) => Promise<unknown>} [deps.liquidateBuilding] closes the accounts of a building the player demolishes (default: the accounting's)
 * @param {Record<string, { price?: number, gridSize?: number }>} [deps.assetCatalog]
 * @param {(buildingType: string) => object} [deps.getDefaultEmployees]
 * @param {() => Promise<unknown>} [deps.awaitBudgetReady]
 */
export function createConstructionContext({
  buildingRepository,
  siteRepository,
  sceneBuildingInventory,
  recordExpense,
  recordRefund,
  syncRemovedBuilding,
  liquidateBuilding,
  assetCatalog,
  getDefaultEmployees: getDefaultEmployeesDep,
  awaitBudgetReady: awaitBudgetReadyDep,
} = {}) {
  const repository = buildingRepository ?? new DexieConstructionBuildingRepository({ citizens: getOrCreateCitizenRegistry() });
  const sceneInventory = sceneBuildingInventory ?? new SceneBuildingInventoryAdapter();
  const catalog = assetCatalog ?? buildingPlacementCatalog;
  const getBuildingAtTile = new GetBuildingAtTile(repository);
  const listSceneBuildingTypes = new ListSceneBuildingTypes(sceneInventory);
  const placeBuildingWithPayment = new PlaceBuildingWithPayment({
    repository,
    recordExpense: recordExpense ?? recordConstructionExpense,
    recordRefund: recordRefund ?? recordConstructionRefund,
  });
  const reclaimStaleBuildingRecords = new ReclaimStaleBuildingRecords(repository);
  const sites = siteRepository ?? new DexieConstructionSiteRepository();
  // The other contexts are asked when a site needs them, never at creation: they are wired after this one.
  const siteCosts = () => getOrCreateAccountingContext().siteCosts;
  const orderConstructionSite = new OrderConstructionSite({ sites, cityCash: () => getOrCreateAccountingContext().stateCash(), daysPerMonth: getDaysPerMonth, activeHamletId: requireActiveHamletId });
  const deliverFinishedSites = new DeliverFinishedSites({
    sites,
    buildings: repository,
    recordDelivery: (params) => siteCosts().deliver(params),
    getDefaultEmployees: getDefaultEmployeesDep ?? getDefaultEmployees,
    assetCatalog: catalog,
  });
  const cancelConstructionSite = new CancelConstructionSite({
    sites,
    recordAbandon: (params) => siteCosts().abandon(params),
    recordReuse: (params) => siteCosts().valueGathered(params),
  });
  const workSites = (turn) => new WorkConstructionSites({
    sites,
    listWorkforce: async () => {
      return getOrCreateEmploymentContext().listSiteWorkforce({ rows: await repository.listAllRows() });
    },
    materials: getOrCreateSupplyContext().siteMaterials({
      cashOf: (buyerId) => (buyerId === null ? getOrCreateAccountingContext().stateCash() : getOrCreateAccountingContext().companyCash(buyerId)),
      onGathered: (params) => siteCosts().valueGathered({ turn, ...params }),
      onBought: (params) => siteCosts().buyGoods({ turn, ...params }),
    }),
    cityCash: () => getOrCreateAccountingContext().stateCash(),
    billWork: (params) => siteCosts().billWork({ turn, ...params }),
  }).execute({ turn });
  const placeBuildingAtTile = new PlaceBuildingAtTile({
    placeBuildingWithPayment: (data) => placeBuildingWithPayment.execute(data),
    orderSite: (params) => orderConstructionSite.execute(params),
    reclaimStaleBuildingRecords: (params) => reclaimStaleBuildingRecords.execute(params),
    getDefaultEmployees: getDefaultEmployeesDep ?? getDefaultEmployees,
    awaitBudgetReady: awaitBudgetReadyDep ?? awaitBudgetReady,
    assetCatalog: catalog,
    getAssetPrice: (buildingId, prices) => prices?.[buildingId]?.price,
    validatePlacement: canPlaceBuildingAtTileWithSupplyRules,
  });
  const foundCamp = new FoundCamp({
    addRecord: (data) => repository.addRecord(data),
    getDefaultEmployees: getDefaultEmployeesDep ?? getDefaultEmployees,
    assetCatalog: catalog,
  });
  const bulldozeBuildingAtTile = new BulldozeBuildingAtTile({
    syncRemovedBuilding:
      syncRemovedBuilding
      ?? (({ instanceId }) => getOrCreateParcelsContext().syncRemovedBuilding({ instanceId })),
    liquidateBuilding: liquidateBuilding ?? liquidateDemolishedBuilding,
    assetCatalog: catalog,
  });

  registerSceneBuildingTypeListing(() => listSceneBuildingTypes.execute());

  return {
    buildingRepository: repository,
    getBuildingAtTile,

    /** @param {{ x: number, y: number }} params */
    async findBuildingAtTile({ x, y }) {
      const row = await getBuildingAtTile.execute({ x, y });
      if (!row) return null;
      return {
        instanceId: instanceIdFromHouseRow(row),
        type: row.type || '',
        x: row.x ?? null,
        y: row.y ?? null,
      };
    },

    /** @param {object} data */
    async placeBuildingWithPayment(data) {
      return placeBuildingWithPayment.execute(data);
    },

    /**
     * @param {{ city: object, x: number, y: number, buildingType: string, gameTurn: number }} params
     */
    async placeBuildingAtTile(params) {
      return placeBuildingAtTile.execute(params);
    },

    /** The construction sites of the active hamlet (SiteWorkPolicy.js). */
    listSites: () => sites.list(),

    /** Whether somebody can be sent to a site as things stand: people who build for nothing, or a construction company that has an organiser and does this kind of work. */
    async canWorkOnSite(site) {
      const { skills } = needsOfSite(site);
      const { amateurs, depots } = await getOrCreateEmploymentContext().listSiteWorkforce({ rows: await repository.listAllRows() });
      if (amateurs.builders > 0 && skills.includes(FIRST_HOUSES_SKILL)) return true;
      return depots.some(({ type, level }) => crewFactsOf(type).levels.find((one) => one.level === level).builderSkills.some((skill) => skills.includes(skill)));
    },

    /** A day of work on the sites. @param {{ turn: number }} params */
    workSites: ({ turn }) => workSites(turn),

    /** The buildings whose site is finished stand from now on. @param {{ city: object, turn: number }} params */
    deliverFinishedSites: (params) => deliverFinishedSites.execute(params),

    /** @param {{ city: object, id: string, turn: number }} params */
    cancelSite: (params) => cancelConstructionSite.execute(params),

    /** The sites not finished yet, in the order they are served. */
    listOpenSites: async () => (await sites.list()).filter((site) => !isSiteFinished(site)).sort(siteOrder),

    /** @param {{ id: string, priority: number }} params the box to put a site in; false when it was finished or given up meanwhile @returns {Promise<boolean>} */
    async setSitePriority({ id, priority }) {
      if (!Number.isInteger(priority) || priority < 1 || priority > SITE_PRIORITY_BOXES) throw new Error(`[sites] there is no priority box ${priority}`);
      return sites.update(id, { priority });
    },

    /** Lets a construction company work on a site the founders can build, or keeps it from them. @param {{ id: string, withCompany: boolean }} params false when it was finished or given up meanwhile @returns {Promise<boolean>} */
    async setSiteCompany({ id, withCompany }) {
      const site = await sites.findById(id);
      if (!site) return false;
      if (!foundersCanBuild(site.type)) throw new Error(`[sites] only a company can build "${site.type}": there is nothing to choose`);
      return sites.update(id, { withCompany });
    },

    /** The sites of the hamlet are written on the tiles they keep (a game loaded, a hamlet entered). @param {object} city */
    async stampSites(city) {
      for (const column of city.tiles) for (const tile of column) delete tile.site;
      const all = await sites.list();
      for (const site of all) stampSite(city, site);
      return all;
    },

    /** The free tiles around a building, the nearest first: where people can stand. @param {{ city: object, x: number, y: number, width: number, height: number }} params */
    openTilesAround: (params) => openTilesAround(params),

    /** Whether someone on foot can cross a tile. @param {{ city: object, x: number, y: number }} params */
    isWalkable: (params) => isWalkable(params),

    /**
     * Who is to be seen at work on the map (visibleTasks.js).
     * @param {{ houses: ReadonlyArray<{ id: string, type: string, pop: number, x: number, y: number, width: number, height: number }> }} params the houses as they stand
     */
    async listVisibleTasks({ houses }) {
      const camp = getFoundingCamp().buildingType;
      const rows = await repository.listAllRows();
      return visibleTasksOf({
        homes: houses.filter((house) => house.pop > 0).map((house) => ({ ...house, who: house.type === camp ? 'founder' : 'citizen' })),
        gathering: await getOrCreateSupplyContext().listGatheringPlaces(),
        amateurs: await getOrCreateEmploymentContext().amateursByHouse(rows),
        sites: (await sites.list()).sort(siteOrder),
        companies: rows.filter((row) => crewFactsOf(row.type)).map(({ instanceId, type, x, y }) => {
          const { width, depth } = resolveFootprint(type);
          return { id: instanceId, x, y, width, height: depth };
        }),
      });
    },

    /** The founders' camp of a new game. @param {{ city: object, camp: { buildingType: string, founders: number }, gameTurn: number }} params */
    async foundCamp(params) {
      return foundCamp.execute(params);
    },

    /**
     * @param {{ city: object, x: number, y: number, meshInstanceId?: string | null }} params
     */
    async bulldozeBuildingAtTile(params) {
      return bulldozeBuildingAtTile.execute(params);
    },

    /**
     * Drop Dexie rows on tiles that city.tiles still treats as empty.
     * @param {{ city: object, x: number, y: number, gridSize?: number }} params
     */
    async reclaimStaleBuildingRecordsForPlacement(params) {
      return reclaimStaleBuildingRecords.execute(params);
    },

    /** @param {object} data — nature spawns / free placement (no budget). */
    async placeBuildingRecord(data) {
      return repository.addRecord(data);
    },

    /** @param {string} instanceId */
    async getBuildingById(instanceId) {
      return repository.findById(instanceId);
    },

    /** @param {string} instanceId @param {Record<string, unknown>} fields */
    async updateBuildingFields(instanceId, fields) {
      return repository.updateFields(instanceId, fields);
    },

    /**
     * @param {{ instanceId: string, field: string, increment: number, condition?: { limit: number } | false }} params
     */
    async incrementBuildingField({ instanceId, field, increment, condition = false }) {
      return repository.incrementField(instanceId, field, increment, condition);
    },

    async listAllBuildingRows() {
      return repository.listAllRows();
    },

    /**
     * @param {string} instanceId
     * @param {string} key
     */
    async getBuildingField(instanceId, key) {
      const row = await repository.findById(instanceId);
      if (row && key in row) {
        return row[key];
      }

      const defaults = {
        stocks: createEmptyStocks(),
        pop: 0,
        roads: 0,
      };

      if (defaults[key] !== undefined) {
        return defaults[key];
      }

      return false;
    },

    /** Hard delete row only — prefer Parcels `syncRemovedBuilding` when adjacency matters. */
    async removeBuildingRecord(instanceId) {
      return repository.deleteById(instanceId);
    },

    /** @param {{ city: { size: number }, buildings: object[][] }} ctx */
    bindSceneBuildingGrid(ctx) {
      sceneInventory.bind(ctx);
    },

    /** @returns {string[]} */
    listSceneBuildingTypes() {
      return listSceneBuildingTypes.execute();
    },
  };
}

/** @type {ReturnType<typeof createConstructionContext> | null} */
let sharedConstruction = null;

export function getOrCreateConstructionContext() {
  if (!sharedConstruction) {
    sharedConstruction = createConstructionContext();
  }
  return sharedConstruction;
}

/** @internal Tests only */
export function resetConstructionContextForTests() {
  sharedConstruction = null;
  resetSceneBuildingInventoryBridgeForTests();
}
