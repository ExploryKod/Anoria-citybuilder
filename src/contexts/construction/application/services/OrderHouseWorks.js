import { v4 as uuidv4 } from 'uuid';
import { DEFAULT_SITE_PRIORITY, HOUSE_SITE_KIND } from '../../../../shared/construction-catalog/ConstructionSiteCatalog.js';
import { siteQuoteOf } from '../../../../shared/construction-catalog/constructionSiteQueries.js';
import { HOUSE_LAND_PRICE_PER_TILE } from '../../../../shared/accounting-catalog/HousingFinanceCatalog.js';
import { isTent } from '../../../../shared/building-identity/houseLevel.js';
import { cityCostLeft, payerCostLeft } from '../../domain/policies/SiteWorkPolicy.js';

/**
 * The real house that takes the place of a tent: its ground is bought from the city the day it is ordered, and the works are billed as they go (docs/gameplay/TENTS_AND_HOUSES.md).
 * The people stay in the tent until the house stands.
 */
export class OrderHouseWorks {
  /**
   * @param {object} deps
   * @param {import('../ports/ConstructionSiteRepository.js').ConstructionSiteRepository} deps.sites
   * @param {(houseId: string) => Promise<object | null | undefined>} deps.findBuilding
   * @param {(buildingType: string) => number} deps.priceOf the catalog's price, in euros
   * @param {() => number} deps.daysPerMonth
   * @param {() => string} deps.activeHamletId
   */
  constructor(deps) {
    this.deps = deps;
  }

  /**
   * What a real house would cost in the place of a tent, in centimes.
   * @param {{ houseId: string, subsidyPercent: number }} params
   * @returns {Promise<{ house: object, land: number, works: number, subsidy: number, own: number }>} `own`: all the payer owes, the land and the works less the city's share
   */
  async quote({ houseId, subsidyPercent }) {
    if (!Number.isInteger(subsidyPercent) || subsidyPercent < 0 || subsidyPercent > 100) throw new Error(`[sites] the city's share of the works is a percentage, got ${subsidyPercent}`);
    const house = await this.deps.findBuilding(houseId);
    if (!house) throw new Error(`[sites] there is no house ${houseId}`);
    if (!isTent(house)) throw new Error(`[sites] ${houseId} is no tent: there is no house to build in its place`);
    const tiles = house.footprintWidth * house.footprintHeight;
    if (!Number.isInteger(tiles) || tiles < 1) throw new Error(`[sites] the tent ${houseId} does not say the tiles it stands on`);
    if (!Number.isInteger(house.placementRotationStep)) throw new Error(`[sites] the tent ${houseId} does not say how it is turned`);
    const works = Math.round(siteQuoteOf(HOUSE_SITE_KIND, { tiles, price: this.deps.priceOf(house.type), daysPerMonth: this.deps.daysPerMonth() }) * 100);
    const subsidy = Math.floor((works * subsidyPercent) / 100);
    const land = Math.round(tiles * HOUSE_LAND_PRICE_PER_TILE * 100);
    return { house, land, works, subsidy, own: land + works - subsidy };
  }

  /** What the sites already ordered will still cost, in centimes. @param {{ buildingId: string } | null} payer null for the city, its shares of the others' works included */
  async stillToPay(payer) {
    const all = await this.deps.sites.list();
    if (payer === null) return all.filter((site) => site.withCompany).reduce((sum, site) => sum + cityCostLeft(site), 0);
    return all.filter((site) => site.payer?.buildingId === payer.buildingId && site.payer.accountKind === payer.accountKind).reduce((sum, site) => sum + payerCostLeft(site), 0);
  }

  /** The works under way in the place of a tent. @param {string} houseId @returns {Promise<object | null>} */
  async worksOf(houseId) {
    return (await this.deps.sites.list()).find((site) => site.replaces === houseId) ?? null;
  }

  /** Opens the site; the ground is paid by who asks. @param {{ houseId: string, payer: { buildingId: string, accountKind: string }, subsidyPercent: number, turn: number }} params @returns {Promise<object>} the site */
  async execute({ houseId, payer, subsidyPercent, turn }) {
    if (await this.worksOf(houseId)) throw new Error(`[sites] a house is already being built in the place of the tent ${houseId}`);
    const { house, works } = await this.quote({ houseId, subsidyPercent });
    const site = {
      id: uuidv4(), hamletId: this.deps.activeHamletId(), type: house.type, x: house.x, y: house.y, rotationStep: house.placementRotationStep, width: house.footprintWidth, height: house.footprintHeight,
      price: this.deps.priceOf(house.type), withCompany: true, replaces: houseId, payer, subsidyPercent, quote: works / 100,
      orderedTurn: turn, workedTurn: turn, priority: DEFAULT_SITE_PRIORITY, goods: {}, workDone: 0, effort: 0, companyWork: 0, builders: 0, crews: {}, trips: [], waiting: null,
    };
    await this.deps.sites.save(site);
    return site;
  }
}
