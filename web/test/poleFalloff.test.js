import test from 'node:test';
import assert from 'node:assert/strict';
import { falloff, weights, mirrorOf, poleMoves } from '../src/poleFalloff.js';

// A 5 × 5 flat net, 10 mm apart.
const net = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => [i * 10, j * 10, 0]));
const up = () => [0, 0, 4];

test('the falloff is 1 at the pick and 0 from the edge of its reach', () => {
  assert.equal(falloff(0), 1);
  assert.equal(falloff(1), 0);
  assert.equal(falloff(2), 0);
  assert.equal(falloff(0.5), 0.5);
});

test('with Proportional off only the picked point moves', () => {
  const m = poleMoves([net], [{ face: 0, n: 12 }], up);
  assert.deepEqual(m, [[0, 12, [0, 0, 4]]]);
});

test('with Proportional on all, the points round the pick follow less the further they are', () => {
  const m = new Map(poleMoves([net], [{ face: 0, n: 12 }], up, { mode: 'all', fu: 2, fv: 2 }).map(([, n, d]) => [n, d[2]]));
  assert.equal(m.get(12), 4);
  assert.ok(m.get(13) > 0 && m.get(13) < 4, `${m.get(13)}`);
  assert.ok(m.get(18) < m.get(13), 'a diagonal neighbour moves less than a side one');
  assert.ok(!m.has(10) && !m.has(14), 'two columns away is out of reach');
  // A wider falloff in V reaches further along the columns.
  const wide = new Map(poleMoves([net], [{ face: 0, n: 12 }], up, { mode: 'all', fu: 1, fv: 3 }).map(([, n, d]) => [n, d[2]]));
  assert.ok(wide.has(10) && !wide.has(2));
});

test('with Proportional on the selection, the middle of the picks moves most', () => {
  const picks = [11, 12, 13].map(n => ({ face: 0, n }));
  const w = new Map(weights([net], picks, { mode: 'selected', fu: 2, fv: 2 }).map(x => [x.n, x.w]));
  assert.equal(w.get(12), 1);
  assert.ok(w.get(11) < 1 && w.get(11) > 0 && Math.abs(w.get(11) - w.get(13)) < 1e-12);
  assert.ok(!w.has(10));
});

test('mirror moves the point across the net, its move reflected', () => {
  assert.equal(mirrorOf(5, 5, 1, 'v'), 3);
  assert.equal(mirrorOf(5, 5, 5, 'u'), 15);
  assert.equal(mirrorOf(5, 5, 2, 'v'), null);
  // Moving point (0, 1) towards +y moves (0, 3) towards −y; an upward move stays upward.
  const m = new Map(poleMoves([net], [{ face: 0, n: 1 }], () => [0, 2, 3], { mirror: 'v' }).map(([, n, d]) => [n, d]));
  assert.deepEqual(m.get(1), [0, 2, 3]);
  assert.deepEqual(m.get(3), [0, -2, 3]);
});

test('Slide Surface CV with Proportional: each following point slides its own way, by its share', async () => {
  const { slidePoles } = await import('../src/polesEdit.js');
  // A net bent along v, so sliding in u at each point goes its own way.
  const bent = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => [i * 10, j * 10, i * i]));
  const by = (q, face, n) => slidePoles(bent, [n], 2, 'u')[0][1];
  const m = new Map(poleMoves([bent], [{ face: 0, n: 12 }], by, { mode: 'all', fu: 2, fv: 2 }).map(([, n, d]) => [n, d]));
  assert.ok(Math.abs(Math.hypot(...m.get(12)) - 2) < 1e-9, 'the picked point slides the whole distance');
  const w7 = Math.hypot(...m.get(7)), w17 = Math.hypot(...m.get(17));
  assert.ok(w7 > 0.5 && w7 < 2 && w17 > 0.5 && w17 < 2, `neighbours follow partly: ${w7} ${w17}`);
  const dir = n => m.get(n).map(x => x / Math.hypot(...m.get(n)));
  assert.ok(Math.abs(dir(7)[2] - dir(17)[2]) > 0.05, 'and each along the net where it is');
});

test('mirror X moves the point across the plane in whichever face holds it, its move reflected', () => {
  // Two faces of a block side by side across x = 0: face 0 at x < 0, face 1 at x > 0.
  const face = x0 => [0, 1, 2].map(i => [0, 1, 2].map(j => [x0 + i * 5, 10, j * 5]));
  const nets = [face(-10), face(0)];
  const m = new Map(poleMoves(nets, [{ face: 0, n: 1 }], () => [-1, 2, 0], { mirror: { origin: [0, 0, 0], normal: [1, 0, 0] } }).map(([f, n, d]) => [`${f}:${n}`, d]));
  // Point (-10, 10, 5) mirrors to (10, 10, 5): face 1's row 2, column 1.
  assert.deepEqual(m.get('0:1'), [-1, 2, 0]);
  assert.deepEqual(m.get('1:7'), [1, 2, 0]);
  assert.equal(m.size, 2);
});

test('mirror keeps a moved point on the mirror plane to it', () => {
  const net = [0, 1, 2].map(i => [0, 1, 2].map(j => [i * 5 - 5, 0, j * 5]));
  const m = poleMoves([net], [{ face: 0, n: 4 }], () => [3, 2, 1], { mirror: { origin: [0, 0, 0], normal: [1, 0, 0] } });
  assert.deepEqual(m, [[0, 4, [0, 2, 1]]]);
});
