import { isWorkplaceType } from './resourceRoleQueries.js';

/**
 * A staffing figure of a building's row. A workplace (the catalog gives it staff) must have it: a missing one is a defect, never "nobody". A building that
 * hires nobody has none.
 * @param {{ type?: string, instanceId?: string, employees?: { worker?: number, worker_need?: number } }} row
 * @param {'worker' | 'worker_need'} field
 * @returns {number}
 */
export function staffFigureOf(row, field) {
  const figure = row.employees?.[field];
  if (Number.isFinite(figure)) return figure;
  if (isWorkplaceType(row.type)) throw new Error(`[staffing] ${row.instanceId ?? 'a building'} (${row.type}) is a workplace without employees.${field}`);
  return 0;
}
