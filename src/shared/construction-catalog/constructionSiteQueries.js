import { getBuildingDefinition } from '../building-catalog/buildingCatalog.js';
import { FIRST_HOUSES_SKILL } from '../population/socialCategoryCatalog.js';
import { BUILDER_DAILY_WORK, HAUL_WORK_PER_UNIT, HOUSE_SITE_KIND, SITE_KINDS, SITE_KIND_BY_CATEGORY, SITE_KIND_BY_TYPE } from './ConstructionSiteCatalog.js';

/** @param {string} buildingType @returns {string | null} the kind of site it is built on, null when it is put up at once */
export function siteKindOf(buildingType) {
  if (buildingType in SITE_KIND_BY_TYPE) return SITE_KIND_BY_TYPE[buildingType];
  const category = getBuildingDefinition(buildingType)?.construction?.category;
  if (!(category in SITE_KIND_BY_CATEGORY)) throw new Error(`[sites] "${buildingType}" is of the category "${category}", which has no kind of site (SITE_KIND_BY_CATEGORY)`);
  return SITE_KIND_BY_CATEGORY[category];
}

/** The kind of a site: the one that takes the place of a tent builds a real house, whatever its category. @param {{ type: string, replaces: string | null }} site @returns {string} */
export function kindOfSite({ type, replaces }) {
  if (replaces === undefined) throw new Error(`[sites] a site of "${type}" does not say whether it takes the place of a tent (replaces)`);
  const kind = replaces === null ? siteKindOf(type) : HOUSE_SITE_KIND;
  if (kind === null) throw new Error(`[sites] "${type}" is built without a site`);
  return kind;
}

function factsOf(kind) {
  if (!Object.hasOwn(SITE_KINDS, kind)) throw new Error(`[sites] the catalog has no kind of site "${kind}" (SITE_KINDS)`);
  return SITE_KINDS[kind];
}

/**
 * What a site asks for in all.
 * @param {string} kind
 * @param {number} tiles the tiles of its footprint
 * @returns {{ skills: ReadonlyArray<string>, maxBuilders: number, work: number, goods: Record<string, number>, monthlyRate: number }}
 */
export function siteNeedsOf(kind, tiles) {
  if (!Number.isInteger(tiles) || tiles < 1) throw new Error(`[sites] the footprint of a site is a count of tiles, got ${tiles}`);
  const { skills, maxBuilders, work, workPerTile, goods, goodsPerTile, monthlyRate } = factsOf(kind);
  const names = [...new Set([...Object.keys(goods), ...Object.keys(goodsPerTile)])].sort();
  return {
    skills,
    maxBuilders,
    work: work + workPerTile * tiles,
    goods: Object.fromEntries(names.map((good) => [good, (goods[good] ?? 0) + (goodsPerTile[good] ?? 0) * tiles])),
    monthlyRate,
  };
}

/** All the points a site takes: the goods brought and the building. @param {{ work: number, goods: Record<string, number> }} needs */
export const pointsOfSite = ({ work, goods }) => work + HAUL_WORK_PER_UNIT * Object.values(goods).reduce((sum, units) => sum + units, 0);

/**
 * What a construction company asks for a whole building: its price in the catalog and the days of its builders. It is billed as the work goes, and only for the part the
 * company did (the founders ask for nothing).
 * @param {string} kind
 * @param {{ tiles: number, price: number, daysPerMonth: number }} site
 * @returns {number} euros, to the centime; nothing for what no company builds
 */
export function siteQuoteOf(kind, { tiles, price, daysPerMonth }) {
  if (!companyCanBuild(kind)) return 0;
  const needs = siteNeedsOf(kind, tiles);
  return Math.round((price + (needs.monthlyRate * pointsOfSite(needs)) / BUILDER_DAILY_WORK / daysPerMonth) * 100) / 100;
}

/** The trades that can work on a kind of site, one of them is enough. @param {string} kind @returns {ReadonlyArray<string>} */
export const skillsToBuild = (kind) => factsOf(kind).skills;

/** Whether the founders can do it by themselves, for nothing. @param {string} kind */
export const foundersCanBuild = (kind) => skillsToBuild(kind).includes(FIRST_HOUSES_SKILL);

/** Whether a construction company does this kind of work. @param {string} kind */
export const companyCanBuild = (kind) => skillsToBuild(kind).some((skill) => skill !== FIRST_HOUSES_SKILL);
