import test from 'node:test';
import assert from 'node:assert/strict';
import { shrinkWrap } from '../src/shrinkWrap.js';

/** A box mesh as positions/indices (outward winding). */
function box([x0, y0, z0], [x1, y1, z1]) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const q = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]];
  return { positions: v.flat(), indices: q.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]) };
}
const volume = ({ positions: P, indices: I }) => {
  let s = 0;
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map(i => [P[3 * i], P[3 * i + 1], P[3 * i + 2]]);
    s += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return s;
};
const watertight = ({ indices: I }) => {
  const e = new Map();
  for (let t = 0; t < I.length; t += 3) for (let j = 0; j < 3; j++) { const a = I[t + j], b = I[t + (j + 1) % 3]; e.set(`${a},${b}`, (e.get(`${a},${b}`) ?? 0) + 1); }
  for (const [k, n] of e) { const [a, b] = k.split(','); if (n !== 1 || e.get(`${b},${a}`) !== 1) return false; }
  return true;
};

test('overlapping boxes wrap into one closed outward mesh', () => {
  const out = shrinkWrap([box([0, 0, 0], [20, 20, 20]), box([10, 10, 10], [35, 25, 25])], { voxel: 0.5, offset: 0.5 });
  assert.ok(out.indices.length > 0);
  assert.ok(watertight(out), 'every edge shared by exactly two faces, opposite ways');
  const union = 20 ** 3 + 25 * 15 * 15 - 10 * 10 * 10;
  const v = volume(out);
  assert.ok(v > union && v < union * 1.25, `volume ${v} vs ${union}`);
});

test('a narrow gap between parts is bridged', () => {
  // Two blocks 0.6 mm apart: with a 0.5 mm offset the wrap closes over the gap (one shell).
  const out = shrinkWrap([box([0, 0, 0], [10, 10, 10]), box([10.6, 0, 0], [20.6, 10, 10])], { voxel: 0.4, offset: 0.5 });
  assert.ok(watertight(out));
  // One shell: the vertex graph is connected.
  const adj = new Map();
  for (let t = 0; t < out.indices.length; t += 3) for (let j = 0; j < 3; j++) { const a = out.indices[t + j], b = out.indices[t + (j + 1) % 3]; (adj.get(a) ?? adj.set(a, []).get(a)).push(b); }
  const seen = new Set([out.indices[0]]), st = [out.indices[0]];
  while (st.length) for (const w of adj.get(st.pop()) ?? []) if (!seen.has(w)) { seen.add(w); st.push(w); }
  assert.equal(seen.size, adj.size);
});
