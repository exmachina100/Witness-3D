import test from 'node:test';
import assert from 'node:assert/strict';
import { fairCurve, rebuildCurve } from '../src/curveEdit.js';

test('Fair smooths a wobbly curve within the tolerance and keeps the end tangents', () => {
  const points = Array.from({ length: 30 }, (_, i) => [i * 4, 10 * Math.sin(i / 6) + (i % 2 ? 0.6 : -0.6)]);
  const { curve } = rebuildCurve({ kind: "polyline", points, closed: false }, 28, 3);
  const r = fairCurve(curve, 0.3);
  assert.ok(r.after < r.before * 0.7, `variation ${r.before} -> ${r.after}`);
  assert.ok(r.moved <= 0.3 + 1e-9 && r.moved > 0);
  for (const i of [0, 1, curve.poles.length - 2, curve.poles.length - 1]) assert.deepEqual(r.curve.poles[i], curve.poles[i]);
  assert.throws(() => fairCurve({ kind: 'polyline', points }), /rebuild/);
});
