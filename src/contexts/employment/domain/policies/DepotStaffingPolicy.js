import { buildersTradesOf, crewFactsOf, hiredIn } from '../../../../shared/building-catalog/siteCrewQueries.js';
import { getBuildingDefinition } from '../../../../shared/building-catalog/buildingCatalog.js';
import { compareIds } from '../../../../shared/ordering/compareIds.js';

/**
 * The posts of the construction companies, day by day: the organisers' (one keeps the yard when there is no site), and the builders', as many as the open sites can take.
 *
 * - A company is at the highest level whose organisers can be found in the hamlet (the first one asks for nothing more than artisans).
 * - It hires builders only once an organiser is in post: the sites are shared equally between the companies that have one.
 * - A builder is hired by the month: the posts follow the sites up on any day, and come down only once the month is paid (`crewFloor`, the posts that were opened since).
 *
 * The server has the same rule (anoria-rs/anoria-core/src/depots.rs).
 *
 * @typedef {{ level: number, posts: Array<{ role: 'organiser' | 'builder', skill: string, need: number }>, crewFloor: Record<string, number> }} DepotPlan
 *
 * @param {object} hamlet
 * @param {ReadonlyArray<{ id: string, type: string, crews: ReadonlyArray<import('../../../../shared/building-catalog/siteCrewQueries.js').Crew>, crewFloor: Record<string, number> }>} hamlet.depots
 *   the companies a road reaches, with the crews and the floor their last day left
 * @param {ReadonlyArray<{ skills: ReadonlyArray<string>, maxBuilders: number }>} hamlet.sites the sites that are not finished
 * @param {(skill: string) => boolean} hamlet.isHeld whether some resident of the hamlet has a skill
 * @param {boolean} hamlet.monthOpens the day the month that ended is paid
 * @returns {Map<string, DepotPlan>}
 */
export function depotPlansOf({ depots, sites, isHeld, monthOpens }) {
  const sorted = [...depots].sort((a, b) => compareIds(a.id, b.id)).map((depot) => {
    const facts = crewFactsOf(depot.type);
    const level = facts.levels.findLast((candidate, index) => index === 0 || isHeld(candidate.organiserSkill));
    return { ...depot, facts, level, organised: depot.crews.some((crew) => crew.role === 'organiser' && hiredIn(crew) > 0) };
  });
  const buildersOf = (skill) => sorted.filter((depot) => depot.organised && depot.level.builderSkills.includes(skill));
  /** @type {Record<string, number>} the builders the sites can take, by trade */
  const wanted = {};
  for (const { skills, maxBuilders } of sites) {
    const skill = skills.find((candidate) => buildersOf(candidate).length > 0);
    if (skill) wanted[skill] = (wanted[skill] ?? 0) + maxBuilders;
  }

  return new Map(sorted.map((depot) => {
    const posts = [{ role: 'organiser', skill: depot.level.organiserSkill, need: organisersOf(depot.type, sites.length) }];
    const crewFloor = {};
    for (const skill of buildersTradesOf(depot.facts)) {
      const sharing = buildersOf(skill);
      const rank = sharing.indexOf(depot);
      const all = wanted[skill] ?? 0;
      const share = rank < 0 ? 0 : Math.min(depot.facts.maxBuildersPerSkill, Math.floor(all / sharing.length) + (rank < all % sharing.length ? 1 : 0));
      const need = Math.max(share, depot.crewFloor[skill] ?? 0);
      if (need > 0) posts.push({ role: 'builder', skill, need });
      const kept = monthOpens ? share : need;
      if (kept > 0) crewFloor[skill] = kept;
    }
    return [depot.id, { level: depot.level.level, posts, crewFloor }];
  }));
}

function organisersOf(type, openSites) {
  const { workerNeed, permanentPosts } = getBuildingDefinition(type).employment;
  return openSites > 0 ? workerNeed : permanentPosts;
}

/** What a construction company's row keeps of a staff nobody was hired in: a new one, or one no road reaches. @param {string} buildingType */
export function emptyCrewsOf(buildingType) {
  const facts = crewFactsOf(buildingType);
  return facts ? { crews: [], crewFloor: {}, crewLevel: facts.levels[0].level } : {};
}
