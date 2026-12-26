import { clearSite, isSiteFinished, missingGoods, siteOrder, unusedGoods } from '../../domain/policies/SiteWorkPolicy.js';

/** A site is given up: the goods it had not used go to the city's other sites that lack them. What was billed for it is lost; the rest of the quote is never asked for. */
export class CancelConstructionSite {
  /**
   * @param {object} deps
   * @param {import('../ports/ConstructionSiteRepository.js').ConstructionSiteRepository} deps.sites
   * @param {(params: { turn: number, site: object }) => Promise<void>} deps.recordAbandon
   * @param {(params: { turn: number, site: object, good: string, units: number, from: string }) => Promise<void>} deps.recordReuse
   */
  constructor(deps) {
    this.deps = deps;
  }

  /** @param {{ city: object, id: string, turn: number }} params */
  async execute({ city, id, turn }) {
    const { sites, recordAbandon, recordReuse } = this.deps;
    const site = await sites.findById(id);
    if (!site) throw new Error(`[sites] there is no construction site ${id} to give up`);
    if (isSiteFinished(site)) throw new Error(`[sites] the site ${id} is finished: its building is about to stand`);
    const unused = unusedGoods(site);
    await recordAbandon({ turn, site });
    await sites.remove(id);
    clearSite(city, site);
    for (const other of (await sites.list()).filter(({ payer }) => payer === null).sort(siteOrder)) {
      const goods = { ...other.goods };
      for (const { good, missing } of missingGoods(other)) {
        const units = Math.min(missing, unused[good] ?? 0);
        if (units === 0) continue;
        unused[good] -= units;
        goods[good] = (goods[good] ?? 0) + units;
        await recordReuse({ turn, site: other, good, units, from: id });
      }
      await sites.save({ ...other, goods });
    }
  }
}
