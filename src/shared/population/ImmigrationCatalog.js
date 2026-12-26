import { TRADE_CATALOG } from '../trade-catalog/TradeCatalog.js';

/**
 * How people hear of the city and come to live in it (docs/gameplay/IMMIGRATION_AND_PRESTIGE.md): the explorer the player sends out, and the city's prestige. How a group moves in is in
 * HouseMovesCatalog.js. Data only, first values to tune by playing; the rules are PrestigePolicy.js and WelcomeHouseGroups.js, and the server's `immigration.rs` reads the same figures.
 */

/** The explorer, as the player reads him: a founders' post (FounderPostCatalog.js) and an activity of the citizens without a job (FreeActivityCatalog.js). */
export const EXPLORER_WORDS = Object.freeze({ label: 'Explorateur', plural: 'Explorateurs', emoji: '🧭' });

/**
 * An explorer looks for one group after the other, a city for each. A group takes him this many days (turns, whatever the length of a month), so as many meals: he takes along one a day, and eats
 * nothing at home meanwhile. He leaves as soon as his house holds the meals of one group, and goes for more, up to the most below, when it can spare them (`FeedHouses.provisionsOf`).
 */
export const EXPEDITION_MEALS_PER_GROUP = 2;
export const EXPEDITION_MAX_GROUPS = 3;

/** He reaches a city this many days after he left home, or the city before. */
export const EXPEDITION_REACH_DAYS = 1;

/** What the city pays his household for a journey, however many groups he looks for, in euros, when he leaves. */
export const EXPEDITION_PAY = 10;

/** The cities he goes to, one after the other: those of the region the city can trade with. */
export const EXPLORER_DESTINATIONS = Object.freeze(TRADE_CATALOG.map(({ cityId }) => cityId));

/**
 * The levels of the city's prestige, the first being 1; below it the city is unknown and nobody comes by himself. A level holds as long as what it asks, and what the levels before it ask, is met.
 * - `asks`: a threshold for each factor the level looks at (their words are `LEVEL_FACTORS`, CityLevelCatalog.js): the inhabitants, the cities the hamlet really trades with (goods sold or
 *   bought within the last year, `isTradingWith`), and how the settlers live, in percent (`realHomes`: the share of them who do not sleep in a tent). The inhabitants are one factor among others: no number of them makes up for the rest;
 * - `everyDays`: a group decides to come by itself every so many days;
 * - `waitingGroups`: how many groups may wait for a house to be built when every house is taken;
 * - `wealthyEvery`: one group out of so many that come by themselves is already rich (none at 0), when an empty real house can be bought where everything is there for it to reach `WEALTHY_HOME_LEVEL`.
 */
export const PRESTIGE_LEVELS = Object.freeze([
  { label: 'On en parle', asks: { inhabitants: 24, food: 50 }, everyDays: 10, waitingGroups: 0, wealthyEvery: 0 },
  { label: 'Connue', asks: { inhabitants: 48, food: 60, health: 50, jobs: 30, realHomes: 20 }, everyDays: 6, waitingGroups: 0, wealthyEvery: 0 },
  { label: 'Réputée', asks: { inhabitants: 90, partners: 1, food: 70, health: 55, jobs: 45, realHomes: 35 }, everyDays: 4, waitingGroups: 0, wealthyEvery: 0 },
  { label: 'Attirante', asks: { inhabitants: 150, partners: 2, food: 75, health: 60, jobs: 60, homes: 25, realHomes: 50 }, everyDays: 3, waitingGroups: 3, wealthyEvery: 10 },
  { label: 'Recherchée', asks: { inhabitants: 240, partners: 3, food: 85, health: 65, jobs: 75, homes: 40, realHomes: 65 }, everyDays: 2, waitingGroups: 6, wealthyEvery: 7 },
  { label: 'Convoitée', asks: { inhabitants: 360, partners: 4, food: 95, health: 75, jobs: 85, homes: 60, realHomes: 80 }, everyDays: 1, waitingGroups: 10, wealthyEvery: 4 },
].map((level) => Object.freeze({ ...level, asks: Object.freeze(level.asks) })));

/** What a group that comes already rich brings from abroad, in euros. Under the second figure (its account and its savings together) it cannot wait any longer for what it came for. */
export const WEALTHY_FORTUNE = 1500;
export const WEALTHY_FLOOR = 100;

/** The rich take only the noble trades: those a house grants from this level on. Until then they live on their fortune, with no benefit. */
export const WEALTHY_HOME_LEVEL = 3;

/** How far around an empty house, in tiles, its future comfort is read on the houses where somebody lives. */
export const WEALTHY_NEIGHBOURHOOD = 8;

/** What the player reads of a city nobody has heard of. */
export const UNKNOWN_CITY_LABEL = 'Inconnue';

/** Who told a group of the city, and what the player reads of it. */
export const BOOKING_ORIGINS = Object.freeze({
  explorer: Object.freeze({ emoji: '🧭', words: 'convaincus par l’explorateur' }),
  renown: Object.freeze({ emoji: '⭐', words: 'attirés par le prestige de la ville' }),
  wealth: Object.freeze({ emoji: '💎', words: 'déjà riches, attirés par le prestige de la ville : ils achètent leur maison' }),
});

/** Why an explorer who is ready does not leave. */
export const EXPEDITION_WAITS = Object.freeze({
  home: 'aucune maison n’a de place à proposer',
  food: `il lui faut ${EXPEDITION_MEALS_PER_GROUP} repas de provisions, pris chez lui`,
  money: 'le Trésor ne peut pas le payer',
});
