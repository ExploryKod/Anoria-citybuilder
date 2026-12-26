import { BUILDER_DAILY_WORK, HAUL_WORK_PER_UNIT, SITE_WAITS } from '../../../../shared/construction-catalog/ConstructionSiteCatalog.js';
import { kindOfSite, pointsOfSite, siteNeedsOf } from '../../../../shared/construction-catalog/constructionSiteQueries.js';
import { FIRST_HOUSES_SKILL } from '../../../../shared/population/socialCategoryCatalog.js';
import { compareIds } from '../../../../shared/ordering/compareIds.js';

/**
 * A construction site: a building ordered and not standing yet. It is never a building: the rest of the game sees it only once it is delivered.
 * `goods`: the units brought so far; `workDone`: the points of building; `effort`: the points given to a unit not brought yet; `builders`: how many worked on the
 * last day and `crews` how many of them each construction company sent (the others are founders); `price`: the building's in the catalog; `quote`: what a company asks for all of it
 * (siteQuoteOf), frozen when it is ordered; `withCompany`: whether the player lets a construction company work on it and bill it (always so for what the founders cannot build); `companyWork`: the points companies gave it, which the city was billed for; `replaces`: the tent whose place it takes, null for a new building; `payer`: the account that pays the works, null for the city; `subsidyPercent`: the city's share of them, frozen when it is ordered; `trips`: where the goods brought that day came from, `by` the company that brought them (null: the founders), for the map to show; `priority`: its box, 1 is served first; `waiting`: why it did not move that day (SITE_WAITS), null when it did; `workedTurn`: the last day played on it (a day is never worked twice).
 * @typedef {{ id: string, hamletId: string, type: string, x: number, y: number, rotationStep: number, width: number, height: number, price: number, quote: number, withCompany: boolean, replaces: string | null, payer: { buildingId: string, accountKind: string | null } | null, subsidyPercent: number, orderedTurn: number, workedTurn: number,
 *   priority: number, goods: Record<string, number>, workDone: number, effort: number, companyWork: number, builders: number, crews: Record<string, number>, trips: ReadonlyArray<SiteTrip>, waiting: string | null }} ConstructionSite
 * @typedef {{ good: string, units: number, x: number, y: number, by: string | null }} SiteTrip
 */

/** What a site asks for. Kept from the companies, it takes only those who build for nothing. @param {ConstructionSite} site */
export function needsOfSite(site) {
  if (typeof site.withCompany !== 'boolean') throw new Error(`[sites] the site ${site.id} does not say whether a company may work on it (withCompany)`);
  const needs = siteNeedsOf(kindOfSite(site), site.width * site.height);
  if (site.withCompany) return needs;
  if (!needs.skills.includes(FIRST_HOUSES_SKILL)) throw new Error(`[sites] the site ${site.id} ("${site.type}") is kept from the companies, and nobody else can build it`);
  return { ...needs, skills: [FIRST_HOUSES_SKILL] };
}

const totalOf = (goods) => Object.values(goods).reduce((sum, units) => sum + units, 0);

/** The building a site can take with the goods it holds: walls do not rise without wood and stone. */
function workAllowed(needs, goods) {
  const wanted = totalOf(needs.goods);
  return wanted === 0 ? needs.work : Math.floor((needs.work * totalOf(goods)) / wanted);
}

/** @param {ConstructionSite} site @returns {boolean} */
export const isSiteFinished = (site) => site.workDone >= needsOfSite(site).work;

/** How far a site is, from 0 to 100: the hauling and the building done over all there is to do. Never stored. @param {ConstructionSite} site */
export function sitePercent(site) {
  return Math.floor((pointsDone(site) * 100) / pointsOfSite(needsOfSite(site)));
}

/** The points a site was given: what was brought and what was built. @param {ConstructionSite} site */
export const pointsDone = (site) => site.workDone + totalOf(site.goods) * HAUL_WORK_PER_UNIT;

/** What the companies have billed for a site so far, in centimes: the share of the quote for the work they did. @param {ConstructionSite} site */
export const billedOf = (site) => Math.floor((Math.round(site.quote * 100) * site.companyWork) / pointsOfSite(needsOfSite(site)));

/**
 * What a day of a company's work costs: what it bills, and the city's share of it when somebody else pays the works.
 * @param {ConstructionSite} before @param {ConstructionSite} after @returns {{ total: number, subsidy: number }} centimes
 */
export function billOfDay(before, after) {
  return { total: billedOf(after) - billedOf(before), subsidy: subsidyOf(after) - subsidyOf(before) };
}

/** What the city has given so far for a site somebody else pays, in centimes. @param {ConstructionSite} site */
export function subsidyOf(site) {
  if (!Number.isInteger(site.subsidyPercent)) throw new Error(`[sites] the site ${site.id} does not say the city's share of its works (subsidyPercent)`);
  return Math.floor((billedOf(site) * site.subsidyPercent) / 100);
}

/** What the city has still to pay on a site: all the works, or its share of them. @param {ConstructionSite} site */
export function cityCostLeft(site) {
  const quote = Math.round(site.quote * 100);
  return site.payer === null ? quote - billedOf(site) : Math.floor((quote * site.subsidyPercent) / 100) - subsidyOf(site);
}

