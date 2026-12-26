/**
 * Query (CQRS read): for each need of the citizens that is a stock (what they eat, the goods they wear out, their heat, their light), whether the producers
 * standing now make enough of it in theory, how many producer buildings are missing, and what really happened to it over the last twelve months: what the
 * producers sold on, what was sold to the houses, what was lost to spoilage, and what is in stock now at each stage (see SupplyBalancePolicy.js). The theory
 * comes from the catalog and the buildings standing now; what happened comes from the transfers logged.
 */
import { hasMakers } from '../../../../shared/building-identity/houseLevel.js';
import { isOperational } from '../../domain/policies/OperationalGatePolicy.js';
import { listRoleEntries } from '../../domain/policies/ResourceRolePolicy.js';
import { listQuantityConsumerNeeds } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { getFoundingCamp } from '../../../../shared/gameplay/foundingCamp.js';
import { MONTHS_PER_YEAR } from '../../../../shared/time/TimeCalendar.js';
import {
  chainVerdictOf,
  declaredCalendarOf,
  declaredYearlyYield,
  neverCollected,
  supplyBalanceOf,
  yearlyDemandOf,
  yearlyGatheredOf,
  yearlyUnitsOf,
} from '../../domain/policies/SupplyBalancePolicy.js';

const sum = (values) => values.reduce((total, value) => total + value, 0);

/**
 * What one buyer (a hub) last said of why it did not buy a good (see ProcessHubCollection): its own state when it is not working or is full, then the reasons it kept units
 * of that good out, each with the units refused.
 * @returns {Array<{ hubId: string, hubType: string, reason: string, units: number | null }>}
 */
function refusalsOfHub(hub, category) {
  const said = hub.collectionRefusals;
  if (!said) return [];
  const own = said.hubReason ? [{ hubId: hub.id, hubType: hub.type, reason: said.hubReason, units: null }] : [];
  const ofGood = Object.entries(said.goods?.[category]?.limits ?? {}).map(([reason, units]) => ({ hubId: hub.id, hubType: hub.type, reason, units }));
  return [...own, ...ofGood];
}

export class DescribeSupplyBalance {
  /**
   * @param {import('../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} supplyBuildingRepository
   * @param {object} deps
   * @param {(range: { fromKey: number, toKey: number }) => Promise<{ collected: Record<string, number>, sold: Record<string, number>, spoiled: Record<string, number> }>} deps.readChainFlows
   * @param {() => Promise<number>} deps.readWildMeals the meals of wild food the houses ate on the last day
   * @param {() => number} deps.currentMonthKey the current month, `year × MONTHS_PER_YEAR + monthIndex`
   */
  constructor(supplyBuildingRepository, { readChainFlows, readWildMeals, currentMonthKey }) {
    if ([readChainFlows, readWildMeals, currentMonthKey].some((read) => typeof read !== 'function')) {
      throw new Error('[supply] the supply balance needs the chain flows (readChainFlows), the wild food eaten (readWildMeals) and the current month (currentMonthKey)');
    }
    this.readWildMeals = readWildMeals;
    this.supplyBuildingRepository = supplyBuildingRepository;
    this.readChainFlows = readChainFlows;
    this.currentMonthKey = currentMonthKey;
  }

  async execute() {
    const toKey = this.currentMonthKey();
    const fromKey = Math.max(0, toKey - MONTHS_PER_YEAR + 1);
    const months = toKey - fromKey + 1;
    const flows = await this.readChainFlows({ fromKey, toKey });
    const balances = [];
    // A need with no total (water, energy: services handed out as a flag) has no stock to make, so no balance.
    for (const need of listQuantityConsumerNeeds().filter((entry) => entry.totalKey)) {
      const consumers = await this.supplyBuildingRepository.findByResourceRole('consumer', need.categories);
      const producers = (await this.supplyBuildingRepository.findByResourceRole('producer', need.categories)).filter(hasMakers);
      const hubs = await this.supplyBuildingRepository.findByResourceRole('hub', need.categories);
      const distributors = await this.supplyBuildingRepository.findByResourceRole('distributor', need.categories);
      const working = (building) => isOperational({ type: building.type, roadCount: building.roadCount, worker: building.worker, workerNeed: building.workerNeed });
      const stockOf = (buildings, category) => sum(buildings.map((building) => building.stocks?.[category] ?? 0));

      let capacity = 0;
      // A building that makes several of the goods is one building.
      const producersWorking = new Set();
      const goods = need.categories.map((category) => {
        const makers = producers.filter((producer) => listRoleEntries(producer.type, 'producer').some((role) => role.categories.includes(category)));
        // A recipe waiting for its own goods makes nothing.
        const makersWorking = makers.filter((maker) => working(maker) && maker.activityShortfall?.[category] !== true);
        for (const maker of makersWorking) {
          capacity += yearlyUnitsOf(listRoleEntries(maker.type, 'producer').find((role) => role.categories.includes(category)));
          producersWorking.add(maker.id);
        }
        const collected = flows.collected[category] ?? 0;
        return {
          category,
          producers: makers.length,
          working: makersWorking.length,
          collected,
          sold: flows.sold[category] ?? 0,
          spoiled: flows.spoiled[category] ?? 0,
          stocks: { producers: stockOf(makers, category), hubs: stockOf(hubs, category), distributors: stockOf(distributors, category) },
          neverCollected: neverCollected({ working: makersWorking.length, collected, months }),
          // What the buyers said of why they did not buy it (their own state, or the sellers'): { hubId, hubType, reason, units | null }
          refusals: hubs.flatMap((hub) => refusalsOfHub(hub, category)),
          calendar: declaredCalendarOf(category),
        };
      });

      const yieldPerBuilding = declaredYearlyYield(need.categories);
      const balance = supplyBalanceOf({
        demand: yearlyDemandOf(consumers, need.categories), gathered: need.mealByMeal ? yearlyGatheredOf(await this.readWildMeals(), need) : 0, capacity, yieldPerBuilding,
      });
      balances.push({
        totalKey: need.totalKey,
        categories: [...need.categories],
        producers: producers.length,
        working: producersWorking.size,
        yieldPerBuilding,
        ...balance,
        months,
        goods,
        observed: { collected: sum(goods.map((good) => good.collected)), sold: sum(goods.map((good) => good.sold)), spoiled: sum(goods.map((good) => good.spoiled)) },
        stocks: {
          producers: sum(goods.map((good) => good.stocks.producers)),
          hubs: sum(goods.map((good) => good.stocks.hubs)),
          distributors: sum(goods.map((good) => good.stocks.distributors)),
        },
        // What the markets said of why they did not buy from their hub (the leg after the hub): { marketId, marketType, reason }
        transferRefusals: distributors
          .filter((market) => market.transferRefusal)
          .map((market) => ({ marketId: market.id, marketType: market.type, reason: market.transferRefusal.reason })),
        // The founders alone live without goods, heat nor light: only their food cannot wait for the first settlers.
        needed: need.mealByMeal === true || consumers.some(({ type, pop }) => pop > 0 && type !== getFoundingCamp().buildingType),
        verdict: chainVerdictOf({ judged: balance.judged, buildingsMissing: balance.buildingsMissing, goods }),
      });
    }
    return balances;
  }
}
