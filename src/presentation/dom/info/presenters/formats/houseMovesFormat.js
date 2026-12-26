import { getWorldCityById } from '../../../../../composition/worldCityCatalog.js';
import { BOOKING_ORIGINS, EXPEDITION_WAITS, EXPLORER_WORDS } from '../../../../../shared/population/ImmigrationCatalog.js';
import { groupsToFind } from '../../../../../shared/population/ExpeditionPolicy.js';
import { DEPARTURE_CAUSES } from '../../../../../shared/population/DepartureCauseCatalog.js';
import { deathCause } from '../../../../../shared/population/DeathCauseCatalog.js';
import { deathCountOf, mourningDaysLeft } from '../../../../../shared/population/MourningPolicy.js';
import { EXPLORER_POST, FOUNDER_POSTS } from '../../../../../shared/population/FounderPostCatalog.js';
import { MONTH_ABBREVS } from '../../../../../shared/time/TimeCalendar.js';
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

/** Where an explorer under way is, and what he found. @param {import('../../../../../shared/population/ExpeditionPolicy.js').Expedition} trip @param {number} turn */
export function journeyWords(trip, turn) {
  const { cityId, back, groups, visited, found } = trip;
  const where = groupsToFind(trip) > 0 ? `en route vers ${cityName(cityId)}` : `rentre de ${cityName(cityId)}`;
  const result = visited === 0 ? `cherche ${groups} groupe${groups > 1 ? 's' : ''}` : `${found} groupe${found > 1 ? 's' : ''} sur ${groups} convaincu${found > 1 ? 's' : ''}`;
  return `${where}, ${result}, de retour ${inDays(back - turn)}`;
}

/** @param {string} wait @returns {string} */
export function waitWords(wait) {
  const words = EXPEDITION_WAITS[wait];
  if (!words) throw new Error(`[explorer] an explorer waits for "${wait}", which ImmigrationCatalog.js does not word`);
  return words;
}

/**
 * Why the last inhabitants of an empty house left it, as causes of the catalog. Null when somebody lives there, or when nobody ever left it.
 * @param {{ pop: number, movedIn?: { turn: number } | null, movedOut?: { turn: number, causes: string[] } | null }} house
 * @returns {ReadonlyArray<typeof DEPARTURE_CAUSES[keyof typeof DEPARTURE_CAUSES]> | null}
 */
export function whyLeftEmpty({ pop, movedIn = null, movedOut = null, lastDeaths = null }) {
  // Those who came, or died, after that departure did not leave for its reasons.
  if (pop > 0 || movedOut === null || movedIn?.turn > movedOut.turn || lastDeaths?.turn > movedOut.turn) return null;
  if (!Array.isArray(movedOut.causes) || movedOut.causes.length === 0) throw new Error('[departure] the house does not say why its last inhabitants left (movedOut.causes)');
  return movedOut.causes.map(causeOf);
}

/** The deaths that emptied a house, null when somebody lives there or when its last inhabitants left it alive. */
function deathsThatEmptied({ pop, movedOut = null, lastDeaths = null }) {
  return pop === 0 && lastDeaths && !(movedOut?.turn >= lastDeaths.turn) ? lastDeaths : null;
}

const inWords = (causes) => causes.map(({ label }) => label.toLowerCase()).join(', ');

/** What the icon of an empty house means, with what became of its last inhabitants when there were any. @param {{ pop: number }} house its row */
export function emptyHouseMeaning(house) {
  const deaths = deathsThatEmptied(house);
  if (deaths) return `Maison vide, derniers habitants morts : ${inWords(Object.keys(deaths.causes).map(deathCause))}`;
  const reasons = whyLeftEmpty(house);
  return reasons ? `Maison vide, quittée pour : ${inWords(reasons)}` : 'Maison vide : personne n’y habite';
}

/** What a house in mourning says, null when it does not mourn. @param {{ type: string, pop: number }} house @param {number} turn */
export function mourningMeaning(house, turn) {
  const left = mourningDaysLeft(house, turn);
  return left > 0 ? `Maison en deuil : personne ne s’installe ici avant ${left} ${left > 1 ? 'jours' : 'jour'}` : null;
}

