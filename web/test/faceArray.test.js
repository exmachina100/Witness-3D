import test from 'node:test';
import assert from 'node:assert/strict';
import { gridParams, basisAxisAngle, attractorScale, faceArrayMotions } from '../src/faceArray.js';

const rot = (axis, angle, v) => { // Rodrigues
  const [x, y, z] = axis, c = Math.cos(angle), s = Math.sin(angle), d = x * v[0] + y * v[1] + z * v[2];
  const cr = [y * v[2] - z * v[1], z * v[0] - x * v[2], x * v[1] - y * v[0]];
  return [0, 1, 2].map(i => v[i] * c + cr[i] * s + axis[i] * d * (1 - c));
};
const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

test('grid params with margins', () => {
  assert.deepEqual(gridParams(1, 1), [[0.5, 0.5]]);
  assert.deepEqual(gridParams(3, 2, 0.1).map(p => p.map(v => +v.toFixed(3))), [[0.1, 0.1], [0.5, 0.1], [0.9, 0.1], [0.1, 0.9], [0.5, 0.9], [0.9, 0.9]]);
  assert.throws(() => gridParams(40, 40), /1000/);
});

test('copies turn so up follows the normal and x the u direction, in any frame', () => {
  for (const [X, Y] of [[[0, 0, -1], [1, 0, 0]], [[1, 0, 0], [0, 0, 1]], [[-1, 0, 0], [0, -1, 0]], [[0.6, 0.8, 0], [-0.8, 0.6, 0]]]) {
    const Z = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
    const { axis, angle } = basisAxisAngle(X, Y, Z);
    assert.ok(close(rot(axis, angle, [1, 0, 0]), X) && close(rot(axis, angle, [0, 1, 0]), Y), JSON.stringify({ X, Y }));
  }
  const [m] = faceArrayMotions([{ p: [10, 0, 0], n: [1, 0, 0], u: [0, 0, 1] }], [0, 0, 0], { offset: 2 });
  assert.ok(close(rot(m.axis, m.angle, [0, 1, 0]), [1, 0, 0]));
  assert.ok(close(m.offset, [12, 0, 0]));
});

test('attractor eases from the near scale to 1 at the radius', () => {
  assert.equal(attractorScale(0, 50, 0.3), 0.3);
  assert.equal(attractorScale(80, 50, 0.3), 1);
  assert.ok(Math.abs(attractorScale(25, 50, 0.3) - 0.65) < 1e-12);
  const ms = faceArrayMotions([{ p: [0, 0, 0], n: [0, 1, 0], u: [1, 0, 0] }, { p: [100, 0, 0], n: [0, 1, 0], u: [1, 0, 0] }], [0, 0, 0], { attractor: { at: [0, 0, 0], radius: 50, near: 0.5 } });
  assert.deepEqual(ms.map(m => m.scale), [0.5, 1]);
  assert.equal(ms[0].angle, 0);
});
