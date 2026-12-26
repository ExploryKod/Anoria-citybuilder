import { houseFoundingCapitalOf } from '../../../contexts/accounting/presentation/index.js';
import { getPlacedSiteCompanies } from '../../../contexts/supply/infrastructure/presentation/SupplyPlacementIndex.js';
import { formatEuro } from '../../../contexts/accounting/presentation/formatMoney.js';
import { crewFactsOf, siteCompanyTypes } from '../../../shared/building-catalog/siteCrewQueries.js';
import { foundersCanBuild, skillsToBuild } from '../../../shared/construction-catalog/constructionSiteQueries.js';

/**
 * What a building costs the city, in the player's words. The founders build for nothing; a construction company, once one stands, joins them if the player calls it in, and
 * bills its part. Apart from the works, the city leaves a capital in the building for the people who will work there (FundNewCompanies.js): it is no price.
 */

/** Whether a construction company that stands does this kind of work. @param {string} buildingType */
export function companyCanJoin(buildingType) {
  const companies = skillsToBuild(buildingType).flatMap(siteCompanyTypes);
  return getPlacedSiteCompanies().some((type) => companies.includes(type));
}

/** The price shown before building. @param {string} buildingType @param {number} quote euros, all of it done by a company */
export function priceLabelOf(buildingType, quote) {
  return foundersCanBuild(buildingType) ? 'Gratuit' : formatEuro(quote);
}

/** Who builds it for nothing, and what the company would ask if the player called it in; null when only a company can. @param {string} buildingType @param {number} quote */
export function freeWorkNote(buildingType, quote) {
  if (!foundersCanBuild(buildingType)) return null;
  return companyCanJoin(buildingType)
    ? `Bâti sans salaire par vos fondateurs, ou plus vite avec l’entreprise : ${formatEuro(quote)} au plus.`
    : 'Bâti sans salaire par vos fondateurs.';
}

/** The capital the city leaves in the building and what it is for; null when it leaves none that is told. @param {string} buildingType */
export function capitalNote(buildingType) {
  if (crewFactsOf(buildingType)) return 'La ville y laisse un capital de départ : de quoi payer ses premiers salaires.';
  const capital = houseFoundingCapitalOf(buildingType);
  return capital > 0 ? `La ville y laisse ${formatEuro(capital)} de capital : de quoi lancer la coopérative de ses habitants.` : null;
}
