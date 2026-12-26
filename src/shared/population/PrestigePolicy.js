import { APPEAL_ASSETS, FAME_PER_PARTNER, PRESTIGE_LEVELS } from './ImmigrationCatalog.js';
import { HEALTH_MAX } from './CitizenCatalog.js';

/** The city's prestige: always read from what the city is now, never stored. Whole numbers, so that the server (`immigration.rs`) finds the same. */

const percent = (part, whole) => (whole > 0 ? Math.floor((100 * part) / whole) : 0);

/**
 * What the city has to offer, in percent: read on its settlers (the founders neither look for a job nor fall ill).
 * @param {ReadonlyArray<{ pop: number, level: number, topLevel: number, fed: { taken: number, demand: number } | null, citizens: ReadonlyArray<{ health: number, workplaceId: string | null }> }>} homes the settlers' houses
 * @returns {{ assets: Record<keyof typeof APPEAL_ASSETS, number>, average: number }}
 */
export function appealOf(homes) {
  const total = { pop: 0, comfort: 0, demand: 0, taken: 0, citizens: 0, health: 0, working: 0 };
  for (const { pop, level, topLevel, fed, citizens } of homes) {
    total.pop += pop;
    total.comfort += pop * percent(level, topLevel);
    total.demand += fed?.demand ?? 0;
    total.taken += fed?.taken ?? 0;
    total.citizens += citizens.length;
    for (const { health, workplaceId } of citizens) {
      total.health += Math.floor(health);
      total.working += workplaceId === null ? 0 : 1;
    }
  }
  const assets = {
    food: percent(total.taken, total.demand),
    health: percent(total.health, total.citizens * HEALTH_MAX),
    jobs: percent(total.working, total.citizens),
    homes: total.pop > 0 ? Math.floor(total.comfort / total.pop) : 0,
  };
  const kinds = Object.keys(APPEAL_ASSETS);
  return { assets, average: Math.floor(kinds.reduce((sum, kind) => sum + assets[kind], 0) / kinds.length) };
}

/**
 * @param {{ inhabitants: number, partners: number, appeal: number }} city `partners`: the cities it trades with now; `appeal`: `appealOf().average`
 * @returns {{ level: number, fame: number }} level 0 for a city nobody has heard of
 */
export function prestigeOf({ inhabitants, partners, appeal }) {
  if (!Number.isInteger(partners) || partners < 0) throw new Error(`[prestige] the number of commercial partners is not known, got ${partners}`);
  const fame = inhabitants + FAME_PER_PARTNER * partners;
  const missed = PRESTIGE_LEVELS.findIndex((level) => fame < level.fame || appeal < level.appeal);
  return { level: missed === -1 ? PRESTIGE_LEVELS.length : missed, fame };
}

/** The facts of a prestige level; null while the city is unknown. @param {number} level */
export const prestigeFacts = (level) => (level === 0 ? null : PRESTIGE_LEVELS[level - 1]);
