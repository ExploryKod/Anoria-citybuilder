import { getCitizenStatusProfile, resolveCitizenStatusFromLevel } from '../../../../shared/population/CitizenStatusCatalog.js';
import { rentalValueOf } from '../../../../shared/population/rentalValue.js';
import { residentsCountOf } from '../../../../shared/population/residentsCount.js';
import { listResidentialTypes, normalizeResidentialTypeLabel } from '../../../../shared/building-identity/index.js';
import { houseLevelOf } from '../../../../shared/building-identity/houseLevel.js';

/**
 * The housing tax (taxe d'habitation) of a year: each house lived in owes its rental value times the city's rate, rounded to the euro, however many live in it.
 * The first level is exempt (its residents live off the land), as is an empty house (the tax is the occupant's). A house without a level is refused.
 * @param {Array<{ id?: string, type?: string, pop?: number, level?: number }>} houses
 * @param {number} rate a fraction
 * @returns {Array<{ houseId: string, houseType: string, rentalValue: number, amount: number }>} the houses that owe something
 */
export function housingTaxByHouse(houses, rate) {
  if (!(rate >= 0)) throw new Error(`[housing-tax] the rate is a fraction of at least 0, got ${rate}`);
  const houseTypes = listResidentialTypes();
  const owed = [];
  for (const house of houses) {
    const houseType = house.type ? normalizeResidentialTypeLabel(house.type) : null;
    if (!houseType || !houseTypes.includes(houseType)) continue;
    const level = houseLevelOf(house);
    if (level <= 1 || residentsCountOf(house) <= 0) continue;
    if (!getCitizenStatusProfile(resolveCitizenStatusFromLevel(level)).accounting.paysHousingTax) continue;
    const rentalValue = rentalValueOf(houseType, level);
    const amount = Math.round(rentalValue * rate);
    if (amount <= 0) continue;
    if (!house.id) throw new Error('[housing-tax] a taxed house has no id: its tax cannot be attributed to an account');
    owed.push({ houseId: house.id, houseType, rentalValue, amount });
  }
  return owed;
}

/**
 * What the city's line keeps of the collection: the amount per house type (one entry per type the catalog declares), the total and the number of houses that paid.
 * @param {ReadonlyArray<{ houseType: string, amount: number }>} owed
 */
export function housingTaxBreakdownOf(owed) {
  const breakdown = { ...Object.fromEntries(listResidentialTypes().map((type) => [type, 0])), total: 0, houses: owed.length };
  for (const { houseType, amount } of owed) {
    breakdown[houseType] += amount;
    breakdown.total += amount;
  }
  return breakdown;
}
