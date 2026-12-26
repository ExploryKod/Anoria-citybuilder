import { describe, test, expect } from '@jest/globals';
import { RecordSiteCosts } from '../../../src/contexts/accounting/application/services/RecordSiteCosts.js';
import { CancelConstructionSite } from '../../../src/contexts/construction/application/services/CancelConstructionSite.js';
import { WorkConstructionSites } from '../../../src/contexts/construction/application/services/WorkConstructionSites.js';
import { depotPlansOf } from '../../../src/contexts/employment/domain/policies/DepotStaffingPolicy.js';
import { billedOf, needsOfSite, pointsDone, stampSite } from '../../../src/contexts/construction/domain/policies/SiteWorkPolicy.js';

const site = (id, fields) => ({
  id, hamletId: 'h', type: 'House-Red', x: 0, y: 0, rotationStep: 0, width: 2, height: 2, price: 10, orderedTurn: 1, workedTurn: 3, priority: 3,
  goods: {}, workDone: 0, effort: 0, companyWork: 0, builders: 0, crews: {}, trips: [], waiting: null, quote: 30, withCompany: true, ...fields,
});

function books() {
  const lines = [];
  return {
    lines,
    costs: new RecordSiteCosts({
      recordLedgerEntry: async (line) => { lines.push(line); return { recorded: true }; },
      getJournalEntries: async () => lines, ownerStands: async () => true,
    }),
    inProgress: () => lines.flatMap((line) => line.legs ?? []).filter((leg) => leg.account === '231').reduce((sum, leg) => sum + leg.debit - leg.credit, 0),
  };
}

/** A day of the sites with one construction company, on a map without a tree, a stone or a warehouse. */
async function playDay({ site: one, depot, cityCash, founders = 0 }) {
  const bills = [];
  const saved = new Map();
  const yards = new Map();
  await new WorkConstructionSites({
    sites: { list: async () => [one], save: async (row) => { saved.set(row.id, row); } },
    listWorkforce: async () => ({ amateurs: { builders: founders, workPercent: 100 }, depots: [depot] }),
    materials: {
      available: async (_site, missing) => Object.fromEntries(missing.map(({ good }) => [good, 0])),
      gatherAround: async () => 0, take: async () => [], saveYard: async (id, stocks) => { yards.set(id, stocks); },
    },
    cityCash: async () => cityCash, billWork: async ({ centimes }) => { bills.push(centimes); },
  }).execute({ turn: 4 });
  return { bills, site: saved.get(one.id), yard: yards.get(depot.id) };
}
const yardOf = (fields) => ({ id: 'yard', type: 'BuildersYard', level: 1, x: 0, y: 0, organisers: 2, builders: { 'construction-simple': 2 }, yard: { wood: 30, rock: 30 }, ...fields });

describe('the construction sites', () => {
  test('a company bills only what it did, no more than the quote, and nothing when the city cannot pay', async () => {
    const worked = await playDay({ site: site('a'), depot: yardOf(), cityCash: 100000 });
    expect(worked.bills).toEqual([billedOf(worked.site)]);
    expect(worked.site.crews).toEqual({ yard: 2 });
    expect(worked.yard.wood).toBe(30 - worked.site.goods.wood);
    const broke = await playDay({ site: site('a'), depot: yardOf(), cityCash: 0 });
    expect(broke.bills).toEqual([]);
    expect([broke.site.workDone, broke.site.waiting, broke.yard.wood]).toEqual([0, 'money', 30]);
    const done = site('a', { goods: needsOfSite(site('a')).goods, workDone: needsOfSite(site('a')).work });
    expect(billedOf({ ...done, companyWork: pointsDone(done) })).toBe(3000);
  });

  test('a site kept for the founders takes no company and costs nothing', async () => {
    const kept = await playDay({ site: site('a', { withCompany: false }), depot: yardOf(), cityCash: 100000 });
    expect([kept.bills, kept.site.builders, kept.site.companyWork]).toEqual([[], 0, 0]);
  });

  test('a company opens builders\' posts only for the open sites and with an organiser at work, and keeps them until the month is paid', () => {
    const plan = (depot, sites, monthOpens) => depotPlansOf({ depots: [{ id: 'yard', type: 'BuildersYard', crewFloor: {}, crews: [], ...depot }], sites, isHeld: () => false, monthOpens }).get('yard');
    const open = [{ skills: ['construction-simple'], maxBuilders: 4 }];
    const builders = ({ posts }) => posts.filter((post) => post.role === 'builder').reduce((sum, { need }) => sum + need, 0);
    const organised = [{ role: 'organiser', skill: 'construction-simple', posts: 2, sources: { house: 1 }, absent: {} }];
    expect(builders(plan({}, open, false))).toBe(0);
    const hiring = plan({ crews: organised }, open, false);
    expect(builders(hiring)).toBe(4);
    const kept = { crews: organised, crewFloor: hiring.crewFloor };
    expect(builders(plan(kept, [], false))).toBe(4);
    const paid = plan(kept, [], true);
    expect(builders(plan({ crews: organised, crewFloor: paid.crewFloor }, [], false))).toBe(0);
  });

  test('a site delivered or given up leaves nothing in the works in progress', async () => {
    for (const close of ['deliver', 'abandon']) {
      const { costs, inProgress, lines } = books();
      const one = site('a');
      await costs.billWork({ turn: 2, site: one, depotId: 'yard', centimes: 1200 });
      expect(inProgress()).toBe(1200);
      await costs[close]({ turn: 9, site: one });
      expect(inProgress()).toBe(0);
      expect(lines.filter((line) => line.type === 'works_revenue').map((line) => [line.accountBuildingId, line.amount])).toEqual([['yard', 12]]);
    }
  });

  test('the goods a cancelled site had not used go to the site that lacks them, and its ground is free', async () => {
    const rows = new Map([site('a', { goods: { wood: 6, rock: 2 }, workDone: 600 }), site('b', { x: 2 })].map((row) => [row.id, row]));
    const city = { tiles: Array.from({ length: 4 }, () => Array.from({ length: 2 }, () => ({}))) };
    for (const row of rows.values()) stampSite(city, row);
    const reused = [];
    const cancel = new CancelConstructionSite({
      sites: { list: async () => [...rows.values()], findById: async (id) => rows.get(id), save: async (row) => { rows.set(row.id, row); }, remove: async (id) => { rows.delete(id); } },
      recordAbandon: async () => {}, recordReuse: async ({ good, units }) => { reused.push([good, units]); },
    });
    await cancel.execute({ city, id: 'a', turn: 4 });
    expect(rows.get('b').goods).toEqual({ wood: 3, rock: 1 });
    expect(reused).toEqual([['rock', 1], ['wood', 3]]);
    expect(city.tiles[0][0].site).toBeUndefined();
    expect(city.tiles[2][0].site.id).toBe('b');
  });
});
