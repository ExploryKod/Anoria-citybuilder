import { HAMLET_ACCESS, HAMLET_CATALOG } from '../../../../shared/hamlet-catalog/hamletCatalog.js';
import { getHamletMapSite } from '../../domain/catalogs/HamletMapCatalog.js';

/**
 * @param {object} deps
 * @param {() => Promise<Array<object>>} deps.listHamletsWithAccess
 * @param {() => string} deps.getActiveHamletId
 * @returns {Promise<{
 *   activeHamletId: string,
 *   totalHamlets: number,
 *   unlockedCount: number,
 *   hamlets: Array<{
 *     id: string,
 *     slug: string,
 *     name: string,
 *     access: 'active' | 'unlocked' | 'locked',
 *     natureSeeded?: boolean,
 *     canTravel: boolean,
 *     map: { hex: { q: number, r: number }, sprite: string, labelAnchor?: string },
 *   }>,
 * }>}
 */
export async function buildHamletsMapView({ listHamletsWithAccess, getActiveHamletId }) {
  const hamletsWithAccess = await listHamletsWithAccess();
  const activeHamletId = getActiveHamletId();

  const hamlets = hamletsWithAccess.map((hamlet) => {
    const site = getHamletMapSite(hamlet.slug);
    return {
      id: hamlet.id,
      slug: hamlet.slug,
      name: hamlet.name,
      access: hamlet.access,
      natureSeeded: hamlet.natureSeeded,
      canTravel: hamlet.access === HAMLET_ACCESS.unlocked,
      map: {
        hex: { q: site?.q ?? 0, r: site?.r ?? 0 },
        sprite: site?.sprite ?? 'hamlet',
        labelAnchor: site?.labelAnchor,
      },
    };
  });

  const unlockedCount = hamlets.filter((hamlet) => hamlet.access !== HAMLET_ACCESS.locked).length;

  return {
    activeHamletId,
    totalHamlets: HAMLET_CATALOG.length,
    unlockedCount,
    hamlets,
  };
}
