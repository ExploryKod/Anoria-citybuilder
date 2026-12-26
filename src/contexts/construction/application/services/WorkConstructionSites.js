import { FIRST_HOUSES_SKILL } from '../../../../shared/population/socialCategoryCatalog.js';
import { crewFactsOf } from '../../../../shared/building-catalog/siteCrewQueries.js';
import {
  billOfDay, crewPower, goodsFromYard, hasWork, idleDay, isSiteFinished, missingGoods, needsOfSite, pointsDone, siteOrder, withGoods, workDay,
} from '../../domain/policies/SiteWorkPolicy.js';

/** Why a site did not move, the most telling reason first: a crew that came and could not work says more than the lack of another. */
const REASONS = ['money', 'goods', 'builders'];

/**
 * A day on the sites of the hamlet. The organisers of each construction company bring wood and stone to its yard; then, site after site, the amateurs (the founders at that post, the citizens of their free time) and the companies' builders who
 * have one of its trades come, up to the most it takes, fetch the goods it lacks and build. A company buys its goods and bills its work the same day; the amateurs work
 * for nothing. The Rust server plays the same day (anoria-rs/anoria-core/src/sites.rs).
 */
export class WorkConstructionSites {
  /**
   * @param {object} deps
   * @param {import('../ports/ConstructionSiteRepository.js').ConstructionSiteRepository} deps.sites
   * @param {() => Promise<{ amateurs: { builders: number, workPercent: number }, depots: Array<{ id: string, type: string, x: number, y: number, organisers: number, builders: Record<string, number>, yard: Record<string, number> }> }>} deps.listWorkforce
   * @param {import('../../../supply/application/services/SiteMaterials.js').SiteMaterials} deps.materials
   * @param {(site: object) => Promise<{ payer: { buildingId: string, accountKind: string | null } | null, city: number, own: number }>} deps.purseOf who pays a site's works now (null: the city), what the city can spend and what the payer can, in centimes
   * @param {(params: { site: object, depotId: string, payer: object | null, total: number, subsidy: number }) => Promise<void>} deps.billWork
   */
  constructor(deps) {
    this.deps = deps;
  }

  /** @param {{ turn: number }} params */
  async execute({ turn }) {
    const { sites, listWorkforce, materials } = this.deps;
    const { amateurs, depots } = await listWorkforce();
    for (const depot of depots) await this.#fillYard(depot);
    const open = (await sites.list()).filter((site) => site.workedTurn < turn && !isSiteFinished(site)).sort(siteOrder);
    const free = { ...amateurs };
    for (const site of open) {
      const day = { site: { ...site, builders: 0, crews: {}, trips: [] }, reasons: ['builders'] };
      await this.#sendAmateurs(day, free);
      for (const depot of depots) await this.#sendDepot(day, depot);
      // Nobody came: the goods may be missing too, and the companies hire no builder for a site they cannot supply.
      if (day.site.builders === 0 && day.reasons.length === 1 && !(await this.#canBeSupplied(day.site, day.site.withCompany ? depots : []))) day.reasons.push('goods');
      const waiting = day.site.builders > 0 ? null : REASONS.find((reason) => day.reasons.includes(reason));
      await sites.save({ ...(waiting === null ? { ...day.site, waiting } : idleDay(day.site, waiting)), workedTurn: turn });
    }
    for (const depot of depots) await materials.saveYard(depot.id, depot.yard);
  }

  /** What the organisers bring from the map around the yard, the good it has the least of first. It costs nothing: what is bought goes straight to a site. */
  async #fillYard(depot) {
    const { yardGoods, unitsPerOrganiser } = crewFactsOf(depot.type);
    let left = depot.organisers * unitsPerOrganiser;
    const goods = Object.keys(yardGoods).sort((a, b) => depot.yard[a] - depot.yard[b] || (a < b ? -1 : 1));
    for (const good of goods) {
      const units = await this.deps.materials.gatherAround(depot, good, Math.min(left, yardGoods[good] - depot.yard[good]));
      depot.yard = { ...depot.yard, [good]: depot.yard[good] + units };
      left -= units;
    }
  }

  /** Whether someone who came would have something to do: the amateurs, or a company with what its yard holds. */
  async #canBeSupplied(site, depots) {
    const { materials } = this.deps;
    if (hasWork(site, await materials.available(site, missingGoods(site), null))) return true;
    for (const depot of depots) {
      const loaded = withGoods(site, goodsFromYard(site, depot.yard));
      if (hasWork(loaded, await materials.available(loaded, missingGoods(loaded), depot.id))) return true;
    }
    return false;
  }

