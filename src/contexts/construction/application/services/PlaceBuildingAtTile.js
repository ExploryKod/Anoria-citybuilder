import { createBuildingInstanceId } from '../../../../shared/building-identity/index.js';
import { createEmptyStocks } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { siteKindOf } from '../../../../shared/construction-catalog/constructionSiteQueries.js';
import {
  canPlaceBuildingAtTile,
  isRoadBuildingType,
  resolveFootprintDimensions,
  stampBuildingFootprint,
} from '../../domain/policies/FootprintAvailabilityPolicy.js';

/**
 * The record of a building as it is first written, before the repository gives it what its kind asks (solidity, level).
 * @param {{ instanceId: string, buildingType: string, x: number, y: number, gameTurn: number, price: number, rotationStep: number, assetCatalog: object, employees: object }} params
 */
export function newBuildingRecord({ instanceId, buildingType, x, y, gameTurn, price, rotationStep, assetCatalog, employees }) {
  const { width, height, gridSize } = resolveFootprintDimensions(assetCatalog, buildingType, rotationStep);
  return {
    instanceId,
    type: buildingType,
    category: 'construction',
    stocks: createEmptyStocks(),
    gameTurn,
    isBuilding: true,
    roads: 0,
    stage: 0,
    stageName: '',
    price,
    maintenance: 0,
    x,
    y,
    gridSize,
    footprintWidth: width,
    footprintHeight: height,
    placementRotationStep: rotationStep,
    employees,
  };
}

/**
 * Player placement: footprint checks → reclaim ghosts → pay → stamp city tiles. A building that takes time to build (ConstructionSiteCatalog) opens a site instead of standing at once.
 * Presentation (scene.update, employment, multiplayer, toasts) stays at the call site.
 */
export class PlaceBuildingAtTile {
  /**
   * @param {object} deps
   * @param {(data: object) => Promise<object>} deps.placeBuildingWithPayment
   * @param {(params: { city: object, x: number, y: number, gridSize?: number }) => Promise<string[]>} deps.reclaimStaleBuildingRecords
   * @param {(buildingType: string) => object} deps.getDefaultEmployees
   * @param {() => Promise<unknown>} deps.awaitBudgetReady
   * @param {Record<string, { price?: number, gridSize?: number }>} deps.assetCatalog
   * @param {(buildingId: string, catalog: object) => number | null | undefined} deps.getAssetPrice
   * @param {(params: { city: object, instanceId: string, buildingType: string, x: number, y: number, width: number, height: number, rotationStep: number, price: number, turn: number }) => Promise<{ ordered: boolean, quote: number }>} deps.orderSite not ordered when the city cannot pay the quote
   * @param {(params: { city: object, x: number, y: number, buildingType: string, assetCatalog: object }) => { ok: boolean, reason?: string }} [deps.validatePlacement]
   */
  constructor({
    placeBuildingWithPayment,
    orderSite,
    reclaimStaleBuildingRecords,
    getDefaultEmployees,
    awaitBudgetReady,
    assetCatalog,
    getAssetPrice,
    validatePlacement = null,
  }) {
    this.placeBuildingWithPayment = placeBuildingWithPayment;
    this.orderSite = orderSite;
    this.reclaimStaleBuildingRecords = reclaimStaleBuildingRecords;
    this.getDefaultEmployees = getDefaultEmployees;
    this.awaitBudgetReady = awaitBudgetReady;
    this.assetCatalog = assetCatalog;
    this.getAssetPrice = getAssetPrice;
    this.validatePlacement = validatePlacement;
    this.pendingPlacements = new Set();
  }

