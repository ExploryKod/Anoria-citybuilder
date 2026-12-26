import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { WorkConstructionSites } from '../../src/contexts/construction/application/services/WorkConstructionSites.js';
import { RecordSiteCosts } from '../../src/contexts/accounting/application/services/RecordSiteCosts.js';
import { depotsAtWork } from '../../src/contexts/employment/domain/policies/SiteWorkforcePolicy.js';
import { HubServing } from '../../src/contexts/supply/application/services/HubServing.js';
import { SiteMaterials } from '../../src/contexts/supply/application/services/SiteMaterials.js';
import { kindOfSite, siteQuoteOf } from '../../src/shared/construction-catalog/constructionSiteQueries.js';
import { workPercentOf } from '../../src/shared/population/HouseMealPolicy.js';

/**
 * Drawn days on construction sites played by the JS, for the Rust core to play them again (`anoria-rs/anoria-core/tests/sites.rs`). SITES_OUT=<file> writes them.
 */
const file = process.env.SITES_OUT;

function seeded(seed) {
  let state = seed;
  return (count) => {
    state = (state * 48271) % 2147483647;
    return state % count;
  };
}

(file ? describe : describe.skip)('the days of the construction sites', () => {
  test('writes what drawn days leave of the sites, the goods and the money', async () => {
    const below = seeded(11);
    const games = [];
    for (let game = 0; game < 80; game += 1) {
      const at = () => ({ x: below(20), y: below(20) });
      const camp = {
        instanceId: 'camp', type: 'House-Mayor', kind: 'house', level: 1, roads: 0, pop: 4, stocks: {}, ...at(),
        mealTable: { fresh: {}, lastEaten: {}, reserve: {}, onTheWay: {}, brought: {}, eaten: {}, hunger: Object.fromEntries([0, 1, 2, 3].map((one) => [`founder-${one}`, below(3) * below(12)])) },
      };
      const crew = (role, skill, count) => {
        const absent = below(4) === 0 ? 1 : 0;
        return { role, skill, posts: count, sources: { 'house-0': count }, absent: absent > 0 && count > 0 ? { 'house-0': 1 } : {} };
      };
      const depots = Array.from({ length: below(3) }, (_, one) => ({
        instanceId: `yard-${one}`, type: 'BuildersYard', kind: 'building', roads: 1, stocks: { wood: below(8), rock: below(8) }, ...at(),
        employees: { crewLevel: 2, crewFloor: {}, crews: [crew('organiser', 'btp', below(3)), crew('builder', 'construction-simple', below(6)), crew('builder', 'btp', below(6))] },
      }));
      const nature = Array.from({ length: below(5) }, (_, one) => {
        const [type, stocks] = below(2) === 0 ? ['Tree-Chene', { wood: 1 + below(4), game: below(2) }] : ['Boulder-001', { rock: 1 + below(4), iron: below(2) }];
        return { instanceId: `piece-${one}`, type, category: 'nature', roads: 0, stocks, planted: below(6) === 0, ...at() };
      });
      const hubs = Array.from({ length: below(3) }, (_, one) => {
        const [wood, rock] = [below(12), below(12)];
        return { instanceId: `hub-${one}`, type: 'Warehouse', kind: 'building', roads: below(4) === 0 ? 0 : 1, workerNeed: 2, worker: below(5) === 0 ? 0 : 2, stocks: { wood, rock, freightTotal: wood + rock }, ...at() };
      });
      const rows = new Map([camp, ...depots, ...nature, ...hubs].map((row) => [row.instanceId, { ...row, id: row.instanceId, roadCount: row.roads }]));
      const start = structuredClone([...rows.values()]).map((row) => ({ ...row, ...row.employees }));
      const daysPerMonth = [5, 10, 30][below(3)];
      const sites = new Map(Array.from({ length: below(4) }, (_, one) => {
        const side = 1 + below(3);
        const type = ['House-Red', 'House-Blue', 'Hospital'][below(3)];
        const replaces = type !== 'Hospital' && below(3) > 0 ? `tent-${one}` : null;
        const payer = replaces === null ? null : [null, { buildingId: 'camp', accountKind: 'entreprise:rental' }, { buildingId: replaces, accountKind: 'particulier' }][below(3)];
        return [`site-${one}`, {
          id: `site-${one}`, hamletId: 'anoria', type, ...at(), rotationStep: 0, width: side, height: side, price: 10,
          replaces, payer, subsidyPercent: payer === null ? 0 : [0, 33, 100][below(3)],
          quote: siteQuoteOf(kindOfSite({ type, replaces }), { tiles: side * side, price: 10, daysPerMonth }), companyWork: 0, crews: {},
          withCompany: type === 'Hospital' || replaces !== null,
          orderedTurn: below(2), workedTurn: 1, priority: 1 + below(5), goods: {}, workDone: 0, effort: 0, builders: 0, trips: [], waiting: null,
        }];
      }));
      const ordered = structuredClone([...sites.values()]);
      const prices = { wood: 1 + below(5), rock: 1 + below(5) };
      let cash = below(5) === 0 ? 0 : below(40000);
      const cashAtStart = cash;
      const owners = { cash: below(3) === 0 ? 0 : below(30000) };
      // What each household has still to draw; one that is gone has no loan any more.
      const loans = Object.fromEntries([...sites.values()].filter(({ payer }) => payer?.accountKind === 'particulier' && below(4) > 0).map(({ replaces }) => [replaces, below(3) === 0 ? below(2000) : 40000]));
      const [ownersAtStart, loansAtStart] = [owners.cash, { ...loans }];
      const companies = Object.fromEntries(depots.map(({ instanceId }) => [instanceId, below(2) === 0 ? 0 : below(5000)]));
      const companiesAtStart = { ...companies };
      let lines = [];
      let turn = 1;
      const costs = new RecordSiteCosts({
        recordLedgerEntry: async (line) => {
          const cents = Math.round(line.amount * 100);
          if (line.type === 'construction') {
            if (cash < cents) return { recorded: false, reason: 'treasury_insufficient' };
            cash -= cents;
          }
          if (line.type === 'construction_subsidy') cash -= cents;
          if (line.type === 'mortgage_drawn') loans[line.counterpartyBuildingId] -= cents;
          if (line.type === 'house_works' && line.accountBuildingId === 'camp') owners.cash -= cents;
          if (line.type === 'producer_purchase') companies[line.accountBuildingId] -= cents;
          if (line.type === 'works_revenue') companies[line.accountBuildingId] += cents;
          lines.push({ type: line.type, centimes: cents, key: line.businessKey, account: line.accountBuildingId ?? null, building: line.buildingInstanceId ?? null });
          return { recorded: true };
        },
        getJournalEntries: async () => [], ownerStands: async () => true,
      });
      const copy = (row) => structuredClone(row);
      const buildings = {
        listAllBuildingRows: async () => [...rows.values()].map(copy),
        listNatureItems: async () => [...rows.values()].filter((row) => row.category === 'nature').map(copy),
        findByResourceRole: async () => [...rows.values()].filter((row) => row.type === 'Warehouse').map(copy),
        findById: async (id) => copy(rows.get(id)),
        updateBuildingFields: async (id, fields) => { rows.set(id, { ...rows.get(id), ...fields }); },
        saveStocks: async (id, stocks) => { rows.set(id, { ...rows.get(id), stocks: { ...rows.get(id).stocks, ...stocks } }); },
      };
      const founders = below(5);
      const work = new WorkConstructionSites({
        sites: { list: async () => [...sites.values()].map(copy), save: async (site) => { sites.set(site.id, copy(site)); } },
        listWorkforce: async () => ({ amateurs: { builders: founders, workPercent: workPercentOf(camp.mealTable) }, depots: depotsAtWork([...rows.values()].map(copy)) }),
        materials: new SiteMaterials({
          buildings, hubServing: new HubServing(buildings), removeBuilding: async ({ instanceId }) => { rows.delete(instanceId); },
          priceOf: async (_hub, good) => prices[good], cashOf: async (buyerId) => (buyerId === null ? cash : companies[buyerId]), currentTurn: () => turn,
          onGathered: (params) => costs.valueGathered({ turn, ...params }), onBought: (params) => costs.buyGoods({ turn, ...params }),
        }),
        purseOf: async ({ payer, replaces }) => {
          if (payer?.accountKind === 'particulier') return replaces in loans ? { payer, city: cash, own: loans[replaces] } : { payer: null, city: cash, own: 0 };
          return { payer, city: cash, own: owners.cash };
        },
        billWork: (params) => costs.billWork({ turn, ...params }),
      });
      const days = [];
      for (turn = 2; turn < 32; turn += 1) {
        lines = [];
        await work.execute({ turn });
        days.push({
          turn, lines, cash, companies: { ...companies },
          sites: Object.fromEntries([...sites.values()].map(({ id, goods, workDone, effort, companyWork, builders, crews, trips, waiting, workedTurn }) => [id, { goods, workDone, effort, companyWork, builders, crews, trips, waiting, workedTurn }])),
          stocks: Object.fromEntries([...rows.values()].filter((row) => row.category === 'nature' || row.type === 'Warehouse' || row.type === 'BuildersYard').map((row) => [row.instanceId, row.stocks])),
        });
      }
      games.push({ start, sites: ordered, prices, cash: cashAtStart, companies: companiesAtStart, owners: ownersAtStart, loans: loansAtStart, founders, days });
    }
    const states = games.flatMap((game) => game.days.flatMap((day) => Object.values(day.sites)));
    for (const reason of ['goods', 'builders', 'money']) expect(states.some((site) => site.waiting === reason)).toBe(true);
    const types = new Set(games.flatMap((game) => game.days.flatMap((day) => day.lines.map((line) => line.type))));
    expect([...types].sort()).toEqual(['construction', 'construction_subsidy', 'house_works', 'mortgage_drawn', 'mortgage_received', 'producer_purchase', 'producer_revenue', 'works_revenue']);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ games }));
  });
});