  async #sendAmateurs(day, free) {
    const { skills, maxBuilders } = needsOfSite(day.site);
    const builders = skills.includes(FIRST_HOUSES_SKILL) ? Math.min(free.builders, maxBuilders) : 0;
    if (builders === 0) return;
    const { materials } = this.deps;
    const available = await materials.available(day.site, missingGoods(day.site), null);
    if (!hasWork(day.site, available)) {
      day.reasons.push('goods');
      return;
    }
    const { site, fetched } = workDay(day.site, { power: crewPower(builders, free.workPercent), builders, available });
    const trips = await this.#fetch(site, fetched, null);
    free.builders -= builders;
    day.site = { ...site, trips };
  }

  async #sendDepot(day, depot) {
    const { skills, maxBuilders } = needsOfSite(day.site);
    const already = day.site.builders;
    const coming = {};
    let places = maxBuilders - already;
    for (const skill of skills) {
      const count = Math.min(depot.builders[skill] ?? 0, places);
      if (count > 0) coming[skill] = count;
      places -= count;
    }
    const builders = maxBuilders - already - places;
    if (builders === 0 || isSiteFinished(day.site)) return;
    const { materials, purseOf, billWork } = this.deps;
    const fromYard = goodsFromYard(day.site, depot.yard);
    const loaded = withGoods(day.site, fromYard);
    const available = await materials.available(loaded, missingGoods(loaded), depot.id);
    if (!hasWork(loaded, available)) {
      day.reasons.push('goods');
      return;
    }
    const worked = workDay(loaded, { power: crewPower(builders, 100), builders, available });
    const site = { ...worked.site, companyWork: day.site.companyWork + pointsDone(worked.site) - pointsDone(day.site) };
    const { total, subsidy } = billOfDay(day.site, site);
    const { payer, city, own } = await purseOf(site);
    if (payer === null ? city < total : city < subsidy || own < total - subsidy) {
      // The day cannot be paid: the company sends nobody
      day.reasons.push('money');
      return;
    }
    for (const [good, units] of Object.entries(fromYard)) depot.yard = { ...depot.yard, [good]: depot.yard[good] - units };
    const fromDepot = Object.entries(fromYard).map(([good, units]) => ({ good, units, x: depot.x, y: depot.y, by: depot.id }));
    const trips = [...day.site.trips, ...fromDepot, ...(await this.#fetch(site, worked.fetched, depot.id))];
    if (total > 0) await billWork({ site, depotId: depot.id, payer, total, subsidy });
    for (const [skill, count] of Object.entries(coming)) depot.builders[skill] -= count;
    day.site = { ...site, builders: already + builders, crews: { ...day.site.crews, [depot.id]: builders }, trips };
  }

  /** Takes the goods of a day where they are. @returns {Promise<Array<import('../../domain/policies/SiteWorkPolicy.js').SiteTrip>>} */
  async #fetch(site, fetched, buyerId) {
    const trips = [];
    for (const [good, units] of Object.entries(fetched)) {
      const places = await this.deps.materials.take({ site, good, units, buyerId });
      trips.push(...places.map((place) => ({ good, ...place, by: buyerId })));
    }
    return trips;
  }
}
