import { companiesOf, nextFreeCompanyId } from '../../../../shared/building-catalog/buildingCompanies.js';
import { stampBuildingFootprint } from '../../domain/policies/FootprintAvailabilityPolicy.js';
import { clearSite, isSiteFinished, siteOrder } from '../../domain/policies/SiteWorkPolicy.js';
import { FIRST_HOUSE_LEVEL, isTent } from '../../../../shared/building-identity/houseLevel.js';
import { newBuildingRecord } from './PlaceBuildingAtTile.js';

/** The sites whose work is done become buildings: the record a placement writes, on the ground the site kept, worth what the site cost. A tent whose works are done is a real house from that day: its people stay. */
export class DeliverFinishedSites {
  /**
   * @param {object} deps
   * @param {import('../ports/ConstructionSiteRepository.js').ConstructionSiteRepository} deps.sites
   * @param {import('../ports/ConstructionBuildingRepository.js').ConstructionBuildingRepository} deps.buildings
   * @param {(params: { turn: number, site: object }) => Promise<void>} deps.recordDelivery
   * @param {(buildingType: string) => object} deps.getDefaultEmployees
   * @param {object} deps.assetCatalog
   */
  constructor(deps) {
    this.deps = deps;
  }

  /**
   * @param {{ city: object, turn: number }} params
   * @returns {Promise<Array<{ instanceId: string, buildingType: string, x: number, y: number, replaced: boolean }>>} the buildings that stand from today; `replaced`: a tent that became a house
   */
  async execute({ city, turn }) {
    const { sites, buildings, recordDelivery, getDefaultEmployees, assetCatalog } = this.deps;
    const delivered = [];
    for (const site of (await sites.list()).filter(isSiteFinished).sort(siteOrder)) {
      const { id: instanceId, type: buildingType, x, y, rotationStep, width, height, price } = site;
      if (site.replaces !== null) {
        const tent = await buildings.findById(site.replaces);
        if (!tent || !isTent(tent)) throw new Error(`[sites] the works of the site ${instanceId} are done, and ${site.replaces} is no tent`);
        await buildings.updateFields(site.replaces, { level: FIRST_HOUSE_LEVEL });
        await recordDelivery({ turn, site });
        await sites.remove(instanceId);
        delivered.push({ instanceId: site.replaces, buildingType, x, y, replaced: true });
        continue;
      }
      const record = newBuildingRecord({ instanceId, buildingType, x, y, gameTurn: turn, price, rotationStep, assetCatalog, employees: getDefaultEmployees(buildingType) });
      if (companiesOf(buildingType)) {
        const standing = (await buildings.listAllRows()).filter((row) => row.type === buildingType);
        record.companyId = nextFreeCompanyId(buildingType, standing.map((row) => row.companyId));
      }
      const added = await buildings.addRecord(record);
      if (!added.success) throw new Error(`[sites] the building of the site ${instanceId} ("${buildingType}") could not be given its record: ${added.error}`);
      await recordDelivery({ turn, site });
      await sites.remove(instanceId);
      clearSite(city, site);
      stampBuildingFootprint(city, x, y, width, buildingType, instanceId, { footprintHeight: height, placementRotationStep: rotationStep });
      delivered.push({ instanceId, buildingType, x, y, replaced: false });
    }
    return delivered;
  }
}
