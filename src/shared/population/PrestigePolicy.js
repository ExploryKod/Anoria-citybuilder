import { PRESTIGE_LEVELS } from './ImmigrationCatalog.js';
import { HEALTH_MAX } from './CitizenCatalog.js';
import { HEALTH_SICK_BELOW } from './HealthFactorCatalog.js';
import { TENT_LEVEL } from '../building-identity/houseLevel.js';
import { levelReached } from './LevelPolicy.js';

/** The city's prestige: always read from what the city is now, never stored. Whole numbers, so that the server (`immigration.rs`) finds the same. */

const percent = (part, whole) => (whole > 0 ? Math.floor((100 * part) / whole) : 0);

/**
 * How the settlers live and work, in percent but the two counts (the founders neither look for a job nor fall ill). All at 0 while there is none.
 * @param {ReadonlyArray<{ pop: number, level: number, topLevel: number, fed: { taken: number, demand: number } | null, wealthy: boolean, citizens: ReadonlyArray<{ health: number, mentalHealth: number, workplaceId: string | null }> }>} homes the settlers' houses
 * @returns {{ citizens: number, workers: number, food: number, health: number, mind: number, well: number, jobs: number, homes: number, realHomes: number }} `jobs`: among those who need one (the rich who have none do not)
 */
export function settlersReadingOf(homes) {
  const total = { pop: 0, comfort: 0, housed: 0, demand: 0, taken: 0, citizens: 0, seekers: 0, health: 0, mind: 0, well: 0, workers: 0 };
  for (const { pop, level, topLevel, fed, wealthy, citizens } of homes) {
    total.pop += pop;
    total.housed += level > TENT_LEVEL ? pop : 0;
    total.comfort += pop * percent(level, topLevel);
    total.demand += fed?.demand ?? 0;
    total.taken += fed?.taken ?? 0;
    total.citizens += citizens.length;
    total.seekers += wealthy ? citizens.filter(({ workplaceId }) => workplaceId !== null).length : citizens.length;
    for (const { health, mentalHealth, workplaceId } of citizens) {
      total.health += Math.floor(health);
      total.mind += Math.floor(mentalHealth);
      total.well += health < HEALTH_SICK_BELOW || mentalHealth < HEALTH_SICK_BELOW ? 0 : 1;
      total.workers += workplaceId === null ? 0 : 1;
    }
  }
  return {
    citizens: total.citizens,
    workers: total.workers,
    food: percent(total.taken, total.demand),
    health: percent(total.health, total.citizens * HEALTH_MAX),
    mind: percent(total.mind, total.citizens * HEALTH_MAX),
    well: percent(total.well, total.citizens),
    jobs: percent(total.workers, total.seekers),
    homes: total.pop > 0 ? Math.floor(total.comfort / total.pop) : 0,
    realHomes: percent(total.housed, total.pop),
  };
}

/**
 * @param {{ inhabitants: number, partners: number, settlers: ReturnType<typeof settlersReadingOf> }} city `partners`: the cities it trades with now
 * @returns {{ level: number, measures: Record<string, number> }} level 0 for a city nobody has heard of; `measures`: the figure of each factor a level can ask for
 */
export function prestigeOf({ inhabitants, partners, settlers: { food, health, jobs, homes, realHomes } }) {
  const measures = { inhabitants, partners, food, health, jobs, homes, realHomes };
  return { level: levelReached(PRESTIGE_LEVELS, measures), measures };
}

/** The facts of a prestige level; null while the city is unknown. @param {number} level */
export const prestigeFacts = (level) => (level === 0 ? null : PRESTIGE_LEVELS[level - 1]);
