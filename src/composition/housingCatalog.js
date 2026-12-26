/**
 * Static housing catalog for presentation (no getOrCreate). Live housing
 * operations stay on housingOps.js, composition-internal only.
 */
export { computeHouseCitizenComposition } from '../contexts/housing/domain/policies/HouseCitizenCompositionPolicy.js';
export { splitUnfedByCause } from '../contexts/housing/domain/policies/HungerCausePolicy.js';
export { describeRelevantServiceCoverage } from '../contexts/housing/domain/policies/HouseLevelPolicy.js';
export { SEARCH_REFUSALS } from '../contexts/housing/application/commands/growth/SearchTenants.js';