  /**
   * @param {object} params
   * @param {{ size: number, tiles: object[][] }} params.city
   * @param {number} params.x
   * @param {number} params.y
   * @param {string} params.buildingType
   * @param {number} params.gameTurn
   * @param {number} [params.placementRotationStep]
   * @param {boolean} [params.immediate] the map editor: the building stands at once, whatever it is
   * @returns {Promise<{
   *   success: boolean,
   *   reason?: string,
   *   buildingType: string,
   *   price?: number,
   *   instanceId?: string,
   *   site?: boolean,
   *   gridSize?: number,
   * }>}
   */
  async execute({ city, x, y, buildingType, gameTurn, placementRotationStep = 0, immediate = false }) {
    const normalizedRotationStep = ((placementRotationStep % 4) + 4) % 4;
    const placement = canPlaceBuildingAtTile({
      city,
      x,
      y,
      buildingType,
      assetCatalog: this.assetCatalog,
      rotationStep: normalizedRotationStep,
    });
    if (!placement.ok) {
      return {
        success: false,
        reason: placement.reason || 'area_not_available',
        buildingType,
      };
    }

    if (this.validatePlacement) {
      const extra = this.validatePlacement({
        city,
        x,
        y,
        buildingType,
        assetCatalog: this.assetCatalog,
        rotationStep: normalizedRotationStep,
      });
      if (!extra.ok) {
        return {
          success: false,
          reason: extra.reason || 'placement_not_allowed',
          buildingType,
        };
      }
    }

    const { gridSize, footprintWidth, footprintHeight } = placement;
    const tile = city.tiles?.[x]?.[y];
    const isRoadTool = isRoadBuildingType(buildingType);
    const canPlaceRoad =
      isRoadTool && (!tile?.buildingId || isRoadBuildingType(tile?.buildingId));

    const placementKey = `${x}-${y}`;
    if (this.pendingPlacements.has(placementKey)) {
      console.warn('[Construction] Building placement already in progress:', placementKey);
      return { success: false, reason: 'in_progress', buildingType };
    }

    this.pendingPlacements.add(placementKey);
    const stuckTimer = setTimeout(() => {
      if (this.pendingPlacements.has(placementKey)) {
        console.warn('[Construction] Clearing stuck pending placement for:', placementKey);
        this.pendingPlacements.delete(placementKey);
      }
    }, 10000);

    try {
      await this.awaitBudgetReady();

      if (tile?.buildingId && !canPlaceRoad) {
        return { success: false, reason: 'building_already_exists', buildingType };
      }

      const reclaimedIds = await this.reclaimStaleBuildingRecords({
        city,
        x,
        y,
        gridSize,
      });
      if (reclaimedIds.length > 0) {
        console.info('[Construction] Reclaimed stale Dexie rows before placement:', reclaimedIds);
      }

      const price = this.getAssetPrice(buildingType, this.assetCatalog) || 0;
      const instanceId = createBuildingInstanceId();

      if (!immediate && siteKindOf(buildingType) !== null) {
        const { ordered, quote } = await this.orderSite({
          city, instanceId, buildingType, x, y, width: footprintWidth, height: footprintHeight, rotationStep: normalizedRotationStep, price, turn: gameTurn,
        });
        if (!ordered) return { success: false, reason: 'insufficient_funds', buildingType, price: quote };
        return { success: true, site: true, buildingType, price: quote, instanceId, gridSize };
      }

      const dbHouseData = newBuildingRecord({
        instanceId,
        buildingType,
        x,
        y,
        gameTurn,
        price,
        rotationStep: normalizedRotationStep,
        assetCatalog: this.assetCatalog,
        employees: this.getDefaultEmployees(buildingType),
      });

      const paymentResult = await this.placeBuildingWithPayment(dbHouseData);

      if (!paymentResult.success && paymentResult.reason === 'duplicate') {
        return { success: false, reason: 'building_already_exists', buildingType, price };
      }

      if (!paymentResult.success) {
        return {
          success: false,
          reason: paymentResult.reason || 'database_error',
          buildingType,
          price,
        };
      }

      const placedInstanceId = paymentResult.instanceId ?? instanceId;
      stampBuildingFootprint(city, x, y, footprintWidth, buildingType, placedInstanceId, {
        footprintHeight,
        placementRotationStep: normalizedRotationStep,
      });

      return {
        success: true,
        buildingType,
        price,
        instanceId: placedInstanceId,
        gridSize,
      };
    } catch (placementError) {
      console.error('[Construction] Building placement failed:', placementError);
      return { success: false, reason: 'persistence_conflict', buildingType };
    } finally {
      clearTimeout(stuckTimer);
      this.pendingPlacements.delete(placementKey);
    }
  }
}
