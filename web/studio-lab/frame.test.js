import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { frameObject } from './frame.js';

test('a model is framed whole, with room around it', () => {
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 100);
  camera.position.set(3.8, 2.3, 5);
  const controls = { target: new THREE.Vector3(0, 1, 0), update() {} };
  const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
  box.position.y = 1;
  box.updateMatrixWorld();
  assert.equal(frameObject(THREE, camera, controls, box), true);
  assert.deepEqual(controls.target.toArray().map(v => +v.toFixed(6)), [0, 1, 0]);
  const r = Math.sqrt(3), dist = camera.position.distanceTo(controls.target);
  // The bounding sphere fills at most 1/1.6 of the narrower field of view.
  assert.ok(dist >= 1.6 * r / Math.sin(19 * Math.PI / 180) - 1e-9);
  // Looking down at it, never from straight above.
  const dy = (camera.position.y - controls.target.y) / dist;
  assert.ok(dy > 0.1 && dy <= 0.6, String(dy));
});

test('nothing to frame leaves the camera alone', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(1, 2, 3);
  assert.equal(frameObject(THREE, camera, { target: new THREE.Vector3() }, new THREE.Group()), false);
  assert.deepEqual(camera.position.toArray(), [1, 2, 3]);
});
