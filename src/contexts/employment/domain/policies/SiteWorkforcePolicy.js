import { crewFactsOf, crewsOfRow, presentIn } from '../../../../shared/building-catalog/siteCrewQueries.js';
import { compareIds } from '../../../../shared/ordering/compareIds.js';

/** The goods a company's yard holds. */
const yardOf = ({ type, instanceId, stocks }) => Object.fromEntries(Object.keys(crewFactsOf(type).yardGoods).map((good) => {
  if (!Number.isInteger(stocks[good])) throw new Error(`[sites] the yard ${instanceId} has no stock of "${good}"`);
  return [good, stocks[good]];
}));

/**
 * The construction companies that work today, in the order they are served: an organiser must be at work. Nobody else is theirs to send but the builders they hired and who are not
 * sick. The server has the same rule (anoria-rs/anoria-core/src/sites.rs).
 * @param {ReadonlyArray<object>} rows the hamlet's buildings
 * @returns {Array<{ level: number, id: string, type: string, x: number, y: number, organisers: number, builders: Record<string, number>, yard: Record<string, number> }>} `builders`: by trade
 */
export function depotsAtWork(rows) {
  return rows
    .filter((row) => crewFactsOf(row.type))
    .map((row) => {
      const builders = {};
      let organisers = 0;
      for (const crew of crewsOfRow(row)) {
        if (crew.role === 'organiser') organisers += presentIn(crew);
        else builders[crew.skill] = (builders[crew.skill] ?? 0) + presentIn(crew);
      }
      return { level: row.employees.crewLevel, id: row.instanceId, type: row.type, x: row.x, y: row.y, organisers, builders, yard: yardOf(row) };
    })
    .filter(({ organisers }) => organisers > 0)
    .sort((a, b) => compareIds(a.id, b.id));
}
