import { TRADE_CATALOG } from '../trade-catalog/TradeCatalog.js';

/**
 * How people hear of the city and come to live in it (docs/gameplay/IMMIGRATION_AND_PRESTIGE.md): the explorer the player sends out, and the city's prestige. How a group moves in is in
 * HouseMovesCatalog.js. Data only, first values to tune by playing; the rules are PrestigePolicy.js and WelcomeHouseGroups.js, and the server's `immigration.rs` reads the same figures.
 */

/** The explorer, as the player reads him: a founders' post (FounderPostCatalog.js) and an activity of the citizens without a job (FreeActivityCatalog.js). */
export const EXPLORER_WORDS = Object.freeze({ label: 'Explorateur', plural: 'Explorateurs', emoji: '🧭' });

/** An explorer reaches a city this many days after he left, and is back home after this many: turns, whatever the length of a month. */
export const EXPEDITION_REACH_DAYS = 3;
export const EXPEDITION_DAYS = 6;

/** The meals he takes along, one a day: he eats nothing at home meanwhile. */
export const EXPEDITION_MEALS = 6;

/** What the city pays his household for a journey, in euros, when he leaves. */
export const EXPEDITION_PAY = 10;

/** The cities he goes to, one after the other: those of the region the city can trade with. */
export const EXPLORER_DESTINATIONS = Object.freeze(TRADE_CATALOG.map(({ cityId }) => cityId));

/** What a commercial partner in good standing adds to the city's fame, in inhabitants. */
export const FAME_PER_PARTNER = 12;

/**
 * The levels of the city's prestige, the first being 1; below it the city is unknown and nobody comes by himself. A level holds as long as its conditions, and those of the levels before it, do.
 * - `fame`: how known the city is: its inhabitants, and its partners (`FAME_PER_PARTNER`);
 * - `appeal`: from level 4 being known is not enough: the average of the city's assets (`APPEAL_ASSETS`), in percent;
 * - `everyDays`: a group decides to come by itself every so many days;
 * - `waitingGroups`: how many groups may wait for a house to be built when every house is taken.
 */
export const PRESTIGE_LEVELS = Object.freeze([
  Object.freeze({ label: 'On en parle', fame: 30, appeal: 0, everyDays: 10, waitingGroups: 0 }),
  Object.freeze({ label: 'Connue', fame: 70, appeal: 0, everyDays: 6, waitingGroups: 0 }),
  Object.freeze({ label: 'Réputée', fame: 130, appeal: 0, everyDays: 4, waitingGroups: 0 }),
  Object.freeze({ label: 'Attirante', fame: 220, appeal: 50, everyDays: 3, waitingGroups: 3 }),
  Object.freeze({ label: 'Recherchée', fame: 350, appeal: 65, everyDays: 2, waitingGroups: 6 }),
  Object.freeze({ label: 'Convoitée', fame: 550, appeal: 80, everyDays: 1, waitingGroups: 10 }),
]);

/** What the player reads of a city nobody has heard of. */
export const UNKNOWN_CITY_LABEL = 'Inconnue';

/** What makes people want to live there, each a share in percent (PrestigePolicy.js). */
export const APPEAL_ASSETS = Object.freeze({
  food: Object.freeze({ label: 'Alimentation', emoji: '🍞' }),
  health: Object.freeze({ label: 'Santé', emoji: '❤️' }),
  jobs: Object.freeze({ label: 'Emploi', emoji: '💼' }),
  homes: Object.freeze({ label: 'Confort des maisons', emoji: '🏠' }),
});

/** Who told a group of the city, and what the player reads of it. */
export const BOOKING_ORIGINS = Object.freeze({
  explorer: Object.freeze({ emoji: '🧭', words: 'convaincus par l’explorateur' }),
  renown: Object.freeze({ emoji: '⭐', words: 'attirés par le prestige de la ville' }),
});

/** Why an explorer who is ready does not leave. */
export const EXPEDITION_WAITS = Object.freeze({
  home: 'aucune maison n’a de place à proposer',
  food: `il lui faut ${EXPEDITION_MEALS} repas de provisions`,
  money: 'le Trésor ne peut pas le payer',
});
