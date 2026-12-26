import { SOCIAL_CATEGORY } from '../../../../shared/population/socialCategoryCatalog.js';
import { WEALTHY_HOME_LEVEL, WEALTHY_NEIGHBOURHOOD } from '../../../../shared/population/ImmigrationCatalog.js';
import { houseIsOutsideHealth } from '../../../../shared/population/workforceQueries.js';
import { getResourceRoles } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { residentialGroupOfType } from './HouseCapacityPolicy.js';
import { meetsTierRequirements } from './HouseTierRequirementPolicy.js';

/** What a rich group expects of the city (docs/gameplay/TENTS_AND_HOUSES.md): a house that will soon reach the level of the noble trades, then one of those trades. */

/** What is read on the walls themselves; every other requirement is a need or a service, which an empty house does not use: it is read on the people around too. */
const OF_THE_PLACE = Object.freeze(['roadAccess', 'activityAccess']);

/**
 * The latest record of every need the house consumes, by the field the catalog names it under (`outcomeField` of its consumer roles).
 * @param {{ type: string }} house
 */
export function outcomesOf(house) {
  const fields = getResourceRoles(house.type).filter((entry) => entry.role === 'consumer' && entry.outcomeField).map((entry) => entry.outcomeField);
  return Object.fromEntries(fields.map((field) => [field, house[field]]));
}

const near = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) <= WEALTHY_NEIGHBOURHOOD;

/**
 * Whether an empty house would soon reach the level of the noble trades: all this level asks, but its inhabitants, is there. What serves the neighbours will serve those who come.
 * @param {object} house
 * @param {{ houses: ReadonlyArray<object>, activityAccess: boolean, periodKey: number }} around `houses`: the hamlet's
 */
export function promisesNobleHome(house, { houses, activityAccess, periodKey }) {
  const neighbours = houses.filter((other) => other.id !== house.id && other.pop > 0 && !houseIsOutsideHealth(other.type) && near(house, other));
  const holds = (requirement, home) => meetsTierRequirements([requirement], {
    level: home.level, pop: home.pop, roadCount: home.roadCount, servedFlags: home.servedFlags, lastConsumption: home.lastConsumption, outcomes: outcomesOf(home), activityAccess, periodKey,
  });
  return SOCIAL_CATEGORY[residentialGroupOfType(house.type)].tiers[WEALTHY_HOME_LEVEL].requirements
    .filter(({ kind }) => kind !== 'population')
    .every((requirement) => (OF_THE_PLACE.includes(requirement.kind) ? [house] : [house, ...neighbours]).some((home) => holds(requirement, home)));
}

/**
 * What a rich household still waits for: its house's level (`level`), then a noble trade for one of them (`job`); null once it is settled.
 * @param {{ level: number, pop: number, wealthy?: boolean }} house
 * @param {ReadonlyArray<{ workplaceId: string | null }>} citizens
 * @returns {'level' | 'job' | null}
 */
export function awaitedBy(house, citizens) {
  if (!house.wealthy || house.pop === 0) return null;
  if (house.level < WEALTHY_HOME_LEVEL) return 'level';
  return citizens.some(({ workplaceId }) => workplaceId !== null) ? null : 'job';
}
