import test from 'node:test';
import assert from 'node:assert/strict';
import { insertKnotAt, removeKnotAt, asNurbs } from '../src/curveEdit.js';

const frame = { origin: [0, 0, 0], x: [1, 0, 0], normal: [0, 0, 1] };

test('a knot added by Insert Knot comes back out exactly', () => {
  const c = { ...frame, kind: 'cv', points: [[0, 0], [10, 20], [30, -10], [50, 15], [60, 0]], closed: false };
  const n = asNurbs(c);
  const added = insertKnotAt(c, [25, 3]);
  assert.equal(added.poles.length, n.poles.length + 1);
  const { curve, moved } = removeKnotAt(added, [25, 3]);
  assert.equal(curve.poles.length, n.poles.length);
  assert.ok(moved < 1e-6, `moved ${moved}`);
  curve.poles.forEach((q, i) => assert.ok(Math.hypot(q[0] - n.poles[i][0], q[1] - n.poles[i][1]) < 1e-6));
});

test('a circle loses a knot and reports how far it moved', () => {
  const c = { ...frame, kind: 'circle', center: [0, 0], radius: 10 };
  const { curve, moved } = removeKnotAt(c, [10, 0.5]);
  assert.equal(curve.poles.length, asNurbs(c).poles.length - 1);
  assert.ok(moved > 0.01 && moved < 10, `moved ${moved}`);
});

test('a curve with no inner knots is refused', () => {
  const c = { ...frame, kind: 'cv', points: [[0, 0], [10, 20], [30, 0]], closed: false };
  assert.throws(() => removeKnotAt(c, [10, 5]), /no inner knot/);
});
