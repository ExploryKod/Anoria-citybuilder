import { World } from '../engine/ecs/World.js';
import { Pipeline } from '../engine/loop/Pipeline.js';
import { createParcelsRoadAccessSystem } from '../contexts/parcels/infrastructure/runtime/parcelsRoadAccessSystem.js';
import { createSupplyMonthlyResourceSystem } from '../contexts/supply/infrastructure/runtime/supplyMonthlyResourceSystem.js';
import { createHousingEvolutionSystem } from '../contexts/housing/infrastructure/runtime/housingEvolutionSystem.js';
import { createHousingHealthSystem } from '../contexts/housing/infrastructure/runtime/housingHealthSystem.js';
import { getDaysPerMonth } from '../config/events.js';
import { createEmploymentRedistributeSystem } from '../contexts/employment/infrastructure/runtime/employmentRedistributeSystem.js';
import { createRandomEventsSystem } from '../contexts/gameplay/infrastructure/runtime/randomEventsSystem.js';
import { createInsolvencySystem } from '../contexts/gameplay/infrastructure/runtime/insolvencySystem.js';
import { createIntelligenceMonthlyNewsSystem } from '../contexts/intelligence/infrastructure/runtime/intelligenceMonthlyNewsSystem.js';
import { createCityTradeMonthlySystem } from '../contexts/geography/infrastructure/runtime/cityTradeMonthlySystem.js';
import { createCityTradeRelationsSystem } from '../contexts/geography/infrastructure/runtime/cityTradeRelationsSystem.js';
import { createLandMonthlySystem } from '../contexts/supply/infrastructure/runtime/landMonthlySystem.js';
import { resolveGetTimeInfo } from './gameTimeBridge.js';
import { getWorldCityById } from './worldCityCatalog.js';
import { getResourceCategoryPresentation } from '../shared/resource-catalog/ResourceCategoryCatalog.js';
import { isLoseMode } from '../config/loseMode.js';
import { recordDeaths } from './gameplayMortalityState.js';
import { getSharedEventBus } from './sharedEventBus.js';
import { tickPerfEnabled } from '../core/diagnostics/tickPerf.js';

/** A construction site is finished and its building stands: `{ instanceId, buildingType, x, y }`. */
export const SITE_DELIVERED_EVENT = 'construction.siteDelivered';

/**
 * Composition root du runtime ECS (engine + systèmes minces).
 * Les BC restent owners métier ; le pipeline orchestre quand ils tournent.
 *
 * @param {object} deps
 * @param {ReturnType<import('./createConstructionContext.js').createConstructionContext>} deps.construction
 * @param {ReturnType<import('./createParcelsContext.js').createParcelsContext>} deps.parcels
 * @param {ReturnType<import('./createSupplyContext.js').createSupplyContext>} deps.supply
 * @param {ReturnType<import('./createHousingContext.js').createHousingContext>} deps.housing
 * @param {ReturnType<import('./createEmploymentContext.js').createEmploymentContext>} deps.employment
 * @param {ReturnType<import('./createGameplayContext.js').createGameplayContext>} deps.gameplay
 * @param {ReturnType<import('./createIntelligenceContext.js').createIntelligenceContext>} deps.intelligence
 * @param {object} deps.trade
 * @param {(time: number) => object} [deps.getTimeInfo]
 * @param {Function} deps.toSupplySeason
 * @param {Function} deps.toSupplyMonth
 */
