/**
 * The food of the founders: what a forager brings back, what their camp keeps, and what days without a meal do to them. Data only, first values to tune by playing;
 * the rule is FounderHungerPolicy.js, and the server's (anoria-rs/anoria-core/src/founders.rs) reads the same figures.
 *
 * Meals are counted in portions, whole numbers, so that both sides find the same figures. A day is a turn: these thresholds do not follow the length of a month.
 */
export const PORTIONS_PER_MEAL = 100;

/**
 * What a well-fed forager brings back in a day: 4.4 meals, so that two of them feed the six founders, and six of them at a quarter of their strength (6.6 meals) still
 * feed the six and recover.
 */
export const FORAGER_DAILY_PORTIONS = 440;

/** How far from their camp the founders gather, in tiles (Manhattan). */
export const FORAGING_RANGE = 12;

/** The months of meals the camp's reserve holds for each founder: enough to cross a season that gives nothing. Once it is full, nobody gathers more. */
export const RESERVE_MONTHS = 4;

/** What days without a meal leave of a founder's work, in percent: the last stage reached is in force. */
export const HUNGER_STAGES = Object.freeze([
  Object.freeze({ id: 'fed', fromDays: 0, workPercent: 100 }),
  Object.freeze({ id: 'hungry', fromDays: 3, workPercent: 50 }),
  Object.freeze({ id: 'starving', fromDays: 15, workPercent: 25 }),
]);

/** A founder left this many days without a meal dies, in a game that can be lost: the others lose faith, and the game is over. */
export const STARVATION_DAYS = 30;

/** The days of hunger a meal makes up for. */
export const DAYS_A_MEAL_ERASES = 3;

/** The dépêche of a founder about to die comes when he has this many days left. */
export const STARVATION_ALERT_DAYS_LEFT = Object.freeze([15, 10, 5, 1]);

/** What the player reads about it. */
export const FOUNDER_HUNGER_LABELS = Object.freeze({
  fed: 'Bien nourri',
  reserve: 'Réserve du campement',
  lastBrought: 'Rapporté au dernier jour',
  inReach: 'Paniers sauvages à portée',
  nothingInReach: 'Rien en cette saison',
  work: 'Forme au travail',
  days: 'Sans manger',
});
