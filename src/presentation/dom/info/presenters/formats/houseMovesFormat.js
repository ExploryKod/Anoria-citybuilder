import { getWorldCityById } from '../../../../../composition/worldCityCatalog.js';
import { BOOKING_ORIGINS, EXPEDITION_WAITS, EXPLORER_WORDS } from '../../../../../shared/population/ImmigrationCatalog.js';
import { EXPLORER_POST, FOUNDER_POSTS } from '../../../../../shared/population/FounderPostCatalog.js';
import { houseIsOutsideHealth } from '../../../../../shared/population/workforceQueries.js';

/** Who is about to come to a house, and the explorer who left from it: pure format, read by the house's first tab and by its messages. */

/** @param {string} cityId */
export function cityName(cityId) {
  const city = getWorldCityById(cityId);
  if (!city) throw new Error(`[explorer] "${cityId}" is no city of the world`);
  return city.name;
}

/** "demain", "dans 3 jours", "aujourd’hui". @param {number} days */
export const inDays = (days) => (days <= 0 ? 'aujourd’hui' : days === 1 ? 'demain' : `dans ${days} jours`);

/** Who told a group of the city. @param {{ by: string, cityId: string | null }} booking */
export function originOf({ by, cityId }) {
  const origin = BOOKING_ORIGINS[by];
  if (!origin) throw new Error(`[booking] a place is booked by "${by}", which is no origin of ImmigrationCatalog.js`);
  return { emoji: origin.emoji, words: cityId ? `${origin.words} à ${cityName(cityId)}` : origin.words };
}

/** Where an explorer under way is. @param {{ cityId: string, back: number, found: boolean | null }} trip @param {number} turn */
export function journeyWords({ cityId, back, found }, turn) {
  if (found === null) return `en route vers ${cityName(cityId)}, de retour ${inDays(back - turn)}`;
  return found ? `a trouvé un groupe à ${cityName(cityId)}, de retour ${inDays(back - turn)}` : `n’a convaincu personne à ${cityName(cityId)}, de retour ${inDays(back - turn)}`;
}

/** @param {string} wait @returns {string} */
export function waitWords(wait) {
  const words = EXPEDITION_WAITS[wait];
  if (!words) throw new Error(`[explorer] an explorer waits for "${wait}", which ImmigrationCatalog.js does not word`);
  return words;
}

/**
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 * @returns {ReadonlyArray<{ icon: string, text: string }>}
 */
export function formatHouseMoves(vm) {
  const { booking = null, expedition = null, expeditionWait = null } = vm.buildingRow ?? {};
  const lines = [];
  if (booking) {
    const { emoji, words } = originOf(booking);
    lines.push({ icon: emoji, text: `Place réservée : ${booking.count} habitants arrivent ${inDays(booking.due - vm.currentTurn)}, ${words}` });
  } else if (vm.buildingRow && vm.buildingPop === 0 && !houseIsOutsideHealth(vm.buildingType)) {
    lines.push({ icon: '🏠', text: 'Maison vide : personne n’a encore réservé' });
  }
  if (expedition) lines.push({ icon: EXPLORER_WORDS.emoji, text: `${FOUNDER_POSTS[EXPLORER_POST].label} : ${journeyWords(expedition, vm.currentTurn)}` });
  if (expeditionWait) lines.push({ icon: EXPLORER_WORDS.emoji, text: `L’explorateur ne part pas : ${waitWords(expeditionWait)}` });
  return lines;
}
