/**
 * Thin ECS adapter — the day's worker redistribution, under the staffing plan of the hamlet (the Employment BC reads it).
 */
export function createEmploymentRedistributeSystem({ employment }) {
  return async function employmentRedistribute() {
    await employment.distributeCityWorkers();
  };
}
