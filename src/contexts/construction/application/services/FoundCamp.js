import { createBuildingInstanceId } from '../../../../shared/building-identity/index.js';
import { stampBuildingFootprint } from '../../domain/policies/FootprintAvailabilityPolicy.js';
import { findCampSite } from '../../domain/policies/OpenGroundPolicy.js';
import { newBuildingRecord } from './PlaceBuildingAtTile.js';

/**
 * A new game starts with the founders' camp standing: it is chosen a spot, written and stamped on the map. The founders put it up themselves, so nothing is paid.
 */
export class FoundCamp {
  /**
   * @param {object} deps
   * @param {(data: object) => Promise<{ success: boolean, error?: string }>} deps.addRecord
   * @param {(buildingType: string) => object} deps.getDefaultEmployees
   * @param {Record<string, object>} deps.assetCatalog
   */
  constructor({ addRecord, getDefaultEmployees, assetCatalog }) {
    this.addRecord = addRecord;
    this.getDefaultEmployees = getDefaultEmployees;
    this.assetCatalog = assetCatalog;
  }

  /**
   * @param {{ city: object, camp: { buildingType: string, founders: number }, gameTurn: number }} params
   * @returns {Promise<{ instanceId: string, x: number, y: number }>}
   */
  async execute({ city, camp: { buildingType, founders }, gameTurn }) {
    const { x, y } = findCampSite({ city, buildingType, assetCatalog: this.assetCatalog, people: founders });
    const record = newBuildingRecord({
      instanceId: createBuildingInstanceId(),
      buildingType,
      x,
      y,
      gameTurn,
      price: 0,
      rotationStep: 0,
      assetCatalog: this.assetCatalog,
      employees: this.getDefaultEmployees(buildingType),
    });
    const written = await this.addRecord(record);
    if (!written.success) throw new Error(`[founding camp] the camp could not be written: ${written.error}`);
    stampBuildingFootprint(city, x, y, record.footprintWidth, buildingType, record.instanceId, { footprintHeight: record.footprintHeight });
    return { instanceId: record.instanceId, x, y };
  }
}