export function createGameRuntime({
  construction,
  parcels,
  supply,
  housing,
  employment,
  gameplay,
  intelligence,
  trade,
  land,
  getTimeInfo: getTimeInfoDep,
  toSupplySeason,
  toSupplyMonth,
}) {
  if (!parcels) {
    throw new Error('createGameRuntime: parcels context required');
  }
  if (!supply) {
    throw new Error('createGameRuntime: supply context required');
  }
  if (!housing) {
    throw new Error('createGameRuntime: housing context required');
  }
  if (!employment) {
    throw new Error('createGameRuntime: employment context required');
  }
  if (!gameplay) {
    throw new Error('createGameRuntime: gameplay context required');
  }
  if (!intelligence) {
    throw new Error('createGameRuntime: intelligence context required');
  }
  if (!trade) {
    throw new Error('createGameRuntime: trade context required');
  }
  if (!land) {
    throw new Error('createGameRuntime: land context required');
  }
  if (!construction) {
    throw new Error('createGameRuntime: construction context required');
  }

  const getTimeInfo = getTimeInfoDep ?? resolveGetTimeInfo();

  const world = new World();
  const pipeline = new Pipeline();

  const supplyMonthlyResourceCycle = createSupplyMonthlyResourceSystem({
    supply,
    getTimeInfo,
    toSupplySeason,
    toSupplyMonth,
  });
  const housingEvolution = createHousingEvolutionSystem({
    housing,
    getTimeInfo,
    onChanges: (changes, timeInfo) => supply.recordHouseChanges(timeInfo, changes),
    readSupplyOnce: (work) => supply.readOnce(work),
    // The player is told, with the reason, when inhabitants leave (see BuildingNotifications.js)
    onPopulationDeparted: (departure) =>
      getSharedEventBus().publish({ type: 'housing.populationDeparted', ...departure }),
  });
  const employmentRedistribute = createEmploymentRedistributeSystem({ employment });
  // What the Rust server computes is left out of a day it computed (`context.hosted`).
  const ownDay = (system) => (world, context) => (context.hosted ? undefined : system(world, context));

  pipeline
    .group('simulation')
    .register('parcels.roadAccess', createParcelsRoadAccessSystem(parcels))
    .register('supply.monthlyResourceCycle', ownDay(supplyMonthlyResourceCycle))
    .register('supply.meals', ownDay((_world, context) => supply.feedHouses(getTimeInfo(context.time), context.time)))
    .register('construction.sites', ownDay((_world, context) => construction.workSites({ turn: context.time })))
    .register('housing.moves', ownDay((_world, context) => housing.moveHouseGroups({ turn: context.time })))
    .register('housing.evolution', ownDay(housingEvolution))
    .register('housing.health', ownDay(createHousingHealthSystem({
      housing,
      getTimeInfo,
      getDaysPerMonth,
      areHealthDeathsEnabled: isLoseMode,
      onHealthDeaths: (deaths) => recordDeaths(deaths, 'health'),
      onSuicides: (suicides) => recordDeaths(suicides, 'suicide'),
    })))
    .register('employment.redistribute', ownDay(employmentRedistribute))
    .register('gameplay.randomEvents', createRandomEventsSystem({ gameplay }))
    .register('gameplay.insolvency', createInsolvencySystem({ gameplay, getTimeInfo, getDaysPerMonth }))
    .register(
      'intelligence.monthlyNews',
      createIntelligenceMonthlyNewsSystem({ intelligence, getTimeInfo })
    )
    .register(
      'commerce.checkNewRelations',
      ownDay(createCityTradeRelationsSystem({ trade, getTimeInfo }))
    )
    .register(
      'commerce.monthlyCityTrade',
      ownDay(createCityTradeMonthlySystem({
        trade,
        getTimeInfo,
        // What a partner did on its own (an embargo on us, a broken relation) is told in a dépêche, in the words of the world's and the goods' catalogs.
        announce: ({ milestoneId, turn, occurrence, params: { cityId, good, ...rest } }) => {
          const cityName = getWorldCityById(cityId)?.name;
          if (!cityName) throw new Error(`[trade] the world has no city "${cityId}" to name in the dépêche "${milestoneId}"`);
          return intelligence.announceMilestone({
            milestoneId,
            turn,
            occurrence,
            params: { cityName, ...(good ? { goodName: getResourceCategoryPresentation(good).label } : {}), ...rest },
          });
        },
      }))
    )
    .register('land.monthlyPurchases', createLandMonthlySystem({ land, getTimeInfo }))
    // Whoever played the day, the browser puts the finished buildings on its map.
    .register('construction.deliveries', async (_world, context) => {
      for (const building of await construction.deliverFinishedSites({ city: context.city, turn: context.time })) {
        getSharedEventBus().publish({ type: SITE_DELIVERED_EVENT, ...building });
      }
    });

  return {
    world,
    pipeline,

    /**
     * Un tick de simulation ECS (groupe `simulation`).
     * @param {{ city?: object, time?: number }} [context]
     */
    async runSimulation(context = {}) {
      const timings = await pipeline.runGroup('simulation', world, context);
      if (tickPerfEnabled()) {
        console.info(`[tick-perf] ecs systems ${timings.map(({ name, ms }) => `${name}=${ms.toFixed(1)}`).join(' ')}`);
      }
    },
  };
}
