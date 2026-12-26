import { resolveStatusIconPosition } from './meshUtils.js';
import { BUILDING_ASSETS } from '../assets/buildingAssets.js';

/**
 * Default status-icon anchor offsets and scales — fractions of the mesh's
 * local bounding box (see meshUtils.resolveStatusIconPosition), not absolute
 * units. Single source of truth for both the real game (scene.js) and the
 * /placement.html tuning tool, so the tool's starting point always matches
 * what the game actually falls back to.
 *
 * A per-building `statusIcons` entry in the mesh catalog (buildingAssets.js) takes precedence
 * over these defaults (see resolveIconAppearance below).
 */
export const STATUS_ICON_DEFAULTS = Object.freeze({
  road: { position: { x: -0.5, y: 1, z: 0 }, scale: { x: 0.6, y: 0.6, z: 1 }, spriteColor: null, backgroundColor: null },
  fallow: {
    position: { x: -0.8, y: 0.5, z: -0.2 },
    scale: { x: 0.4, y: 0.4, z: 0.4 },
    spriteColor: null,
    backgroundColor: 0xffe8e8,
  },
  'grow-food': {
    position: { x: -0.8, y: 0.5, z: -0.2 },
    scale: { x: 0.4, y: 0.4, z: 0.4 },
    spriteColor: null,
    backgroundColor: 0xffe8e8,
  },
  harvest: {
    position: { x: -0.8, y: 0.5, z: -0.2 },
    scale: { x: 0.4, y: 0.4, z: 0.4 },
    spriteColor: null,
    backgroundColor: 0xffe8e8,
  },
  'sell-food': {
    position: { x: -0.8, y: 0.5, z: -0.2 },
    scale: { x: 0.4, y: 0.4, z: 0.4 },
    spriteColor: null,
    backgroundColor: 0xffe8e8,
  },
  isBuying: {
    position: { x: -0.5, y: 0.5, z: 0 },
    scale: { x: 0.6, y: 0.6, z: 1 },
    spriteColor: 0x00ff00,
    backgroundColor: 0xffffff,
  },
  isCollecting: {
    position: { x: -0.5, y: 0.5, z: 0 },
    scale: { x: 0.6, y: 0.6, z: 1 },
    spriteColor: 0x00ff00,
    backgroundColor: 0xffffff,
  },
  'sold-to-hub': {
    position: { x: 0.5, y: 0.5, z: 0 },
    scale: { x: 0.5, y: 0.5, z: 1 },
    spriteColor: 0x00ff00,
    backgroundColor: 0xffffff,
  },
  'hub-full': {
    position: { x: 0.5, y: 0.5, z: 0 },
    scale: { x: 0.5, y: 0.5, z: 1 },
    spriteColor: null,
    backgroundColor: 0xffe8e8,
  },
  'failed-sell': {
    position: { x: 0.5, y: 0.5, z: 0 },
    scale: { x: 0.5, y: 0.5, z: 1 },
    spriteColor: null,
    backgroundColor: 0xffe8e8,
  },
  // Opposite corner from failed-sell (a problem buying in, not selling out) — never shown at the same time as
  // isBuying/isCollecting (hub/distributor roles), so a producer is free to use it.
  'input-shortage': {
    position: { x: -0.5, y: 0.5, z: 0 },
    scale: { x: 0.5, y: 0.5, z: 1 },
    spriteColor: null,
    backgroundColor: 0xe8ddff,
  },
  'no-resource': { position: { x: -0.5, y: 1, z: 0 }, scale: { x: 0.6, y: 0.6, z: 1 }, spriteColor: null, backgroundColor: null },
  // Opposite corner from the road and no-resource icons: a worn-out building may also lack a road or a resource.
  'collapse-risk': { position: { x: 0.5, y: 1, z: 0 }, scale: { x: 0.6, y: 0.6, z: 1 }, spriteColor: null, backgroundColor: null },
  // The corner of the collapse alert, which is shown alone: this one may stand beside the road and no-work icons, for a company in debt often lacks workers too.
  'unpaid-debts': { position: { x: 0.5, y: 1, z: 0 }, scale: { x: 0.4, y: 0.4, z: 1 }, spriteColor: null, backgroundColor: 0xffc266 },
  'founders-hungry': { position: { x: -0.5, y: 1, z: 0 }, scale: { x: 0.45, y: 0.45, z: 1 }, spriteColor: null, backgroundColor: 0xffc266 },
  // The corner of the road icon: an empty house without a road shows the road alone. The Kenney icon is white: it is tinted.
  'empty-house': { position: { x: -0.5, y: 1, z: 0 }, scale: { x: 0.45, y: 0.45, z: 1 }, spriteColor: 0x3a4350, backgroundColor: 0xffffff },
  // The same corner: a house that mourns is lived in. The icon is white too.
  mourning: { position: { x: -0.5, y: 1, z: 0 }, scale: { x: 0.45, y: 0.45, z: 1 }, spriteColor: 0x3a4350, backgroundColor: 0xffffff },
  'no-work': {
    position: { x: -0.8, y: 0.5, z: -0.2 },
    scale: { x: 0.5, y: 0.5, z: 0.5 },
    spriteColor: 0xff0000,
    backgroundColor: 0xffe8e8,
  },
  'no-work-service': {
    position: { x: -0.5, y: 0.5, z: 0 },
    scale: { x: 0.6, y: 0.6, z: 1 },
    spriteColor: 0xff0000,
    backgroundColor: 0xffe8e8,
  },
});

/**
 * Resolves both WHERE and HOW BIG a status icon (no-food, no-road,
 * isBuying, ...) should render on `mesh`: what the building's own mesh-catalog
 * entry declares (`statusIcons[iconKey]`: position and/or scale — either may be
 * omitted), otherwise the generic bounding-box-relative position with the given
 * default scale. The building is the one the game calls it (`userData.catalogId`),
 * so two buildings that share a kit mesh can still differ. Single choke point —
 * every status-sprite call site goes through this, and the /placement.html tool
 * prints the entry to paste into the building's `statusIcons`.
 *
 * @param {import('three').Object3D} mesh
 * @param {string} iconKey
 * @param {{x: number, y: number, z: number}} fallbackOffset
 * @param {{x: number, y: number, z: number}} fallbackScale
 * @returns {{
 *   position: {x: number, y: number, z: number},
 *   scale: {x: number, y: number, z: number},
 * }}
 */
export function resolveIconAppearance(mesh, iconKey, fallbackOffset, fallbackScale) {
  const override = BUILDING_ASSETS[mesh?.userData?.catalogId]?.statusIcons?.[iconKey];
  return {
    position: resolveStatusIconPosition(mesh, override?.position ?? fallbackOffset),
    scale: override?.scale ?? fallbackScale,
  };
}
