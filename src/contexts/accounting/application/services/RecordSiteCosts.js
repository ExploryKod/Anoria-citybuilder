import { SITE_GOOD_VALUES } from '../../../../shared/construction-catalog/ConstructionSiteCatalog.js';
import { PERSONAL_ACCOUNT } from '../../domain/policies/AccountKeyPolicy.js';
import { WORK_IN_PROGRESS_ACCOUNT, constructionAccountOf, constructionLegs, constructionOf } from '../../domain/policies/ConstructionAccountPolicy.js';

/** What a line of a site paid for, on its `resource`: a good, or this, the bill of a construction company. */
export const WORKS = 'works';

/**
 * What a construction site costs, day after day. When the city pays, it is on its works in progress (231): the bills of the construction companies, the goods bought for the founders who build and the
 * value of those they take from the map. The building
 * delivered, all of it goes to the account of the building; a site given up is a loss. A real house that takes the place of a tent may be paid by the property company or by the household
 * (the city then lends it the money as the works go, and gives its share of them): its lines name the house, not the site. The daily lines are written by the server too (anoria-rs/anoria-core/src/sites.rs).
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
   * A day's work of a construction company, billed and paid at once: the works in progress of whoever pays them, the company's sale.
   * @param {{ turn: number, site: { id: string, type: string }, depotId: string, payer: { buildingId: string, accountKind: string | null } | null, total: number, subsidy: number }} params
   *   centimes, no more than there is; `payer`: null for the city; `subsidy`: the city's share when somebody else pays
   */
  async billWork({ turn, site, depotId, payer, total, subsidy }) {
    const key = `site:${turn}:${site.id}:${WORKS}:${depotId}`;
    if (payer === null) {
      if (!(await this.#spend({ turn, site, centimes: total, resource: WORKS, key, counterpartyBuildingId: depotId }))) {
        throw new Error(`[sites] the city could not pay the ${total} centimes of work it had the money for`);
      }
    } else {
      await this.#payWorks({ turn, site, depotId, payer, own: total - subsidy, subsidy, key });
    }
    await this.#must({
      turn, type: 'works_revenue', amount: total / 100, description: constructionOf(site.type),
      buildingInstanceId: depotId, accountBuildingId: depotId, accountKind: null, transactionId: key, businessKey: `${key}:works_revenue`,
    });
  }

  /** The day of works of a house somebody else than the city pays: what the city lends a household first, then the works, then the city's share. */
  async #payWorks({ turn, site, depotId, payer, own, subsidy, key }) {
    const common = { turn, description: constructionOf(site.type), buildingInstanceId: site.replaces, transactionId: key };
    const account = { accountBuildingId: payer.buildingId, accountKind: payer.accountKind };
    if (own > 0) {
      if (payer.accountKind === PERSONAL_ACCOUNT) {
        await this.lend({ turn, houseId: payer.buildingId, centimes: own, key, description: constructionOf(site.type) });
      }
      await this.#must({ ...common, ...account, type: 'house_works', amount: own / 100, counterpartyBuildingId: depotId, businessKey: key });
    }
    if (subsidy > 0) await this.#must({ ...common, type: 'construction_subsidy', amount: subsidy / 100, counterpartyBuildingId: depotId, businessKey: `${key}:subsidy` });
  }

  /** The city lends a household a part of its mortgage: both sides. @param {{ turn: number, houseId: string, centimes: number, key: string, description: string }} params */
  async lend({ turn, houseId, centimes, key, description }) {
    const common = { turn, amount: centimes / 100, description, buildingInstanceId: houseId, transactionId: `${key}:loan` };
    await this.#must({ ...common, type: 'mortgage_drawn', counterpartyBuildingId: houseId, businessKey: `${key}:mortgage_drawn` });
    await this.#must({ ...common, type: 'mortgage_received', accountBuildingId: houseId, accountKind: PERSONAL_ACCOUNT, businessKey: `${key}:mortgage_received` });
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

  /** The building the city paid for stands: what the site cost becomes its value. @param {{ turn: number, site: object }} params */
  async deliver({ turn, site }) {
    const account = constructionAccountOf({ description: constructionOf(site.type), ownerStands: await this.deps.ownerStands() });
    await this.#close({ turn, site, type: 'od_site_delivered', account });
  }

  /**
   * The real house stands where the tent was, and somebody else than the city paid for it: what the property company paid becomes the value of the house in its books (a household keeps none).
   * @param {{ turn: number, site: object, payer: { buildingId: string, accountKind: string | null }, centimes: number }} params `centimes`: what the payer paid
   */
  async deliverHouse({ turn, site, payer, centimes }) {
    if (payer.accountKind === PERSONAL_ACCOUNT || centimes === 0) return;
    await this.#must({
      turn, type: 'od_house_delivered', amount: centimes / 100, description: constructionOf(site.type), buildingInstanceId: site.replaces,
      accountBuildingId: payer.buildingId, accountKind: payer.accountKind, businessKey: `od_house_delivered:${site.id}`,
    });
  }

  /** The works of a house somebody else paid are given up: the property company loses what it had put in. @param {Parameters<RecordSiteCosts['deliverHouse']>[0]} params */
  async abandonHouse({ turn, site, payer, centimes }) {
    if (payer.accountKind === PERSONAL_ACCOUNT || centimes === 0) return;
    await this.#must({
      turn, type: 'od_site_abandoned', amount: centimes / 100, description: constructionOf(site.type), buildingInstanceId: site.replaces,
      accountBuildingId: payer.buildingId, accountKind: payer.accountKind, businessKey: `od_site_abandoned:${site.id}`,
    });
  }

  /** The site is given up: what was spent on it is lost. @param {{ turn: number, site: object }} params */
  async abandon({ turn, site }) {
    await this.#close({ turn, site, type: 'od_site_abandoned', account: '675' });
  }

  async #close({ turn, site, type, account }) {
    const buildingId = site.replaces ?? site.id;
    let centimes = 0;
    for (const entry of await this.deps.getJournalEntries()) {
      // A purged year keeps what each building cost.
      if (entry.type === 'year_closing') centimes += Math.round((entry.closing.constructions?.[buildingId]?.cost ?? 0) * 100);
      if (entry.buildingInstanceId !== buildingId || !entry.legs || entry.accountBuildingId) continue;
      for (const leg of entry.legs) if (leg.account === WORK_IN_PROGRESS_ACCOUNT) centimes += leg.debit - leg.credit;
    }
    if (centimes === 0) return;
    const legs = [{ account, debit: centimes, credit: 0 }, { account: WORK_IN_PROGRESS_ACCOUNT, debit: 0, credit: centimes }];
    await this.#must({ turn, type, amount: Math.abs(centimes) / 100, description: constructionOf(site.type), buildingInstanceId: buildingId, legs, businessKey: `${type}:${site.id}` });
  }

  async #spend({ turn, site, centimes, resource, key, counterpartyBuildingId = null }) {
    const result = await this.deps.recordLedgerEntry({
      turn, type: 'construction', amount: centimes / 100, description: constructionOf(site.type), buildingInstanceId: site.replaces ?? site.id, resource, counterpartyBuildingId,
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
