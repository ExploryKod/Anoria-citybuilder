/**
 * The credit ratings of a State and what each one means to a lender (docs/gameplay/PLAN_SOVEREIGN_RATING.plan.md). First values, to tune by playing.
 *   - `spread`: what the rating adds to the rate of a loan, per year;
 *   - `maxMonths`: the longest loan lenders grant at this rating.
 * Best first. `D` is a default: nobody lends.
 */
export const RATING_GRADES = Object.freeze([
  Object.freeze({ grade: 'AAA', spread: 0, maxMonths: 60 }),
  Object.freeze({ grade: 'AA', spread: 0.005, maxMonths: 60 }),
  Object.freeze({ grade: 'A', spread: 0.015, maxMonths: 60 }),
  Object.freeze({ grade: 'BBB', spread: 0.03, maxMonths: 60 }),
  Object.freeze({ grade: 'BB', spread: 0.06, maxMonths: 36 }),
  Object.freeze({ grade: 'B', spread: 0.1, maxMonths: 12 }),
  Object.freeze({ grade: 'CCC', spread: 0.18, maxMonths: 3 }),
  Object.freeze({ grade: 'D', spread: null, maxMonths: 0 }),
]);

/** A new State has no history: lenders start it here, and move it only once its accounts can be read. */
export const STARTING_GRADE = 'BBB';

/** The worst rating each kind of lender still lends at; a partner city's is in ExternalLenderCatalog. A bank of the city stays by its own State the longest. */
export const BANK_MINIMUM_GRADE = 'CCC';
export const COMMERCIAL_MINIMUM_GRADE = 'B';
