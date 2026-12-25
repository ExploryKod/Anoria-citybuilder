// "Several Kenney GLBs on one plot" BuildingSourceAdapter — a building assembled from small models (the tents of a camp).
// The catalog entry declares them in `geometry.parts`: { glb, x, z, yawDeg, scale }, `x` / `z` in tiles from the centre of the plot,
// the plot being the footprint the game reserves for the building.

import * as THREE from 'three';
import { resolveFootprint } from '../../../../shared/asset-footprint/resolveFootprint.js';
import { registerBuildingSourceAdapter } from '../buildingSourceAdapterRegistry.js';
import { KENNEY_GLB_PLATFORM_HEIGHT, loadKenneyGlbTemplate } from './kenneyGlbBuildingAdapter.js';

/** @param {THREE.Object3D} mesh the plot's lowest corner is on tile (x, y) */
function setPlotPosition(mesh, x, y) {
  const { footprintWidth, footprintDepth, placementOffsetY } = mesh.userData;
  mesh.position.set(x + (footprintWidth - 1) / 2, KENNEY_GLB_PLATFORM_HEIGHT + placementOffsetY, y + (footprintDepth - 1) / 2);
  mesh.userData.x = x;
  mesh.userData.y = y;
}

registerBuildingSourceAdapter('kenneyGlbGroup', {
  async createMesh(x, y, { catalogEntry, buildingId, plotBuildingId, rotationStep = 0 }) {
    const parts = catalogEntry.geometry.parts;
    if (!parts?.length) throw new Error(`[kenneyGlbGroupBuildingAdapter] catalog entry "${buildingId}" has no geometry.parts`);
    const offsetY = catalogEntry.transform?.positionOffsetY;
    if (!Number.isFinite(offsetY)) throw new Error(`[kenneyGlbGroupBuildingAdapter] catalog entry "${buildingId}" has no transform.positionOffsetY`);
    const templates = await Promise.all(parts.map((part) => loadKenneyGlbTemplate(part.glb, true)));

    const group = new THREE.Group();
    group.name = buildingId;
    parts.forEach((part, index) => {
      const model = new THREE.Group();
      model.add(templates[index].clone(true));
      model.position.set(part.x, 0, part.z);
      model.rotation.y = THREE.MathUtils.degToRad(part.yawDeg);
      model.scale.setScalar(part.scale);
      group.add(model);
    });

    const step = ((rotationStep % 4) + 4) % 4;
    const plot = resolveFootprint(plotBuildingId ?? buildingId);
    const swap = step % 2 === 1;
    group.rotation.y = step * (Math.PI / 2);
    group.userData = {
      id: buildingId,
      type: buildingId,
      name: buildingId,
      isBuilding: true,
      isRoad: false,
      gridSize: Math.max(plot.width, plot.depth),
      footprintWidth: swap ? plot.depth : plot.width,
      footprintDepth: swap ? plot.width : plot.depth,
      placementOffsetY: offsetY,
    };
    setPlotPosition(group, x, y);
    return group;
  },
  repositionGhost: setPlotPosition,
  // The footprint can swap width and depth on odd rotation steps
  rotationRequiresRespawn: true,
  // The rotation step is applied to the mesh here, there is no other baseline
  resolveBaseYawAngle: () => 0,
});
