// Frames a model in a Studio view: the whole model in sight with room around it, the camera
// looking slightly down at its centre from the direction it already looks from.

/**
 * @param {object} THREE the three namespace in use (three or three/webgpu)
 * @param {THREE.PerspectiveCamera} camera
 * @param {{ target: THREE.Vector3, update?: () => void }} controls
 * @param {THREE.Object3D} object
 * @param {{ margin?: number }} [options] how many times the model's radius fits across the view
 * @returns {boolean} whether there was anything to frame
 */
export function frameObject(THREE, camera, controls, object, { margin = 1.6 } = {}) {
  if (!object) return false;
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return false;
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  if (!(sphere.radius > 0) || !Number.isFinite(sphere.radius)) return false;
  const dir = camera.position.clone().sub(controls.target);
  if (dir.lengthSq() < 1e-12) dir.set(0.6, 0.35, 0.75);
  dir.normalize();
  // Never from straight above or below: keep the horizon in a sensible place.
  dir.y = Math.min(Math.max(dir.y, 0.12), 0.6);
  dir.normalize();
  const vfov = camera.fov * Math.PI / 180, hfov = 2 * Math.atan(Math.tan(vfov / 2) * (camera.aspect || 1));
  const half = Math.min(vfov, hfov) / 2;
  const dist = margin * sphere.radius / Math.sin(half);
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).addScaledVector(dir, dist);
  camera.near = Math.max(1e-4, dist / 200);
  camera.far = dist * 200;
  camera.updateProjectionMatrix();
  controls.update?.();
  return true;
}
