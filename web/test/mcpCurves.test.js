import test from 'node:test';
import assert from 'node:assert/strict';
import { mcpCurve } from '../src/app/mcpCurves.js';

test('a closed flat line at one height is a polyline on a plane at that height', () => {
    const { curve, label } = mcpCurve({ kind: 'line', closed: true, points: [[0, 0, 5], [10, 0, 5], [10, 20, 5], [0, 20, 5]] });
    assert.equal(curve.kind, 'polyline');
    assert.equal(curve.closed, true);
    assert.deepEqual(curve.origin, [0, 5, -0]);
    assert.deepEqual(curve.normal, [0, 1, 0]);
    assert.deepEqual(curve.points[2], [10, 20]);
    assert.equal(label, 'POLYGON ×4 CLOSED');
    // Plane v (normal × x) is the user's y: model -z.
    const [n, x] = [curve.normal, curve.x], v = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
    assert.deepEqual(v.map(c => c + 0), [0, 0, -1]);
});

test('points at different heights make a 3D NURBS curve through them', () => {
    const { curve, label } = mcpCurve({ kind: 'spline', points: [[0, 0, 0], [10, 0, 5], [20, 5, 0], [30, 0, 8]] });
    assert.equal(curve.kind, 'nurbs');
    assert.deepEqual(curve.poles[0], [0, 0, 0]);
    assert.deepEqual(curve.poles.at(-1), [30, 0, 8]);
    assert.match(label, /3D$/);
});

test('a circle sits on its centre facing its normal', () => {
    const { curve } = mcpCurve({ kind: 'circle', center: [1, 2, 3], radius: 4, normal: [1, 0, 0] });
    assert.deepEqual(curve.origin, [1, 3, -2]);
    assert.deepEqual(curve.normal.map(c => c + 0), [1, 0, 0]);
    assert.ok(Math.abs(curve.x[0]) < 1e-12 && Math.abs(Math.hypot(...curve.x) - 1) < 1e-12);
    assert.equal(curve.radius, 4);
});

test('bad arguments say why', () => {
    assert.throws(() => mcpCurve({ kind: 'line', points: [[0, 0, 0]] }), /2 points/);
    assert.throws(() => mcpCurve({ kind: 'circle', radius: 0 }), /radius/);
    assert.throws(() => mcpCurve({ kind: 'blob' }), /kind must be/);
    assert.throws(() => mcpCurve({ kind: 'line', points: [[0, 0], ['a', 1]] }), /point 2/);
});
