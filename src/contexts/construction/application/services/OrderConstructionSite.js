import { DEFAULT_SITE_PRIORITY } from '../../../../shared/construction-catalog/ConstructionSiteCatalog.js';
import { foundersCanBuild, kindOfSite, siteQuoteOf } from '../../../../shared/construction-catalog/constructionSiteQueries.js';
import { cityCostLeft, stampSite } from '../../domain/policies/SiteWorkPolicy.js';

/**
 * A building that takes time to build is ordered: its ground is kept, and the builders come from the next day on. Nothing is paid that day: the construction company bills its work as
 * it goes. The city must hold what is still to be billed on its sites, this one included; a building the founders can put up for nothing asks for no money.
 */
export class OrderConstructionSite {
  /**
   * @param {object} deps
   * @param {import('../ports/ConstructionSiteRepository.js').ConstructionSiteRepository} deps.sites
   * @param {() => Promise<number>} deps.cityCash centimes
   * @param {() => number} deps.daysPerMonth
   * @param {() => string} deps.activeHamletId
   */
  constructor(deps) {
    this.deps = deps;
  }

  /** @returns {Promise<{ ordered: boolean, quote: number }>} not ordered when the city does not have the money; `quote`: what the building costs, in euros */
  async execute({ city, instanceId, buildingType, x, y, width, height, rotationStep, price, turn }) {
    const { sites, cityCash, daysPerMonth, activeHamletId } = this.deps;
    const kind = kindOfSite({ type: buildingType, replaces: null });
    /** @type {import('../../domain/policies/SiteWorkPolicy.js').ConstructionSite} */
    const site = {
      id: instanceId, hamletId: activeHamletId(), type: buildingType, x, y, rotationStep, width, height, price,
      // What the founders can build stays free until the player calls a company in
      withCompany: !foundersCanBuild(kind),
      replaces: null, payer: null, subsidyPercent: 0,
      quote: siteQuoteOf(kind, { tiles: width * height, price, daysPerMonth: daysPerMonth() }),
      orderedTurn: turn, workedTurn: turn, priority: DEFAULT_SITE_PRIORITY, goods: {}, workDone: 0, effort: 0, companyWork: 0, builders: 0, crews: {}, trips: [], waiting: null,
    };
    if (site.withCompany) {
      const toBill = [...(await sites.list()).filter((one) => one.withCompany), site].reduce((sum, one) => sum + cityCostLeft(one), 0);
      if ((await cityCash()) < toBill) return { ordered: false, quote: site.quote };
    }
    await sites.save(site);
    stampSite(city, site);
    return { ordered: true, quote: site.quote };
  }
}
