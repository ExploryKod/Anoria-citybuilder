import { buildingCatalog } from '../building-catalog/buildingCatalog.js';

/**
 * The camp a new game starts with, as the catalog declares it (`foundingCamp`): the building that stands from the first day and how many founders live in it.
 * Exactly one building declares it.
 * @returns {{ buildingType: string, founders: number }}
 */
export function getFoundingCamp() {
  const declared = Object.entries(buildingCatalog).filter(([, definition]) => definition.foundingCamp);
  if (declared.length !== 1) throw new Error(`[founding camp] one building of the catalog declares \`foundingCamp\`, not ${declared.length}`);
  const [buildingType, { foundingCamp: { founders } }] = declared[0];
  if (!Number.isInteger(founders) || founders <= 0) throw new Error(`[founding camp] "${buildingType}" does not say how many founders it holds`);
  return { buildingType, founders };
}
