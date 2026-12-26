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

/**
 * The levels of the city's prestige, the first being 1; below it the city is unknown and nobody comes by himself. A level holds as long as what it asks, and what the levels before it ask, is met.
 * - `asks`: a threshold for each factor the level looks at (their words are `LEVEL_FACTORS`, CityLevelCatalog.js): the inhabitants, the cities the hamlet really trades with (goods sold or
 *   bought within the last year, `isTradingWith`), and how the settlers live, in percent. The inhabitants are one factor among others: no number of them makes up for the rest;
 * - `everyDays`: a group decides to come by itself every so many days;
 * - `waitingGroups`: how many groups may wait for a house to be built when every house is taken.
 */
export const PRESTIGE_LEVELS = Object.freeze([
  { label: 'On en parle', asks: { inhabitants: 24, food: 50 }, everyDays: 10, waitingGroups: 0 },
  { label: 'Connue', asks: { inhabitants: 48, food: 60, health: 50, jobs: 30 }, everyDays: 6, waitingGroups: 0 },
  { label: 'Réputée', asks: { inhabitants: 90, partners: 1, food: 70, health: 55, jobs: 45 }, everyDays: 4, waitingGroups: 0 },
  { label: 'Attirante', asks: { inhabitants: 150, partners: 2, food: 75, health: 60, jobs: 60, homes: 25 }, everyDays: 3, waitingGroups: 3 },
  { label: 'Recherchée', asks: { inhabitants: 240, partners: 3, food: 85, health: 65, jobs: 75, homes: 40 }, everyDays: 2, waitingGroups: 6 },
  { label: 'Convoitée', asks: { inhabitants: 360, partners: 4, food: 95, health: 75, jobs: 85, homes: 60 }, everyDays: 1, waitingGroups: 10 },
].map((level) => Object.freeze({ ...level, asks: Object.freeze(level.asks) })));

/** What the player reads of a city nobody has heard of. */
export const UNKNOWN_CITY_LABEL = 'Inconnue';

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
