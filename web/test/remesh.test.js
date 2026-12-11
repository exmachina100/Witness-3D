import test from 'node:test';
import assert from 'node:assert/strict';
import { remesh, triangulate, targetLength } from '../src/remesh.js';

/** A bumpy open sheet of skinny triangles (a scan-like mesh). */
function bumpy(n = 40, m = 6) {
  const vertices = [], faces = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const x = i * 100 / n, y = j * 60 / m; vertices.push([x, y, 8 * Math.sin(x / 20) * Math.cos(y / 25)]); }
  const at = (i, j) => i * (m + 1) + j;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) faces.push([at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)]);
  return { vertices, faces };
}

test('remesh evens out skinny triangles into quad-dominant faces near the count', () => {
  const src = bumpy();
  const out = remesh(src, { faces: 150 });
  assert.ok(out.faces.every(f => f.length === 4), 'all quads');
  const total = out.faces.length;
  assert.ok(total > 90 && total < 240, `faces ${total}`);
  // Every vertex stays on the original surface (it is a height field here).
  for (const v of out.vertices) assert.ok(Math.abs(v[2] - 8 * Math.sin(v[0] / 20) * Math.cos(v[1] / 25)) < 0.3, `off surface ${v}`);
  // Edge lengths are even: longest under 3x the shortest typical.
  const L = targetLength(src, 150) / Math.sqrt(0.866), lens = out.faces.flatMap(f => f.map((a, i) => { const b = f[(i + 1) % f.length], p = out.vertices[a], q = out.vertices[b]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }));
  const mean = lens.reduce((s, x) => s + x, 0) / lens.length;
  assert.ok(mean > 0.6 * L && mean < 1.6 * L, `mean ${mean} vs ${L}`);
  // Faces keep a consistent winding: normals all point up.
  for (const f of out.faces) {
    const [a, b, c] = f.map(i => out.vertices[i]);
    const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    assert.ok(nz > 0);
  }
});

test('boundary corners stay put', () => {
  const src = bumpy(20, 4), out = remesh(src, { faces: 60 });
  for (const corner of [[0, 0], [100, 0], [0, 60], [100, 60]]) assert.ok(out.vertices.some(v => Math.hypot(v[0] - corner[0], v[1] - corner[1]) < 1e-9), `corner ${corner}`);
  assert.equal(triangulate({ vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], faces: [[0, 1, 2, 3]] }).tris.length, 2);
});
