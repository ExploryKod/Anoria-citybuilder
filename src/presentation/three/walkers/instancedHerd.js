import * as THREE from 'three';

/** The poses kept of a second of animation. */
const POSES_PER_SECOND = 30;

/**
 * Many animals of one model drawn together: one draw per part of the model whatever their number, and no animation engine at work. The poses of each clip are worked out
 * once, the first time it plays; an animal is then a place, a clip and a time in it.
 *
 * @param {{ template: { scene: THREE.Object3D, animations: Record<string, THREE.AnimationClip> }, addToScene: (object: THREE.Object3D) => void }} deps
 *   `template`: the model as the citizen manager loads it (unskinned, its size on its root)
 */
export function createInstancedHerd({ template, addToScene }) {
  const model = template.scene.clone(true);
  const parts = [];
  model.traverse((node) => {
    if (node.isSkinnedMesh) throw new Error(`[herd] the part "${node.name}" is skinned: only models made of moving parts can be drawn together`);
    if (node.isMesh) parts.push(node);
  });
  if (parts.length === 0) throw new Error('[herd] the model has no part to draw');

  /** @type {Map<string, { poses: Float32Array, count: number, seconds: number }>} by clip name, the matrix of every part at every pose */
  const baked = new Map();
  function posesOf(clipName) {
    const known = baked.get(clipName);
    if (known) return known;
    const clip = template.animations[clipName];
    if (!clip) throw new Error(`[herd] the model has no clip "${clipName}" (it has ${Object.keys(template.animations).join(', ')})`);
    const mixer = new THREE.AnimationMixer(model);
    const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    const count = Math.max(1, Math.round(clip.duration * POSES_PER_SECOND));
    const poses = new Float32Array(count * parts.length * 16);
    for (let pose = 0; pose < count; pose += 1) {
      mixer.setTime(pose / POSES_PER_SECOND);
      model.updateMatrixWorld(true);
      parts.forEach((part, at) => part.matrixWorld.toArray(poses, (pose * parts.length + at) * 16));
    }
    // The parts back as the model has them: a clip moves only some of them
    mixer.stopAllAction();
    const result = { poses, count, seconds: clip.duration };
    baked.set(clipName, result);
    return result;
  }

  /** @type {THREE.InstancedMesh[]} */
  let meshes = [];
  let capacity = 0;

  function removeMeshes() {
    for (const mesh of meshes) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    meshes = [];
    capacity = 0;
  }

  /** Room for so many animals. The drawing is only made again when there is not enough. @param {number} count */
  function reserve(count) {
    if (count <= capacity) return;
    removeMeshes();
    capacity = Math.max(8, Math.ceil(count * 1.5));
    meshes = parts.map((part) => {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.name = `herd-${part.name}`;
      // Who is off screen is left out by the caller, one by one; and an animal is never what a click means
      mesh.frustumCulled = false;
      mesh.raycast = () => {};
      mesh.count = 0;
      mesh.visible = false;
      addToScene(mesh);
      return mesh;
    });
  }

  const place = new THREE.Matrix4();
  const matrix = new THREE.Matrix4();

  /** Draws these animals and no other. @param {ReadonlyArray<{ x: number, y: number, z: number, yaw: number, clip: string, time: number, once: boolean }>} animals */
  function draw(animals) {
    reserve(animals.length);
    animals.forEach((animal, index) => {
      const { poses, count } = posesOf(animal.clip);
      const at = Math.floor(animal.time * POSES_PER_SECOND);
      const pose = animal.once ? Math.min(at, count - 1) : at % count;
      place.makeRotationY(animal.yaw).setPosition(animal.x, animal.y, animal.z);
      meshes.forEach((mesh, part) => {
        matrix.fromArray(poses, (pose * parts.length + part) * 16).premultiply(place);
        mesh.setMatrixAt(index, matrix);
      });
    });
    for (const mesh of meshes) {
      mesh.count = animals.length;
      mesh.visible = animals.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return { draw, secondsOf: (clipName) => posesOf(clipName).seconds, dispose: removeMeshes };
}
