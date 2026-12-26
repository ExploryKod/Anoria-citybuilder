import { PRESTIGE_LEVELS, UNKNOWN_CITY_LABEL } from './ImmigrationCatalog.js';

/**
 * The three levels of the city the HUD always shows: prestige, economy, health. A level is a step with its own figures: what it asks (`asks`), one threshold for each factor it looks at.
 * It holds as long as every threshold is met, and those of the steps before it. First values, to tune by playing; the rule is LevelPolicy.js, where the measures come from is cityLevels.js.
 */

/** What a step can ask for: the word and the sign the player reads, and the unit of its figure. */
export const LEVEL_FACTORS = Object.freeze({
  inhabitants: Object.freeze({ label: 'Habitants', emoji: '👥', unit: '' }),
  partners: Object.freeze({ label: 'Villes avec qui l’on échange', emoji: '🤝', unit: '' }),
  food: Object.freeze({ label: 'Alimentation', emoji: '🍞', unit: ' %' }),
  health: Object.freeze({ label: 'Santé physique', emoji: '❤️', unit: ' %' }),
  mind: Object.freeze({ label: 'Santé mentale', emoji: '🧠', unit: ' %' }),
  well: Object.freeze({ label: 'Habitants qui ne sont pas malades', emoji: '💪', unit: ' %' }),
  jobs: Object.freeze({ label: 'Habitants qui ont un emploi', emoji: '💼', unit: ' %' }),
  homes: Object.freeze({ label: 'Confort des maisons', emoji: '🏠', unit: ' %' }),
  realHomes: Object.freeze({ label: 'Habitants qui ont une vraie maison', emoji: '🏡', unit: ' %' }),
  workers: Object.freeze({ label: 'Travailleurs', emoji: '👷', unit: '' }),
  product: Object.freeze({ label: 'Production par habitant et par an', emoji: '🏭', unit: ' €' }),
});

const step = (label, asks) => Object.freeze({ label, asks: Object.freeze(asks) });

export const ECONOMY_LEVELS = Object.freeze([
  step('Naissante', { workers: 6 }),
  step('Modeste', { workers: 18, jobs: 30 }),
  step('Active', { workers: 40, jobs: 45, product: 20 }),
  step('Solide', { workers: 80, jobs: 60, product: 45 }),
  step('Prospère', { workers: 150, jobs: 75, product: 80 }),
  step('Florissante', { workers: 250, jobs: 85, product: 130 }),
]);

export const HEALTH_LEVELS = Object.freeze([
  step('Fragile', { health: 25, mind: 25 }),
  step('Médiocre', { health: 40, mind: 40, well: 50 }),
  step('Correcte', { health: 50, mind: 50, well: 70 }),
  step('Bonne', { health: 60, mind: 55, well: 85 }),
  step('Très bonne', { health: 70, mind: 65, well: 92 }),
  step('Excellente', { health: 80, mind: 75, well: 97 }),
]);

/** In the order the HUD shows them. `none`: what is read at level 0. */
export const CITY_LEVELS = Object.freeze({
  prestige: Object.freeze({ label: 'Prestige', emoji: '⭐', none: UNKNOWN_CITY_LABEL, levels: PRESTIGE_LEVELS }),
  economy: Object.freeze({ label: 'Économie', emoji: '💰', none: 'Inexistante', levels: ECONOMY_LEVELS }),
  health: Object.freeze({ label: 'Santé', emoji: '❤️', none: 'Critique', levels: HEALTH_LEVELS }),
});
