import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bodyPicking, makeDraggable, MATERIAL_DRAG } from './studio-pick.js';

function setup() {
  const handlers = {}, canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }) };
  const area = { addEventListener: (k, f) => { handlers[k] = f; } };
  const camera = new THREE.PerspectiveCamera(40, 2, 0.1, 100);
  camera.position.set(0, 0, 10); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const left = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2)); left.position.x = -3; left.updateMatrixWorld();
  const right = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2)); right.position.x = 3; right.updateMatrixWorld();
  const picks = [], drops = [];
  bodyPicking(THREE, { area, canvas: () => canvas, camera: () => camera, meshes: () => [left, right], onPick: m => picks.push(m), onDrop: (m, lib) => drops.push([m, lib]) });
  // screen x of each box's centre
  const sx = m => (m.position.clone().project(camera).x + 1) / 2 * 200;
  return { handlers, canvas, left, right, picks, drops, sx };
}
const transfer = data => ({ types: Object.keys(data), getData: k => data[k] ?? '', dropEffect: '' });

test('a click picks the body under it, a click on empty space picks none', () => {
  const s = setup();
  s.handlers.pointerdown({ clientX: s.sx(s.right), clientY: 50 });
  s.handlers.click({ target: s.canvas, clientX: s.sx(s.right), clientY: 50 });
  s.handlers.pointerdown({ clientX: 100, clientY: 5 });
  s.handlers.click({ target: s.canvas, clientX: 100, clientY: 5 });
  assert.deepEqual(s.picks, [s.right, null]);
});

test('a drag that orbits is not a pick', () => {
  const s = setup();
  s.handlers.pointerdown({ clientX: 10, clientY: 50 });
  s.handlers.click({ target: s.canvas, clientX: s.sx(s.left), clientY: 50 });
  assert.equal(s.picks.length, 0);
});

test('a swatch dropped on a body gives that body the library material', () => {
  const s = setup();
  let prevented = false;
  const dt = transfer({ [MATERIAL_DRAG]: JSON.stringify({ library: 7 }) });
  s.handlers.dragover({ dataTransfer: dt, preventDefault: () => { prevented = true; } });
  assert.ok(prevented, 'the view accepts the drag');
  s.handlers.drop({ dataTransfer: dt, preventDefault() {}, clientX: s.sx(s.left), clientY: 50 });
  s.handlers.drop({ dataTransfer: transfer({ 'text/plain': 'x' }), preventDefault() {}, clientX: s.sx(s.left), clientY: 50 });
  assert.deepEqual(s.drops, [[s.left, 7]]);
});

test('swatches carry the same drag data as Model\'s Materials tab', () => {
  let start; const el = { addEventListener: (k, f) => { if (k === 'dragstart') start = f; } };
  makeDraggable(el, '12');
  const data = {}; start({ dataTransfer: { setData: (k, v) => { data[k] = v; } } });
  assert.equal(el.draggable, true);
  assert.deepEqual(JSON.parse(data['application/x-w3d-material']), { library: 12 });
});
