/** What the founders' hunger brings about in the game, whoever computed the day: the dépêches that warn the player, and the end of the game when one of them dies. */
import { STARVATION_ALERT_DAYS_LEFT, STARVATION_DAYS } from '../shared/population/MealCatalog.js';
import { workPercentOf, hungerStageOf, longestHunger } from '../shared/population/HouseMealPolicy.js';
import { isLoseMode } from '../config/loseMode.js';
import { recordDeaths } from './gameplayMortalityState.js';
import { getOrCreateCitizenRegistry } from './citizenRegistry.js';
import { getOrCreateIntelligenceContext } from './createIntelligenceContext.js';
import { getOrCreateConstructionContext } from './createConstructionContext.js';
import { foundersHouseOf } from '../shared/population/workforceQueries.js';
import { requireActiveHamletId } from '../core/persistence/hamlet/hamletSession.js';
import { TimeManager } from '../shared/time/TimeManager.js';

/**
 * @param {number} time
 * @returns {Promise<{ title: string, paragraphs: string[] } | null>} how the game ends, when a founder has starved to death; null while they all live
 */
export async function followFoundersHunger(time) {
  const table = foundersHouseOf(await getOrCreateConstructionContext().listAllBuildingRows())?.mealTable;
  if (!table) return null;
  const longest = longestHunger(table);
  if (hungerStageOf(longest).id === 'fed') return null;

  const canDie = isLoseMode();
  if (canDie && longest >= STARVATION_DAYS) return foundersEnd(table);

  const announce = (announcement) => getOrCreateIntelligenceContext().announceMilestone({ turn: time, ...announcement });
  const params = { workPercent: workPercentOf(table), daysLeft: STARVATION_DAYS - longest, canDie };
  // The first one is told once in the game; a founder about to die, each time it comes closer, once a year for each.
  await announce({ milestoneId: 'founders-hungry', params });
  if (canDie && STARVATION_ALERT_DAYS_LEFT.includes(params.daysLeft)) {
    await announce({ milestoneId: 'founders-starving', occurrence: `${TimeManager.getTimeInfo(time).year}-${params.daysLeft}`, params });
  }
  return null;
}

async function foundersEnd(table) {
  const dead = new Set(Object.keys(table.hunger).filter((id) => table.hunger[id] >= STARVATION_DAYS));
  recordDeaths(dead.size, 'famine');
  const citizens = [...(await getOrCreateCitizenRegistry().forHamlet(requireActiveHamletId())).values()].flat();
  const names = citizens.filter(({ id }) => dead.has(id)).map(({ firstName }) => firstName);
  if (names.length !== dead.size) throw new Error('[founders] a founder who starved is no citizen of the hamlet');
  const many = names.length > 1;
  return {
    title: 'La cité est abandonnée',
    paragraphs: [
      `${names.join(', ')} ${many ? 'sont morts' : 'est mort'} de faim, après ${STARVATION_DAYS} jours sans manger.`,
      'Les autres fondateurs ont perdu la foi. Ils ont plié bagage et sont partis : personne ne bâtira cette ville.',
    ],
  };
}
