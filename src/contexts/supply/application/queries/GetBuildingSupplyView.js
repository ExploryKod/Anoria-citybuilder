/**
 * Query (CQRS read): Supply view for info panel / UI.
 * Flat DTO — French copy stays in presentation (game.js).
 *
 * Market « maisons à portée » uses neighbor houses (legacy feature), not Manhattan.
 * isBuying / isCollecting are gated by OperationalGatePolicy (route + staff).
 */
import { isOperational } from '../../domain/policies/OperationalGatePolicy.js';
import { hasResourceRole, getConsumptionModeForRole, getResourceRoles, listRoleEntries, requireRangeForRole } from '../../domain/policies/ResourceRolePolicy.js';
import { findBuildingsWithRoleInRange } from '../../domain/policies/ResourceRangePolicy.js';

export class GetBuildingSupplyView {
  /**
   * @param {import('../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} supplyBuildingRepository
   */
  constructor(supplyBuildingRepository) {
    this.supplyBuildingRepository = supplyBuildingRepository;
  }

  /**
   * @param {string} buildingId
   * @returns {Promise<object | null>}
   */
  async execute(buildingId) {
    return this.#build(buildingId, { withReach: true });
  }

  /**
   * The same view without the two fields that cost a scan to compute (`hubLinks`, `hasHousesNearby`: a read of the hub of each link, and of the whole building table
   * for each market). What draws the map's activity sprites (scene.js) reads neither, and asks for every building at every sweep of the scene. The two fields are
   * absent from what it returns, not filled with a stand-in: whoever needs them asks `execute`.
   * @param {string} buildingId
   * @returns {Promise<object | null>}
   */
  async executeActivity(buildingId) {
    return this.#build(buildingId, { withReach: false });
  }

  /**
   * @param {string} buildingId
   * @param {{ withReach: boolean }} options whether to compute `hubLinks` and `hasHousesNearby`
   * @returns {Promise<object | null>}
   */
  async #build(buildingId, { withReach }) {
    if (!buildingId) return null;

    const view = await this.supplyBuildingRepository.findSupplyView(buildingId);
    if (!view) return null;

    const snapshot = await this.supplyBuildingRepository.findById(buildingId);
    const operational =
      snapshot &&
      isOperational({
        type: snapshot.type,
        roadCount: snapshot.roadCount,
        worker: snapshot.worker,
        workerNeed: snapshot.workerNeed,
      });

    const kind = classifySupplyKind(view.type);
    const base = {
      buildingId: view.id,
      kind,
      type: view.type,
      stocks: { ...view.stocks },
      maxStock: view.maxStock,
      // Workers assigned but sick, so not working (`employees.absentSources`, counted by the worker distribution).
      absentWorkers: snapshot ? snapshot.absentWorkers : null,
      // The step of its production cycle a producer is on (its `cycle` in the catalog), for the graphics.
      cycleStep: currentCycleStep(view),
      // When goods last really moved through it: the activity icons follow this, not a schedule.
      lastTransaction: view.lastTransaction ? { ...view.lastTransaction } : null,
      // A sale window that closed with goods unsold: the map shows it for a moment.
      lastFailedSale: view.lastFailedSale ? { ...view.lastFailedSale } : null,
      // Whether a recipe is currently stuck waiting for its own input — a live state, not a monthly event.
      activityShortfall: view.activityShortfall ? { ...view.activityShortfall } : null,
    };

    if (kind === 'market') {
      return {
        ...base,
        isBuying: operational === true && view.isBuying,
        unmetDemand: view.unmetDemand,
        noFarmsNearby: view.noSourcesNearby,
        marketTooFar: view.distributorTooFar,
        ...(withReach && {
          // Which hub each thing it distributes is drawn from (or none), as the catalog's hub links resolved it.
          hubLinks: await this.#resolveHubLinks(view.type, snapshot),
          // Whether a house it serves stands within the reach its catalog gives it (infinite for a stall or a tank), road-connected, as the cycle asks.
          hasHousesNearby: await this.#hasConsumerInReach(view),
        }),
      };
    }

