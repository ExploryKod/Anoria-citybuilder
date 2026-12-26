import { buildingCatalog, getBuildingDefinition } from './buildingCatalog.js';

/**
 * The staff of a construction company (`employment.siteCrews`, BuildersYard): its workers are told crew by crew, each with its trade, because they are not paid the same.
 * A crew as the row keeps it (`employees.crews`): `sources`, the workers hired by house; `absent`, those of them who are sick.
 * @typedef {{ role: 'organiser' | 'builder', skill: string, posts: number, sources: Record<string, number>, absent: Record<string, number> }} Crew
 */

const sumOf = (byHouse) => Object.values(byHouse).reduce((sum, count) => sum + count, 0);

/** @param {string} buildingType @returns {object | null} the crews' figures of a construction company, null for any other building */
export function crewFactsOf(buildingType) {
  return getBuildingDefinition(buildingType)?.employment?.siteCrews ?? null;
}

/** The trades a construction company can hire, in the catalog's order. @param {object} facts `crewFactsOf` */
export const buildersTradesOf = (facts) => [...new Set(facts.levels.flatMap((level) => level.builderSkills))];

/** Every skill a workplace asks for: one, or the trades of a construction company. @param {string} buildingType @returns {string[]} */
export function skillsAskedBy(buildingType) {
  const employment = getBuildingDefinition(buildingType)?.employment;
  if (!employment?.requiredSkill) return [];
  const facts = employment.siteCrews;
  return [...new Set([employment.requiredSkill, ...(facts ? facts.levels.flatMap((level) => [level.organiserSkill, ...level.builderSkills]) : [])])];
}

/** The workers a crew hired, the sick included. @param {Crew} crew */
export const hiredIn = (crew) => sumOf(crew.sources);

/** The workers of a crew who are at work. @param {Crew} crew */
export const presentIn = (crew) => sumOf(crew.sources) - sumOf(crew.absent);

/** The crews of a construction company's row: a row without them is a defect. @param {{ instanceId?: string, id?: string, type: string, employees?: object }} row @returns {ReadonlyArray<Crew>} */
export function crewsOfRow(row) {
  const crews = row.employees?.crews;
  if (!Array.isArray(crews)) throw new Error(`[staffing] ${row.instanceId ?? row.id} (${row.type}) is a construction company without employees.crews`);
  return crews;
}

/** The construction companies that can hire a trade. @param {string} skill @returns {string[]} building types */
export const siteCompanyTypes = (skill) => Object.keys(buildingCatalog).filter((type) => crewFactsOf(type)?.levels.some((level) => level.builderSkills.includes(skill)));
