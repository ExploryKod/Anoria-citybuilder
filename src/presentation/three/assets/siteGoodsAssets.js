/**
 * How the goods of a construction site are seen: carried by a builder, then in a pile on the site's ground. Data only.
 *
 * - `glb`: the model of one unit;
 * - `carried`: where it is held, in the units of the person's own model (they face +Z), its size and its turn in degrees;
 * - `pile`: one model per unit, stacked in rows shorter and shorter: `scale`, `step` between two of a row, `rise` between two rows (tiles), and where the pile stands on
 *   the footprint (`across`, `down`: fractions of it).
 */
const NATURE_KIT = '/resources/kenney_nature-kit/Models/GLTF format/';

export const SITE_GOOD_LOOKS = Object.freeze({
  wood: Object.freeze({
    glb: `${NATURE_KIT}log.glb`,
    carried: Object.freeze({ x: 0, y: 0.32, z: 0.26, scale: 0.7, yawDeg: 90 }),
    pile: Object.freeze({ scale: 0.7, step: 0.17, rise: 0.11, across: 0.3, down: 0.35 }),
  }),
  rock: Object.freeze({
    glb: `${NATURE_KIT}stone_smallA.glb`,
    carried: Object.freeze({ x: 0, y: 0.3, z: 0.28, scale: 0.7, yawDeg: 0 }),
    pile: Object.freeze({ scale: 0.6, step: 0.22, rise: 0.1, across: 0.7, down: 0.7 }),
  }),
});

/** The provisions an explorer leaves with, in his hands: a pot (`carried` as above). */
export const PROVISIONS_LOOK = Object.freeze({
  glb: `${NATURE_KIT}pot_small.glb`,
  carried: Object.freeze({ x: 0, y: 0.3, z: 0.28, scale: 0.8, yawDeg: 0 }),
});

/** The length of a pile's lowest row; the rows above lose one each, so a pile shows 10 units at the most. */
export const PILE_BASE = 4;

/** @param {string} good */
export function siteGoodLook(good) {
  const look = SITE_GOOD_LOOKS[good];
  if (!look) throw new Error(`[site goods] "${good}" has no look on a construction site (siteGoodsAssets.js)`);
  return look;
}
