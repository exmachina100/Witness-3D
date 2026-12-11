import test from 'node:test';
import assert from 'node:assert/strict';
import { printCheck } from '../src/printCheck.js';

/** A closed axis-aligned box mesh, corners lo..hi (model coordinates, y up), outward normals. */
function box(lo, hi, name = 'box') {
  const [x0, y0, z0] = lo, [x1, y1, z1] = hi;
  const P = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const F = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]];
  const indices = [];
  for (const [a, b, c, d] of F) indices.push(a, b, c, a, c, d);
  return { name, positions: P.flat(), indices };
}

test('a 40 x 30 x 20 block is watertight, has no overhang, and its thinnest wall is 20 mm', () => {
  const r = printCheck([box([0, 0, 0], [40, 20, 30])]);
  const m = r.meshes[0];
  assert.equal(m.watertight, true);
  assert.equal(m.manifold, true);
  assert.equal(m.overhang, 0);
  assert.ok(Math.abs(m.thinnest - 20) < 1e-6, `thinnest ${m.thinnest}`);
  assert.equal(r.lines.find(l => l[1] === 'SIZE')[2], '40 × 30 × 20 MM');
  assert.equal(r.ok, true);
});

test('a 0.6 mm plate fails the 1 mm wall', () => {
  const r = printCheck([box([0, 0, 0], [30, 0.6, 30])], { minWall: 1 });
  assert.ok(Math.abs(r.meshes[0].thinnest - 0.6) < 1e-6);
  assert.equal(r.lines.find(l => l[1] === 'THINNEST WALL')[0], 'bad');
  assert.ok(r.meshes[0].thinTris.length > 0);
});

test('an open mesh is not watertight; a raised block overhangs', () => {
  const open = box([0, 0, 0], [10, 10, 10]);
  open.indices = open.indices.slice(6);
  assert.equal(printCheck([open]).meshes[0].watertight, false);
  // Floating 5 mm above a plate block: its underside faces down off the plate.
  const r = printCheck([box([0, 0, 0], [10, 1, 10], 'plate'), box([0, 5, 0], [10, 6, 10], 'shelf')]);
  assert.ok(r.meshes[1].overhang > 0.2);
  assert.equal(r.lines.find(l => l[1].startsWith('OVERHANG'))[0], 'bad');
});
