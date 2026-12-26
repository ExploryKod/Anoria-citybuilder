import { getBuildingDefinition } from '../building-catalog/buildingCatalog.js';
import { SOCIAL_CATEGORY } from './socialCategoryCatalog.js';

/**
 * A house's rental value (valeur locative), euros a year: the `rentalValue` of its level, from its social category (nothing for a tent). The owner shares its costs among its tenants
 * by it (RentPolicy.js) and the city taxes the residents on it (HousingTaxPolicy.js). See docs/gameplay/RENTAL_VALUE_AND_HOUSING_TAX.md.
 * @param {string} houseType
 * @param {number} level
 * @returns {number}
 */
export function rentalValueOf(houseType, level) {
  const value = SOCIAL_CATEGORY[getBuildingDefinition(houseType)?.residentialGroup]?.tiers[level]?.rentalValue;
  if (!(value >= 0)) throw new Error(`[rental value] the catalog gives none to a "${houseType}" of level ${level}`);
  return value;
}

/**
 * What the next level would bring it to, or null at the last one.
 * @param {string} houseType
 * @param {number} level
 */
export function nextRentalValueOf(houseType, level) {
  const { tiers } = SOCIAL_CATEGORY[getBuildingDefinition(houseType)?.residentialGroup];
  return tiers[level + 1] ? rentalValueOf(houseType, level + 1) : null;
}
