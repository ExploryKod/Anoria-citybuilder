/**
 * HUD sync owned by the game tick / session — not scene.update.
 */

import { getOrCreateAccountingContext } from './createAccountingContext.js';
import { getOrCreateHousingContext } from './createHousingContext.js';
import { getDeathsByCause } from './gameplayMortalityState.js';
import {
  getHudPopulationScopeSnapshot,
  mapEmploymentGroupsForHud,
} from './hudPopulationAggregates.js';
import { getHudResourceScopeSnapshot, getHudNatureResourceScopeSnapshot } from './hudResourceAggregates.js';
import { getSessionCity, getSessionGameTime } from './sessionRuntime.js';
import { SEASON_IDS } from '../shared/time/TimeCalendar.js';
import { TimeManager } from '../shared/time/TimeManager.js';
import { allSocialGroups } from '../contexts/employment/domain/catalogs/HouseGroupSectorEligibilityPolicy.js';

/**
 * @param {Record<string, { workerPool?: number }>} groups
 * @returns {Record<string, number>}
 */
function workerCountsFromGroups(groups) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const group of allSocialGroups()) {
    counts[group] = Math.max(0, Math.floor(groups?.[group]?.workerPool) || 0);
  }
  return counts;
}

/**
 * Sync population rail: country totals + active hamlet (dual column).
 *
 * @param {{
 *   updateFamishedPopulation?: (country: { fed: number, disette: number, penurie: number }, hamlet?: { fed: number, disette: number, penurie: number }) => void,
 *   updateHungerRisk?: (country: { disette: number, penurie: number }, hamlet?: { disette: number, penurie: number }) => void,
 *   updateDeaths?: (n: number) => void,
 *   updateSickDeaths?: (n: number) => void,
 *   updateSuicides?: (n: number) => void,
 *   updateMeals?: (country: import('../shared/population/HouseMealPolicy.js').MealCount, hamlet: import('../shared/population/HouseMealPolicy.js').MealCount) => void,
 *   updateIllness?: (illness: { physical: { mild: number, severe: number }, mental: { mild: number, severe: number } }) => void,
 *   updatePopulationTotals?: Function,
 *   updateGroupHud?: Function,
 * }} gameUI
 */
export async function syncPopRailHud(gameUI) {
  if (!gameUI) return;

  try {
    const [country, hamlet] = await Promise.all([
      getHudPopulationScopeSnapshot('country'),
      getHudPopulationScopeSnapshot('active'),
    ]);

    gameUI.updateFamishedPopulation?.(
      { fed: country.fedPopulation, disette: country.disettePopulation, penurie: country.penuriePopulation },
      { fed: hamlet.fedPopulation, disette: hamlet.disettePopulation, penurie: hamlet.penuriePopulation }
    );

    gameUI.updateHungerRisk?.(country.hungerRisk, hamlet.hungerRisk);
    gameUI.updateMeals?.(country.meals, hamlet.meals);

    const countryGroups = mapEmploymentGroupsForHud(
      country.employment.byGroup,
      country.employment.bySkill
    );
    const hamletGroups = mapEmploymentGroupsForHud(
      hamlet.employment.byGroup,
      hamlet.employment.bySkill
    );

    // The workers' head figure is what the per-class worker rows below it add up to, never a count of its own.
    const sumOf = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);
    gameUI.updatePopulationTotals?.(country.totalPop, sumOf(workerCountsFromGroups(countryGroups)), {
      totalPop: hamlet.totalPop,
      workersCount: sumOf(workerCountsFromGroups(hamletGroups)),
    });

    gameUI.updateGroupHud?.({
      popCountry: country.popByGroup,
      popHamlet: hamlet.popByGroup,
      workersCountry: workerCountsFromGroups(countryGroups),
      workersHamlet: workerCountsFromGroups(hamletGroups),
      laborCountry: {
        unemployed: country.employment.unemployed,
        unemploymentPercentage: country.employment.unemploymentPercentage,
        lack: country.employment.lack,
      },
      laborHamlet: {
        unemployed: hamlet.employment.unemployed,
        unemploymentPercentage: hamlet.employment.unemploymentPercentage,
        lack: hamlet.employment.lack,
      },
      groupsCountry: countryGroups,
      groupsHamlet: hamletGroups,
      causesCountry: country.employmentCauses,
      causesHamlet: hamlet.employmentCauses,
      groupCausesCountry: country.employmentGroupCauses,
      groupCausesHamlet: hamlet.employmentGroupCauses,
    });
  } catch (err) {
    console.warn('[syncPopRailHud] population:', err);
  }

  try {
    const city = getSessionCity();
    const [resourcesCountry, resourcesHamlet, natureCountry, natureHamlet] = await Promise.all([
      getHudResourceScopeSnapshot('country'),
      getHudResourceScopeSnapshot('active'),
      getHudNatureResourceScopeSnapshot('country', { city }),
      getHudNatureResourceScopeSnapshot('active', { city }),
    ]);
    gameUI.updateResourcesHud?.({
      cityCountry: resourcesCountry.city,
      cityHamlet: resourcesHamlet.city,
      natureCountry: natureCountry.nature,
      natureHamlet: natureHamlet.nature,
      natureCapacityCountry: natureCountry.natureCapacity,
      natureCapacityHamlet: natureHamlet.natureCapacity,
      season: SEASON_IDS[TimeManager.getTimeInfo(getSessionGameTime()).seasonIndex],
    });
  } catch (err) {
    console.warn('[syncPopRailHud] resources:', err);
  }

  try {
    // Each cause has its own counter; the end of the game counts them together.
    const byCause = getDeathsByCause();
    gameUI.updateDeaths?.(byCause.famine);
    gameUI.updateSickDeaths?.(byCause.health);
    gameUI.updateSuicides?.(byCause.suicide);
    gameUI.updateAccidents?.(byCause.accident);
  } catch (err) {
    console.warn('[syncPopRailHud] deaths:', err);
  }

  try {
    gameUI.updateIllness?.(await getOrCreateHousingContext().describeIllness());
  } catch (err) {
    console.warn('[syncPopRailHud] illness:', err);
  }
}

/**
 * @param {object} params
 * @param {object} params.housing — kept for API compat; pop rail uses Dexie aggregates
 * @param {object} [params.employment]
 * @param {object} params.gameUI
 * @param {boolean} [params.includeEmployment=false]
 */
export async function syncSessionHud({
  housing: _housing,
  employment,
  gameUI,
  includeEmployment = false,
}) {
  if (!gameUI) return;

  if (includeEmployment && employment?.getCityEmploymentSummary) {
    await syncPopRailHud(gameUI);
  }

  try {
    gameUI.updateFunds((await getOrCreateAccountingContext().getSpendableFunds()).funds);
  } catch (err) {
    console.warn('[syncSessionHud] treasury:', err);
  }
}
