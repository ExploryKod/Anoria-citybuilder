import { typesHoldingRole } from '../shared/building-catalog/resourceRoleQueries.js';
import { ADVISED_SERVICES } from '../shared/population/DevelopmentCatalog.js';
import { solidityOf, solidityStatusOf } from '../shared/solidity/SolidityPolicy.js';
import { TimeManager } from '../shared/time/TimeManager.js';
import { getHousesReading } from './hudPopulationAggregates.js';
import { getSessionGameTime } from './sessionRuntime.js';

/**
 * What the chief advisor's report is written from (the Rapport tab): the active hamlet's figures as the other screens read them, gathered once when the report opens.
 * Nothing is computed a second way here, nothing is stored; the rules that judge them are the report's (advisorThemes.js).
 * @param {{ accounting: object, employment: object, housing: object, supply: object, construction: object, trade: object }} deps the session's contexts
 */
export async function readAdvisorFacts({ accounting, employment, housing, supply, construction, trade }) {
  const turn = getSessionGameTime();
  const { monthNumber } = TimeManager.getTimeInfo(turn);
  const [{ level, bookings, explorers }, budget, jobs, hunger, scarcity, health, houses, rows, sites, companies, threats, bank, relations, tradeYear] = await Promise.all([
    housing.describePrestige({ turn }),
    accounting.getBudgetPulse(),
    employment.getCityEmploymentSummary(),
    housing.getHunger(),
    supply.describeScarcity(),
    housing.getCityHealth({ periodKey: monthNumber }),
    getHousesReading({ periodKey: monthNumber, turn }),
    construction.listAllBuildingRows(),
    construction.listOpenSites(),
    accounting.listCompanyDebts(),
    accounting.listLiquidationThreats(),
    accounting.getBankSolvency(),
    trade.describeTradeRelations(),
    accounting.getTradeBalance(),
  ]);

  // Who gives each service: how many of its buildings stand, and how many people work there.
  const services = Object.fromEntries(Object.values(ADVISED_SERVICES).flat().map((category) => {
    const posts = typesHoldingRole('distributor', [category]).map((type) => jobs.byType[type]).filter(Boolean);
    return [category, {
      ...houses.services[category],
      buildings: posts.reduce((sum, { buildings }) => sum + buildings, 0),
      workers: posts.reduce((sum, { workers }) => sum + workers, 0),
    }];
  }));
  const wear = rows.map((row) => ({ type: row.type, solidity: solidityOf(row) })).filter(({ solidity }) => solidity !== null)
    .map(({ type, solidity }) => ({ type, status: solidityStatusOf(solidity) }));

  return {
    // Who will take the free places: groups come by themselves only to a city that is known.
    arrivals: { cityKnown: level > 0, bookings, explorers },
    budget,
    jobs,
    hunger,
    // The reserve says something only once the city keeps food in store: before, everyone gathers his own.
    food: scarcity.filter(({ categories, monthlyDemand }) => monthlyDemand > 0 && rows.some(({ type }) => typesHoldingRole('hub', categories).includes(type))),
    health,
    houses,
    services,
    sites,
    buildings: { atRisk: wear.filter(({ status }) => status === 'at-risk'), worn: wear.filter(({ status }) => status === 'warning'), sound: wear.length },
    companies: {
      count: companies.length,
      // The longest in debt first.
      indebted: companies.filter(({ owed }) => owed > 0).sort((a, b) => b.months - a.months),
      threats: companies.filter(({ id }) => threats.has(id)).map(({ id, type }) => ({ type, monthsLeft: threats.get(id) })).sort((a, b) => a.monthsLeft - b.monthsLeft),
      bank,
    },
    trade: { relations: relations.filter(({ status }) => status !== 'none'), year: tradeYear.total },
  };
}
