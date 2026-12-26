/**
 * The solidity of a building (docs/gameplay/PLAN_COLLAPSE.md): a bar from 0 to `SOLIDITY_MAX`, full when the building is built. A month whose upkeep is not paid (the State's too,
 * when its Treasury is empty) wears it by what its type declares below; a month whose upkeep is paid repairs it by `MONTHLY_REPAIR`. Only the upkeep counts: a company late with its wages keeps its walls. Under `WARNING_BELOW` the building wears the
 * alert sprite (a few months before the risk); under `RISK_BELOW` it may collapse each month, the chance rising linearly to `MAX_MONTHLY_COLLAPSE_CHANCE` at 0. A collapse
 * kills `CASUALTY_SHARE` of the people inside. First values, to tune by playing.
 */
export const SOLIDITY_MAX = 100;
export const MONTHLY_REPAIR = 2;

/** What a month without upkeep costs a building, by the category of its catalog entry. A field is nearly nothing to keep; a house stands longer than a workshop. */
export const MONTHLY_WEAR_BY_CATEGORY = Object.freeze({ farms: 1, houses: 2, markets: 4, industry: 4, public: 4, decoration: 4 });
/** The types that do not wear as their category does: the builders' yard is a fence and a few stones, a nuclear plant does not forgive. */
export const MONTHLY_WEAR_BY_TYPE = Object.freeze({ BuildersYard: 1, NuclearPlant: 6 });
export const WARNING_BELOW = 25;
export const RISK_BELOW = 15;
export const MAX_MONTHLY_COLLAPSE_CHANCE = 0.5;
export const CASUALTY_SHARE = 0.25;

/** The kinds of building that have no solidity: a road and the nature are not built to last, or to be kept up (BuildingKind.js). */
export const KINDS_WITHOUT_SOLIDITY = Object.freeze(['road', 'nature']);
