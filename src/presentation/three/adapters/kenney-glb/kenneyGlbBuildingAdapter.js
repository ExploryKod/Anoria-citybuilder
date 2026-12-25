// Generic "one Kenney GLB per catalog id" BuildingSourceAdapter — single-tile
// pieces (road pieces, nature-kit trees and rocks…) loaded straight from the
// GLB URL the catalog entry declares (`geometry.glb`). The catalog only
// declares which GLB, base yaw (`transform.rotationDeg.y`), scale and height
// (`transform.positionOffsetY`, added to the world platform); everything
// specific to creating, positioning and rotating lives here.
//
// Behavior keyed off the entry's own `tags`, never off an id:
//  - 'road'   → marked exactly like the village roads were (`name = 'roads'`,
//               `userData.isRoad`) because neighbor detection, erase and
//               road-paint logic key on those, not on the mesh's source.
//  - 'nature' → Kenney's lit presentation (normalized materials + shadows).
//  - 'building' → `userData.isBuilding` (trees/rocks are not buildings).
// `presentation.brightness` (default 1) multiplies the model's colors — e.g. to
// lighten dark asphalt so walkers stand out; it lives in the catalog, not here.

import { ROAD_RUNTIME_MARKER } from '../../../../shared/building-catalog/roadQueries.js';
import { createEmptyStocks } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { setPlacementRotationStep, getPlacementYawAngle } from '../../placement/placementRotation.js';
import { registerBuildingSourceAdapter } from '../buildingSourceAdapterRegistry.js';
import { applyLitKenneyGltfPresentation } from '../kenney-nature/kenneyGltfPresentation.js';

export const KENNEY_GLB_PLATFORM_HEIGHT = 0.2;
const DEFAULT_OFFSET_Y = 0.05;

const loader = new GLTFLoader();
/** @type {Map<string, Promise<THREE.Object3D>>} */
const templateCache = new Map();

/**
 * Multiplies every material color of a template (materials are cloned first:
 * the loaded GLB's own materials are never shared across differently-tuned uses).
 *
 * @param {THREE.Object3D} root
 * @param {number} brightness
 */
function applyBrightness(root, brightness) {
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const tune = (material) => {
      const tuned = material.clone();
      tuned.color?.multiplyScalar(brightness);
      return tuned;
    };
    child.material = Array.isArray(child.material) ? child.material.map(tune) : tune(child.material);
  });
}

/**
 * Keeps only the triangles painted from a band of the model's colour atlas (`geometry.atlasBand`).
 * @param {THREE.Object3D} root
 * @param {ReadonlyArray<number>} band [min, max] of u, 0 to 1
 * @param {string} glbUrl named when nothing is left
 */
function keepAtlasBand(root, [min, max], glbUrl) {
  let kept = 0;
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const { index, attributes } = child.geometry;
    if (!index || !attributes.uv) throw new Error(`[kenneyGlbBuildingAdapter] "${glbUrl}" has no index or no uv: its atlasBand cannot be read`);
    const triangles = [];
    for (let i = 0; i < index.count; i += 3) {
      const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const u = corners.reduce((sum, corner) => sum + attributes.uv.getX(corner), 0) / 3;
      if (u >= min && u <= max) triangles.push(...corners);
    }
    kept += triangles.length;
    child.geometry = child.geometry.clone();
    child.geometry.setIndex(triangles);
  });
  if (kept === 0) throw new Error(`[kenneyGlbBuildingAdapter] nothing of "${glbUrl}" is painted from its atlasBand [${min}, ${max}]`);
}

/** How near a point of the model must be to the one the catalog names, in tiles. */
const SAME_POINT = 0.01;

/**
 * Moves points of the model, seen from above, at every height (`geometry.movedPoints`).
 * @param {THREE.Object3D} root
 * @param {ReadonlyArray<{ from: ReadonlyArray<number>, to: ReadonlyArray<number> }>} moves [x, z] each
 * @param {string} glbUrl named when the model has no such point
 */
function movePoints(root, moves, glbUrl) {
  const found = new Set();
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry = child.geometry.clone();
    const { position } = child.geometry.attributes;
    for (let i = 0; i < position.count; i += 1) {
      const move = moves.find(({ from }) => Math.hypot(position.getX(i) - from[0], position.getZ(i) - from[1]) < SAME_POINT);
      if (!move) continue;
      found.add(move);
      position.setX(i, move.to[0]);
      position.setZ(i, move.to[1]);
    }
  });
  const missing = moves.find((move) => !found.has(move));
  if (missing) throw new Error(`[kenneyGlbBuildingAdapter] "${glbUrl}" has no point at [${missing.from}] to move (movedPoints)`);
}