/** What somebody else than the city has still to pay on a site. @param {ConstructionSite} site */
export const payerCostLeft = (site) => (site.payer === null ? 0 : Math.round(site.quote * 100) - billedOf(site) - cityCostLeft(site));

/** The goods a company's yard gives a site: they are already there, no builder has to fetch them. @param {ConstructionSite} site @param {Record<string, number>} yard */
export function goodsFromYard(site, yard) {
  return Object.fromEntries(missingGoods(site).filter(({ good }) => good in yard).map(({ good, missing }) => [good, Math.min(missing, yard[good])]).filter(([, units]) => units > 0));
}

/** A site with more goods on it. @param {ConstructionSite} site @param {Record<string, number>} brought */
export function withGoods(site, brought) {
  const goods = { ...site.goods };
  for (const [good, units] of Object.entries(brought)) goods[good] = (goods[good] ?? 0) + units;
  return { ...site, goods };
}

/** The order the sites are served in: the player's priority (box 1 first), then the oldest. */
export const siteOrder = (a, b) => a.priority - b.priority || a.orderedTurn - b.orderedTurn || compareIds(a.id, b.id);

/** The points a crew gives in a day. @param {number} builders @param {number} workPercent what hunger leaves of their strength */
export const crewPower = (builders, workPercent) => Math.floor((BUILDER_DAILY_WORK * builders * workPercent) / 100);

/** The goods a site still waits for, in the order they are fetched. @param {ConstructionSite} site @returns {Array<{ good: string, missing: number }>} */
export function missingGoods(site) {
  return Object.entries(needsOfSite(site).goods)
    .map(([good, wanted]) => ({ good, missing: wanted - (site.goods[good] ?? 0) }))
    .filter(({ missing }) => missing > 0);
}

/**
 * Whether builders would have something to do here: walls to raise with what is there, or goods to fetch that can be found.
 * @param {ConstructionSite} site
 * @param {Record<string, number>} available the units of each missing good that can be had
 */
export function hasWork(site, available) {
  if (workAllowed(needsOfSite(site), site.goods) > site.workDone) return true;
  return missingGoods(site).some(({ good }) => available[good] > 0);
}

/**
 * A day of work of a crew on a site: it fetches what is missing first, then builds as far as the goods allow.
 * @param {ConstructionSite} site
 * @param {{ power: number, builders: number, available: Record<string, number> }} day
 * @returns {{ site: ConstructionSite, fetched: Record<string, number> }} the site after the day, and the units to take of each good
 */
export function workDay(site, { power, builders, available }) {
  const needs = needsOfSite(site);
  let points = site.effort + power;
  const goods = { ...site.goods };
  const fetched = {};
  let fetchable = false;
  for (const { good, missing } of missingGoods(site)) {
    const units = Math.min(missing, available[good], Math.floor(points / HAUL_WORK_PER_UNIT));
    if (units > 0) {
      fetched[good] = units;
      goods[good] = (goods[good] ?? 0) + units;
      points -= units * HAUL_WORK_PER_UNIT;
    }
    fetchable ||= units < Math.min(missing, available[good]);
  }
  const built = Math.min(points, Math.max(0, workAllowed(needs, goods) - site.workDone));
  points -= built;
  return {
    site: {
      ...site, goods, builders, workDone: site.workDone + built,
      // Points left on a unit that is being fetched are kept for the next day; without one, they are lost.
      effort: fetchable ? Math.min(points, HAUL_WORK_PER_UNIT - 1) : 0,
      waiting: null,
    },
    fetched,
  };
}

/** The units of each good a site holds and has not built with yet. @param {ConstructionSite} site @returns {Record<string, number>} */
export function unusedGoods(site) {
  const { work } = needsOfSite(site);
  return Object.fromEntries(Object.entries(site.goods).map(([good, units]) => [good, Math.floor((units * (work - site.workDone)) / work)]).filter(([, units]) => units > 0));
}

/** The tiles a site keeps. @param {ConstructionSite} site @returns {Array<{ x: number, y: number }>} */
export function tilesOfSite({ x, y, width, height }) {
  return Array.from({ length: width * height }, (_, at) => ({ x: x + (at % width), y: y + Math.floor(at / width) }));
}

/** Writes a site on the tiles it keeps, or takes it off. The one that takes the place of a tent leaves it on the map: the group lives in it meanwhile. */
export function stampSite(city, site) {
  if (site.replaces !== null) return;
  for (const { x, y } of tilesOfSite(site)) {
    const tile = city.tiles[x]?.[y];
    if (!tile) throw new Error(`[sites] the site ${site.id} is outside the city at (${x}, ${y})`);
    tile.site = { id: site.id, type: site.type };
  }
}
export function clearSite(city, site) {
  if (site.replaces !== null) return;
  for (const { x, y } of tilesOfSite(site)) delete city.tiles[x]?.[y]?.site;
}

/** A day nothing was done on the site, and why. @param {ConstructionSite} site @param {keyof typeof SITE_WAITS} reason */
export const idleDay = (site, reason) => ({ ...site, builders: 0, crews: {}, trips: [], waiting: SITE_WAITS[reason] });