    if (kind === 'house') {
      return {
        ...base,
        marketTooFar: view.distributorTooFar,
      };
    }

    if (kind === 'farm') {
      return {
        ...base,
        salesToMarket: [...view.salesToDistributor],
        salesToHub: [...view.salesToHub],
        soldToHub: view.collectedByHub,
      };
    }

    if (kind === 'hub') {
      return {
        ...base,
        isCollecting: operational === true && view.isCollecting,
        lastCollection: view.lastCollection ? { ...view.lastCollection } : null,
        lastImport: view.lastImport ? { ...view.lastImport } : null,
        lastImportDetails: view.lastImportDetails
          ? { ...view.lastImportDetails }
          : null,
      };
    }

    return base;
  }

  /**
   * Whether a distributor has a consumer of what it hands out within its own reach: the distributor's catalog `range` (infinite for a stall or
   * a water tank, so any road-connected house of the map counts), read the way the distribution cycle reads it (see RunCityResourceCycle.js), never
   * from the buildings standing next to it.
   * @param {{ type: string, x: number | null, y: number | null }} view the distributor
   * @returns {Promise<boolean>}
   */
  async #hasConsumerInReach(view) {
    const [entry] = listRoleEntries(view.type, 'distributor');
    const rows = await this.supplyBuildingRepository.listAllBuildingRows();
    return (
      findBuildingsWithRoleInRange(view, rows, {
        role: 'consumer',
        category: entry.categories,
        maxDistance: requireRangeForRole(view.type, 'distributor', entry.categories[0]),
      }).length > 0
    );
  }

  /**
   * For each thing a distributor hands out that names a hub link: the goods, and the hub it is
   * linked to now (its type and id), or none.
   * @param {string} type
   * @param {object | null} snapshot The building's own row.
   * @returns {Promise<Array<{ categories: string[], hubId: string | null, hubType: string | null }>>}
   */
  async #resolveHubLinks(type, snapshot) {
    const links = [];
    for (const entry of listRoleEntries(type, 'distributor')) {
      const field = entry.hubLink?.sourceLinkField;
      if (!field) continue;
      const hubId = snapshot?.[field] ?? null;
      const hub = hubId ? await this.supplyBuildingRepository.findById(hubId) : null;
      links.push({ categories: [...entry.categories], hubId: hub ? hubId : null, hubType: hub?.type ?? null });
    }
    return links;
  }
}

/**
 * @param {string} type
 * @returns {'market' | 'service' | 'hub' | 'farm' | 'house' | 'other'}
 *   UI/DTO vocabulary kept as-is for presentation compatibility — derived
 *   from the type's declarative resourceRoles (see ResourceRolePolicy.js),
 *   not a name-string match. A 'distributor' role splits into two kinds by
 *   its `consumption` mode: 'market' moves a depleting numeric stock
 *   (Market-Stall selling food), 'service' just marks nearby consumers
 *   "served this period" with no stock at all (the water tank's water, School,
 *   Doctor, ... — see DistributeResourceToConsumers.js) — these need very
 *   different info-panel content (no stock to show, no buying-period
 *   state), previously both silently routed to the market panel.
 */
export function classifySupplyKind(type) {
  if (hasResourceRole(type, 'distributor')) {
    return getConsumptionModeForRole(type, 'distributor') === 'flag' ? 'service' : 'market';
  }
  if (hasResourceRole(type, 'hub')) return 'hub';
  // A house both consumes and gathers, so consumers are classified before producers.
  if (hasResourceRole(type, 'consumer')) return 'house';
  if (hasResourceRole(type, 'producer')) return 'farm';
  return 'other';
}

/** The id of the step a producer's cycle awaits, or null when it has no cycle. */
function currentCycleStep(view) {
  const entry = getResourceRoles(view.type).find((candidate) => candidate.role === 'producer' && candidate.cycle);
  if (!entry) return null;
  const index = view.cycleState?.[entry.categories[0]]?.index ?? 0;
  return entry.cycle[index]?.id ?? null;
}