function causeOf(causeId) {
  const cause = DEPARTURE_CAUSES[causeId];
  if (!cause) throw new Error(`[departure] "${causeId}" is no cause of DepartureCauseCatalog.js`);
  return cause;
}

const daysAgo = (days) => (days <= 0 ? 'aujourd’hui' : days === 1 ? 'hier' : `il y a ${days} jours`);
const asSentence = (words) => words[0].toUpperCase() + words.slice(1);
const people = (count) => `${count} ${count > 1 ? 'habitants' : 'habitant'}`;
const died = (count) => `${people(count)} ${count > 1 ? 'sont morts' : 'est mort'}`;
const asReason = ({ icon, reason }) => ({ icon, text: asSentence(reason) });

/** How each line of the history is told: its icon, what happened, and the words of a cause. */
const HISTORY_WAYS = Object.freeze({
  in: { icon: '🏠', verb: 'arrivé', reasonOf: null },
  out: { icon: '🧳', verb: 'parti', reasonOf: (causeId) => asReason(causeOf(causeId)) },
  dead: { icon: '🕯️', verb: 'mort', reasonOf: (causeId) => ({ icon: deathCause(causeId).icon, text: deathCause(causeId).label }) },
});

/**
 * The history of a house, as the notice its first tab opens (noticeModal). Null for the founders' house: nobody comes to it nor leaves it.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 */
export function formatHouseHistory({ buildingType, buildingPop, houseMoves }) {
  if (houseIsOutsideHealth(buildingType) || !houseMoves) return null;
  const nobody = buildingPop > 0 ? 'Aucune arrivée, aucun départ ni décès depuis le début de la partie.' : 'Personne n’a encore habité ici.';
  return {
    title: 'Historique des habitants',
    message: houseMoves.length > 0 ? 'Du plus récent au plus ancien.' : nobody,
    items: houseMoves.map(({ way, count, year, monthIndex, dayInMonth, causes }) => ({
      label: `${HISTORY_WAYS[way].icon} ${people(count)} ${HISTORY_WAYS[way].verb}${count > 1 ? 's' : ''}`,
      // The date from the stamps written with the move, never from its turn.
      text: [
        `${dayInMonth} ${MONTH_ABBREVS[monthIndex]} | ${year === 0 ? '0 JC' : `${year} ap JC`}`,
        ...causes.map((causeId) => HISTORY_WAYS[way].reasonOf(causeId)).map(({ icon, text }) => `- ${icon} ${text}`),
      ].join('\n'),
    })),
  };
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
  const house = vm.buildingRow ? { ...vm.buildingRow, type: vm.buildingType, pop: vm.buildingPop } : null;
  const mourning = house ? mourningMeaning(house, vm.currentTurn) : null;
  const deaths = house && (mourning ? house.lastDeaths : deathsThatEmptied(house));
  if (mourning) lines.push({ icon: '🕯️', text: mourning });
  if (deaths) {
    lines.push({ icon: '🕯️', text: `${died(deathCountOf(deaths))} ${daysAgo(vm.currentTurn - deaths.turn)} :` });
    lines.push(...Object.keys(deaths.causes).map(HISTORY_WAYS.dead.reasonOf));
  }
  const reasons = house ? whyLeftEmpty(house) : null;
  if (reasons) {
    const { count, turn } = vm.buildingRow.movedOut;
    lines.push({ icon: '🧳', text: `Les ${count > 1 ? `${count} derniers habitants sont partis` : 'derniers habitants sont partis'} ${daysAgo(vm.currentTurn - turn)} :` });
    lines.push(...reasons.map(asReason));
  }
  if (expedition) lines.push({ icon: EXPLORER_WORDS.emoji, text: `${FOUNDER_POSTS[EXPLORER_POST].label} : ${journeyWords(expedition, vm.currentTurn)}` });
  if (expeditionWait) lines.push({ icon: EXPLORER_WORDS.emoji, text: `L’explorateur ne part pas : ${waitWords(expeditionWait)}` });
  return lines;
}