/**
 * @param {string} glbUrl
 * @param {boolean} lit apply Kenney's lit presentation (nature pieces)
 * @param {number} [brightness] color multiplier from the catalog (1 = untouched)
 * @param {ReadonlyArray<number> | null} [atlasBand] the part of the model that is drawn (null = all of it)
 * @param {ReadonlyArray<{ from: ReadonlyArray<number>, to: ReadonlyArray<number> }> | null} [movedPoints] points drawn elsewhere (null = none)
 * @returns {Promise<THREE.Object3D>}
 */
export function loadKenneyGlbTemplate(glbUrl, lit, brightness = 1, atlasBand = null, movedPoints = null) {
  const cacheKey = `${glbUrl}::${lit ? 'lit' : 'raw'}::${brightness}::${atlasBand ?? 'whole'}::${JSON.stringify(movedPoints)}`;
  if (!templateCache.has(cacheKey)) {
    const promise = loader.loadAsync(encodeURI(glbUrl)).then((gltf) => {
      if (lit) {
        applyLitKenneyGltfPresentation(gltf.scene, { role: 'prop' });
      } else {
        gltf.scene.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.receiveShadow = true;
          }
        });
      }
      if (atlasBand) keepAtlasBand(gltf.scene, atlasBand, glbUrl);
      if (movedPoints) movePoints(gltf.scene, movedPoints, glbUrl);
      if (brightness !== 1) {
        applyBrightness(gltf.scene, brightness);
      }
      return gltf.scene;
    });
    // A failed load must not stay cached forever.
    promise.catch(() => templateCache.delete(cacheKey));
    templateCache.set(cacheKey, promise);
  }
  return templateCache.get(cacheKey);
}

/**
 * @param {import('three').Object3D} mesh
 * @param {number} x
 * @param {number} y
 * @param {number} offsetY
 */
function setTilePosition(mesh, x, y, offsetY) {
  mesh.position.set(x, KENNEY_GLB_PLATFORM_HEIGHT + offsetY, y);
  mesh.userData.x = x;
  mesh.userData.y = y;
}

registerBuildingSourceAdapter('kenneyGlb', {
  async createMesh(x, y, { catalogEntry, buildingId, rotationStep = 0 }) {
    const glb = catalogEntry.geometry.glb;
    if (!glb) {
      throw new Error(`[kenneyGlbBuildingAdapter] catalog entry "${buildingId}" has no geometry.glb`);
    }
    const tags = catalogEntry.tags ?? [];
    const isRoad = tags.includes('road');
    const matte = tags.includes('nature') || catalogEntry.presentation?.matte === true;
    const template = await loadKenneyGlbTemplate(glb, matte, catalogEntry.presentation?.brightness ?? 1, catalogEntry.geometry.atlasBand ?? null, catalogEntry.geometry.movedPoints ?? null);

    const group = new THREE.Group();
    group.add(template.clone(true));
    group.name = isRoad ? ROAD_RUNTIME_MARKER : buildingId;

    const baseYaw = THREE.MathUtils.degToRad(catalogEntry.transform?.rotationDeg?.y ?? 0);
    const step = ((rotationStep % 4) + 4) % 4;
    group.rotation.y = baseYaw + step * (Math.PI / 2);
    group.scale.setScalar(catalogEntry.transform?.scale ?? 1);

    const offsetY = catalogEntry.transform?.positionOffsetY ?? DEFAULT_OFFSET_Y;
    group.userData = {
      id: buildingId,
      type: buildingId,
      name: buildingId,
      isBuilding: tags.includes('building'),
      isRoad,
      gridSize: 1,
      footprintWidth: 1,
      footprintDepth: 1,
      pop: 0,
      stocks: createEmptyStocks(),
      roads: 0,
      stage: 0,
      stageName: '',
      price: 0,
      maintenance: 0,
      baseYaw,
      placementOffsetY: offsetY,
    };
    setTilePosition(group, x, y, offsetY);
    return group;
  },
  repositionGhost(mesh, x, y, options = {}) {
    setTilePosition(mesh, x, y, mesh.userData?.placementOffsetY ?? DEFAULT_OFFSET_Y);
    const step = options.rotationStep ?? options.controllerRotationStep ?? 0;
    setPlacementRotationStep(mesh, options.baseYawAngle ?? mesh.userData?.baseYaw ?? 0, step);
  },
  // A single-tile mesh rotating in place — no footprint to recompute.
  rotationRequiresRespawn: false,
  // The catalog's base yaw is baked into the created mesh.
  resolveBaseYawAngle: (mesh) => getPlacementYawAngle(mesh),
});
