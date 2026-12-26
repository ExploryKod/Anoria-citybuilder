/**
 * The meals of the houses: what a forager brings back, what a house keeps of it, and what days without a meal do to its people. Data only, first values to tune by playing;
 * the rule is HouseMealPolicy.js, and the server's (anoria-rs/anoria-core/src/meals.rs) reads the same figures.
 *
 * Meals are counted in portions, whole numbers, so that both sides find the same figures. A day is a turn: these thresholds do not follow the length of a month.
 */
export const PORTIONS_PER_MEAL = 100;

/** What a well-fed forager brings back in a day: a meal and a half, so that four of them feed a house of six. */
export const FORAGER_DAILY_PORTIONS = 150;

/** Hunger never leaves a forager less than this share of what he brings, in percent: six starving people still bring more than the six of them eat, and can recover. */
export const FORAGING_MIN_WORK_PERCENT = 75;

/** How far from their house people gather, in tiles (Manhattan). */
export const FORAGING_RANGE = 12;

/** The days of meals a house gathers ahead: wild food goes bad, so once it holds that much for everyone nobody gathers more. */
export const FORAGING_DAYS_AHEAD = 2;

/** What days without a meal leave of someone's work, in percent: the last stage reached is in force. */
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
export const MEAL_LABELS = Object.freeze({
  fed: 'Bien nourri',
  reserve: 'Paniers entamés',
  fresh: 'Cueillette en réserve',
  foragers: 'Cueillent et chassent',
  lastBrought: 'Rapporté au dernier jour',
  inReach: 'Paniers sauvages à portée',
  nothingInReach: 'Rien en cette saison',
  work: 'Forme au travail',
  days: 'Sans manger',
});
