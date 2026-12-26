/**
 * The dépêches that guide the player from the tents to the real houses (docs/gameplay/TENTS_AND_HOUSES.md): each is told once, when it can be of use. What the player sees every month
 * (an instalment missed) is a departure cause like the others (houseMoves.js).
 */
import { isTent } from '../shared/building-identity/houseLevel.js';
import { siteCompanyTypes } from '../shared/building-catalog/siteCrewQueries.js';
import { HOUSE_SITE_KIND } from '../shared/construction-catalog/ConstructionSiteCatalog.js';
import { skillsToBuild } from '../shared/construction-catalog/constructionSiteQueries.js';
import { houseIsOutsideHealth } from '../shared/population/workforceQueries.js';

/**
 * @param {object} params
 * @param {ReadonlyArray<object>} params.houses the dwellings, after the moves of the day
 * @param {number} params.time
 * @param {boolean} params.monthStarts the readings that ask more work are made once a month
 * @param {(announcement: { milestoneId: string, occurrence?: string | number, params?: object }) => Promise<unknown>} params.announce
 * @param {{ describeCompany: () => Promise<object> }} params.desk housingDesk.js
 * @param {() => Promise<ReadonlyArray<{ type: string }>>} params.listRows the buildings that stand
 */
export async function guideHousing({ houses, time, monthStarts, announce, desk, listRows }) {
  const settlers = houses.filter(({ type }) => !houseIsOutsideHealth(type));
  if (settlers.some(({ wealthy, movedIn }) => wealthy && movedIn?.turn === time)) await announce({ milestoneId: 'wealthy-arrived' });
  const lost = settlers.filter(({ movedOut }) => movedOut?.turn === time && movedOut.causes.includes('mortgageUnpaid')).length;
  if (lost > 0) await announce({ milestoneId: 'mortgage-lost', occurrence: time, params: { houses: lost } });

  const tents = settlers.filter((house) => isTent(house) && house.pop > 0);
  if (tents.length === 0) return;
  await announce({ milestoneId: 'first-tent' });
  if (!monthStarts) return;

  const yards = new Set(skillsToBuild(HOUSE_SITE_KIND).flatMap(siteCompanyTypes));
  if (!(await listRows()).some(({ type }) => yards.has(type))) await announce({ milestoneId: 'tents-without-yard', params: { yardType: [...yards][0] } });
  const { company, tents: plots, fund, costOfMoney, settings } = await desk.describeCompany();
  const free = plots.filter(({ building }) => !building);
  if (company && free.some(({ missing }) => missing === 0)) await announce({ milestoneId: 'company-can-build' });
  if (fund.fund === 0 && free.some(({ creditworthy }) => creditworthy)) await announce({ milestoneId: 'loan-ready' });
  if (fund.fund > 0 && costOfMoney !== null && costOfMoney > settings.mortgageRate) await announce({ milestoneId: 'lending-at-a-loss', params: { paid: costOfMoney, received: settings.mortgageRate } });
}
