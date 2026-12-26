import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';
import { ADVISED_SERVICES } from '../../../../src/shared/population/DevelopmentCatalog.js';
import { ADVISOR_THEMES, advisorReportOf } from '../../../../src/presentation/dom/admin/report/advisorThemes.js';

const service = (over = {}) => ({ asked: 0, lacking: 0, losing: 0, buildings: 0, workers: 0, ...over });
/** A camp of founders, on its first days. */
const camp = (over = {}) => ({
  budget: { status: 'steady', reason: 'Ni gain ni perte.', net: 0, months: 1, cash: 100000 },
  jobs: { unemployed: 0, unemploymentPercentage: 0, lack: 0, totalNeed: 0, totalAssigned: 0, bySkill: {}, causes: { unemployedNoPosts: 0, unemployedNoSkill: 0, unemployedNoRoad: 0 } },
  hunger: { famished: 0, disette: 0, penurie: 0, atRisk: { disette: 0, penurie: 0 } },
  food: [],
  health: { average: null, citizens: 0, sick: 0 },
  arrivals: { cityKnown: false, bookings: [], explorers: [] },
  houses: { count: 0, inhabitants: 0, free: 0, calling: 0, banned: 0, mourning: 0, leaving: [] },
  services: Object.fromEntries(Object.values(ADVISED_SERVICES).flat().map((id) => [id, service()])),
  sites: [],
  buildings: { atRisk: [], worn: [], sound: 1 },
  companies: { count: 0, indebted: [], threats: [], bank: null },
  trade: { relations: [], year: { currentBalance: 0 } },
  ...over,
});
const findingOf = (report, id) => report.groups.flatMap(({ findings }) => findings).find((finding) => finding.id === id);

describe('the chief advisor’s report', () => {
  test('a camp of founders is blamed for nothing: what it has not reached yet is told apart', () => {
    const report = advisorReportOf(camp());
    expect(report.headline).toBe('La ville va bien.');
    expect(report.groups.map(({ id }) => id)).toEqual(['fine', 'idle']);
    expect(report.groups.flatMap(({ findings }) => findings)).toHaveLength(ADVISOR_THEMES.length);
  });

  test('the problems come first, each with its cause, and make the headline', () => {
    const services = camp().services;
    const report = advisorReportOf(camp({
      hunger: { famished: 9, disette: 0, penurie: 9, atRisk: { disette: 0, penurie: 0 } },
      houses: { count: 2, inhabitants: 9, free: 3, calling: 0, banned: 0, mourning: 0, leaving: [{ causeId: 'rentUnpaid', houses: 1, left: 1 }, { causeId: 'jobless', houses: 2, left: 4 }] },
      services: { ...services, police: service({ asked: 30, lacking: 30 }) },
    }));
    expect(report.groups[0].id).toBe('problem');
    expect(report.headline).toBe('La ville tient bon, mais elle a faim et des habitants la quittent.');
    expect(findingOf(report, 'food').text).toBe('9 habitants ont faim : il n’y a rien à acheter.');
    expect(findingOf(report, 'housing')).toMatchObject({ section: 'work', text: '2 maisons se vident (aucun emploi) : prochain départ dans 4 jours.' });
    expect(findingOf(report, 'security')).toMatchObject({ state: 'watch', section: 'services' });
  });

  test('every rule can be said, and leads to a section the panel has', () => {
    const sections = new Set([...readFileSync('game.html', 'utf8').matchAll(/data-section="(\w+)"/g)].map(([, id]) => id));
    const troubled = camp({
      budget: { status: 'critical', reason: 'Le Trésor est vide.', net: -1200, months: 2, cash: 0 },
      jobs: { unemployed: 4, unemploymentPercentage: 40, lack: 3, totalNeed: 5, totalAssigned: 2, bySkill: { fermier: { need: 3 } }, causes: { unemployedNoPosts: 1, unemployedNoSkill: 3, unemployedNoRoad: 0 } },
      hunger: { famished: 2, disette: 1, penurie: 1, atRisk: { disette: 1, penurie: 0 } },
      food: [{ coverMonths: 1.25, expectedMonths: 4 }],
      health: { average: 40, citizens: 10, sick: 3 },
      houses: { count: 1, inhabitants: 6, free: 0, calling: 0, banned: 1, mourning: 0, leaving: [{ causeId: 'hungry', houses: 1, left: 0 }] },
      services: Object.fromEntries(Object.keys(camp().services).map((id) => [id, service({ asked: 6, lacking: 6, losing: 6, buildings: 1 })])),
      sites: [{ type: 'House-Blue', waiting: 'goods' }, { type: 'House-Red', waiting: 'money' }],
      buildings: { atRisk: [{ type: 'House-Red' }], worn: [{ type: 'House-Red' }], sound: 2 },
      companies: { count: 2, indebted: [{ type: 'House-Blue', months: 4, owed: 12 }], threats: [{ type: 'House-Blue', monthsLeft: 0 }], bank: { capitalStatus: 'frozen', insolvent: false } },
      trade: { relations: [{ name: 'Rome', status: 'expired', satisfaction: -60, satisfactionTier: 'glaciale' }], year: { currentBalance: -12 } },
    });
    for (const theme of ADVISOR_THEMES) {
      for (const rule of theme.rules) {
        const section = typeof rule.section === 'function' ? rule.section(troubled) : (rule.section ?? theme.section);
        expect(sections).toContain(section);
        expect(rule.says(troubled)).not.toMatch(/undefined|NaN|null|…/);
      }
    }
    expect(advisorReportOf(troubled).headline).toMatch(/^La ville va mal/);
  });
});
