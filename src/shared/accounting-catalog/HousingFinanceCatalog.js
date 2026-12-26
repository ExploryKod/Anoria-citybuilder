/**
 * How a real house is paid for (docs/gameplay/TENTS_AND_HOUSES.md): the land, bought from the city, and the works, billed day after day by the construction company. Data only, first
 * values to tune by playing. The server reads the same figures from the exported catalogs (anoria-rs/anoria-core/src/mortgages.rs).
 */

/** What the city asks for a tile of the ground a house stands on, in euros. */
export const HOUSE_LAND_PRICE_PER_TILE = 10;

/** What a house that stands is sold, its ground with it, in percent of its rental value (socialCategoryCatalog.js): about what a new one costs at level 1. */
export const HOUSE_PRICE_PERCENT = 36;

/** The share of a household's income an instalment may take: what the city asks before it lends. */
export const MORTGAGE_PRUDENCES = Object.freeze([
  Object.freeze({ share: 0.25, label: 'Prudent' }),
  Object.freeze({ share: 0.35, label: 'Normal' }),
  Object.freeze({ share: 0.5, label: 'Risqué' }),
]);

/** The instalments the player can put off in one go: the loan lasts that much longer. */
export const MORTGAGE_DEFERRAL_MONTHS = 3;

/** The account of what the households owe the city, apart from the loans to the companies (274): the envelope is read from its balance. And the account of what will never be repaid. */
export const MORTGAGE_ACCOUNT = '2748';
export const MORTGAGE_LOSS_ACCOUNT = '6542';
