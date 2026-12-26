import { SITE_GOOD_VALUES } from '../../../../shared/construction-catalog/ConstructionSiteCatalog.js';
import { WORK_IN_PROGRESS_ACCOUNT, constructionAccountOf, constructionLegs, constructionOf } from '../../domain/policies/ConstructionAccountPolicy.js';

/** What a line of a site paid for, on its `resource`: a good, or this, the bill of a construction company. */
export const WORKS = 'works';

/**
 * What a construction site costs the city, day after day, on the works in progress (231): the bills of the construction companies, the goods bought for the founders who build and the
 * value of those they take from the map. The building
 * delivered, all of it goes to the account of the building; a site given up is a loss. The daily lines are written by the server too (anoria-rs/anoria-core/src/sites.rs).
 */
export class RecordSiteCosts {
  /**
   * @param {object} deps
   * @param {(line: object) => Promise<{ recorded: boolean, reason?: string }>} deps.recordLedgerEntry
   * @param {() => Promise<ReadonlyArray<object>>} deps.getJournalEntries
   * @param {() => Promise<boolean>} deps.ownerStands
   */
  constructor(deps) {
    this.deps = deps;
  }

  /**
   * A day's work of a construction company, billed to the city and paid at once: the city's works in progress, the company's sale.
   * @param {{ turn: number, site: { id: string, type: string }, depotId: string, centimes: number }} params no more than the city holds
   */
  async billWork({ turn, site, depotId, centimes }) {
    const key = `site:${turn}:${site.id}:${WORKS}:${depotId}`;
    if (!(await this.#spend({ turn, site, centimes, resource: WORKS, key, counterpartyBuildingId: depotId }))) {
      throw new Error(`[sites] the city could not pay the ${centimes} centimes of work it had the money for`);
    }
    await this.#must({
      turn, type: 'works_revenue', amount: centimes / 100, description: constructionOf(site.type),
      buildingInstanceId: depotId, accountBuildingId: depotId, accountKind: null, transactionId: key, businessKey: `${key}:works_revenue`,
    });
  }

  /** @param {{ turn: number, site: object, hubId: string, good: string, units: number, unitPrice: number, buyerId: string | null }} params `buyerId`: the company that buys them, null for the city */
  async buyGoods({ turn, site, hubId, good, units, unitPrice, buyerId }) {
    const centimes = units * Math.round(unitPrice * 100);
    if (centimes === 0) return;
    const key = `site:${turn}:${site.id}:${good}:${hubId}${buyerId ? `:${buyerId}` : ''}`;
    if (buyerId) {
      await this.#must({
        turn, type: 'producer_purchase', amount: centimes / 100, description: `Matériaux de chantier (${units} unités)`, resource: good,
        buildingInstanceId: buyerId, accountBuildingId: buyerId, accountKind: null, counterpartyBuildingId: hubId, transactionId: key, businessKey: key,
      });
    } else if (!(await this.#spend({ turn, site, centimes, resource: good, key, counterpartyBuildingId: hubId }))) {
      throw new Error(`[sites] the city could not pay ${centimes} centimes of "${good}" it had the money for`);
    }
    await this.#must({
      turn, type: 'producer_revenue', amount: centimes / 100, description: `Vente à un chantier (${units} unités)`,
      buildingInstanceId: hubId, accountBuildingId: hubId, accountKind: null, transactionId: key, businessKey: `${key}:producer_revenue`,
    });
  }

  /** What was taken from the map costs nothing and is worth something: the city's own production. Goods another site gave up (`from`) come the same way.
   * @param {{ turn: number, site: object, good: string, units: number, from?: string }} params */
  async valueGathered({ turn, site, good, units, from = 'map' }) {
    if (!(SITE_GOOD_VALUES[good] >= 0)) throw new Error(`[sites] the catalog gives no value to "${good}" (SITE_GOOD_VALUES)`);
    const centimes = units * Math.round(SITE_GOOD_VALUES[good] * 100);
    if (centimes === 0) return;
    await this.#must({ turn, type: 'od_site_materials', amount: centimes / 100, description: constructionOf(site.type), buildingInstanceId: site.id, resource: good, businessKey: `site:${turn}:${site.id}:${good}:${from}` });
  }

  /** The building stands: what the site cost becomes its value. @param {{ turn: number, site: object }} params */
  async deliver({ turn, site }) {
    const account = constructionAccountOf({ description: constructionOf(site.type), ownerStands: await this.deps.ownerStands() });
    await this.#close({ turn, site, type: 'od_site_delivered', account });
  }

  /** The site is given up: what was spent on it is lost. @param {{ turn: number, site: object }} params */
  async abandon({ turn, site }) {
    await this.#close({ turn, site, type: 'od_site_abandoned', account: '675' });
  }

  async #close({ turn, site, type, account }) {
    let centimes = 0;
    for (const entry of await this.deps.getJournalEntries()) {
      // A purged year keeps what each building cost.
      if (entry.type === 'year_closing') centimes += Math.round((entry.closing.constructions?.[site.id]?.cost ?? 0) * 100);
      if (entry.buildingInstanceId !== site.id || !entry.legs) continue;
      for (const leg of entry.legs) if (leg.account === WORK_IN_PROGRESS_ACCOUNT) centimes += leg.debit - leg.credit;
    }
    if (centimes === 0) return;
    const legs = [{ account, debit: centimes, credit: 0 }, { account: WORK_IN_PROGRESS_ACCOUNT, debit: 0, credit: centimes }];
    await this.#must({ turn, type, amount: Math.abs(centimes) / 100, description: constructionOf(site.type), buildingInstanceId: site.id, legs, businessKey: `${type}:${site.id}` });
  }

  async #spend({ turn, site, centimes, resource, key, counterpartyBuildingId = null }) {
    const result = await this.deps.recordLedgerEntry({
      turn, type: 'construction', amount: centimes / 100, description: constructionOf(site.type), buildingInstanceId: site.id, resource, counterpartyBuildingId,
      transactionId: key, businessKey: key, legs: constructionLegs(WORK_IN_PROGRESS_ACCOUNT, centimes / 100),
    });
    if (!result.recorded && result.reason !== 'treasury_insufficient') throw new Error(`[sites] the line ${key} was not recorded: ${result.reason}`);
    return result.recorded;
  }

  async #must(line) {
    const result = await this.deps.recordLedgerEntry(line);
    if (!result.recorded) throw new Error(`[sites] the ${line.type} line "${line.description}" was not recorded: ${result.reason}`);
  }
}
