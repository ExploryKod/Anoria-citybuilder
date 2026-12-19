import {
  resolveCitizenStatusFromLevel,
  getCitizenStatusProfile,
} from '../../../../shared/population/CitizenStatusCatalog.js';

import { residentsCountOf } from '../../../../shared/population/residentsCount.js';
import { listResidentialTypes, normalizeResidentialTypeLabel } from '../../../../shared/building-identity/index.js';
import { houseLevelOf } from '../../../../shared/building-identity/houseLevel.js';

/**
 * Level 1 (the village) houses pay no citizen tax — only houses from level 2 do.
 * A house without a level is refused (`houseLevelOf`).
 *
 * Tax eligibility is determined by the shared population catalog.
 *
 * @param {Array<{ type?: string, pop?: number, level?: number }>} houses
 * @param {number} taxPerCapita
 */
export function computeCitizenTaxBreakdown(houses, taxPerCapita) {
  // One line per house type the catalog declares (keyed by its id), then the totals.
  const houseTypes = listResidentialTypes();
  const taxBreakdown = {
    ...Object.fromEntries(houseTypes.map((type) => [type, 0])),
    total: 0,
    population: 0,
  };

  for (const { houseType, amount, pop } of taxedHouses(houses, taxPerCapita)) {
    taxBreakdown[houseType] = Math.round(taxBreakdown[houseType] + amount);
    taxBreakdown.total = Math.round(taxBreakdown.total + amount);
    taxBreakdown.population += pop;
  }

  return taxBreakdown;
}

/**
 * The same tax, per house: what each taxed house owes this year, so it can be charged to that house's own account
 * (see RecordCitizenTaxIncome.js) — a house's citizen tax must be visible on its own Finances tab, not only folded
 * into the city's lump sum.
 * @param {Array<{ id?: string, type?: string, pop?: number, level?: number }>} houses
 * @param {number} taxPerCapita
 * @returns {Array<{ houseId: string, pop: number, amount: number }>}
 */
export function computeCitizenTaxByHouse(houses, taxPerCapita) {
  const byHouse = [];
  for (const { house, pop, amount } of taxedHouses(houses, taxPerCapita)) {
    if (amount <= 0) continue;
    if (!house.id) throw new Error('[citizen-tax] a taxed house has no id: its tax cannot be attributed to an account');
    byHouse.push({ houseId: house.id, pop, amount });
  }
  return byHouse;
}

/**
 * The houses that owe the citizen tax this year, each with its own amount — the eligibility rule shared by both
 * views above (per type, per house).
 * @param {Array<{ id?: string, type?: string, pop?: number, level?: number }>} houses
 * @param {number} taxPerCapita
 */
function* taxedHouses(houses, taxPerCapita) {
  const houseTypes = listResidentialTypes();
  for (const house of houses) {
    const houseType = house.type ? normalizeResidentialTypeLabel(house.type) : null;
    if (!houseType || !houseTypes.includes(houseType)) {
      continue;
    }

    // The village (level 1) is untaxed: its residents work and live off the land before the city's economy begins.
    const level = houseLevelOf(house);
    if (level <= 1) {
      continue;
    }
    const profile = getCitizenStatusProfile(resolveCitizenStatusFromLevel(level));

    if (!profile.accounting.paysCitizenTax) {
      continue;
    }

    const pop = residentsCountOf(house);
    if (pop <= 0) {
      continue;
    }

    yield { house, houseType, pop, amount: Math.round(pop * taxPerCapita) };
  }
}
