import { CITY_LEVELS } from '../shared/population/CityLevelCatalog.js';
import { levelReached } from '../shared/population/LevelPolicy.js';
import { getSessionGameTime } from './sessionRuntime.js';

/**
 * The city's three levels as the HUD shows them (CityLevelCatalog.js), read from the figures the other screens show; nothing is stored.
 * `level` is null while there is nothing to judge: health is read on the settlers, the founders do not fall ill.
 * @param {{ housing: { describePrestige: Function }, accounting: { getHamletEconomy: Function }, supply: { describeFoodAtHand: Function } }} deps the session's contexts
 * @returns {Promise<Record<keyof typeof CITY_LEVELS, { level: number | null, measures: Record<string, number | null> }>>} the prestige also says who is about to come (`arrivals`), at that `turn`; the economy, what there is to eat (`food`)
 */
export async function readCityLevels({ housing, accounting, supply }) {
  const turn = getSessionGameTime();
  const [prestige, economy, food] = await Promise.all([housing.describePrestige({ turn }), accounting.getHamletEconomy(), supply.describeFoodAtHand()]);
  const { settlers } = prestige;
  const measures = {
    ...settlers,
    // Too few months of accounts say nothing of the product: it is not known yet.
    product: economy.ready && economy.population > 0 ? Math.floor(economy.gdp / economy.population) : null,
  };
  return {
    prestige: { level: prestige.level, measures: prestige.measures, arrivals: prestige, turn },
    economy: { level: levelReached(CITY_LEVELS.economy.levels, measures), measures, food },
    health: { level: settlers.citizens === 0 ? null : levelReached(CITY_LEVELS.health.levels, measures), measures },
  };
}
