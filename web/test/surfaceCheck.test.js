import test from 'node:test';
import assert from 'node:assert/strict';
import { surfaceMetrics, zoneOf, pointTriangle, meshDeviation, surfaceSummary } from '../src/surfaceCheck.js';

const grid = (f, n = 25, size = 40) => Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => {
    const x = (a / (n - 1) - 0.5) * size, y = (b / (n - 1) - 0.5) * size;
    return [x, y, f(x, y)];
}));

test('a plane is all flat, with no highlight turn', () => {
    const r = surfaceMetrics(grid(() => 3));
    assert.equal(r.zones.flat, 100);
    assert.equal(r.min_radius, null);
    assert.ok(r.highlight.worst < 1e-6 && r.highlight.ok);
    assert.equal(r.inflections, 0);
});

test('a sphere cap is one zone with its radius', () => {
    const R = 100, r = surfaceMetrics(grid((x, y) => Math.sqrt(R * R - x * x - y * y)));
    assert.equal(r.zones.concave + r.zones.convex, 100);
    assert.ok(r.zones.concave === 100 || r.zones.convex === 100);
    assert.ok(Math.abs(r.min_radius - R) < 2, String(r.min_radius));
    assert.ok(r.highlight.ok);
});

test('a cylinder bends one way; a saddle is a saddle', () => {
    assert.equal(surfaceMetrics(grid(x => Math.sqrt(2500 - x * x))).zones.single, 100);
    assert.ok(surfaceMetrics(grid((x, y) => (x * x - y * y) / 200)).zones.saddle > 95);
    assert.equal(zoneOf(0.01, -0.01), 'saddle');
    assert.equal(zoneOf(0.01, 0), 'single');
});

test('a crease shows as a highlight jump, a wave as ripples and inflections', () => {
    const crease = surfaceMetrics(grid(x => (x > 0 ? x * 0.2 : 0)));
    assert.ok(!crease.highlight.ok && crease.highlight.worst > 3, String(crease.highlight.worst));
    const wave = surfaceMetrics(grid(x => Math.sin(x / 3)));
    assert.ok(wave.inflections > 20 && wave.highlight.ripples > 20);
    assert.match(surfaceSummary(wave), /RIPPLES \d+/);
});

test('deviation from a reference mesh', () => {
    assert.ok(Math.abs(pointTriangle([0.2, 0.2, 5], [0, 0, 0], [1, 0, 0], [0, 1, 0]) - 5) < 1e-12);
    assert.ok(Math.abs(pointTriangle([2, 0, 0], [0, 0, 0], [1, 0, 0], [0, 1, 0]) - 1) < 1e-12);
    const pos = [-50, -50, 0, 50, -50, 0, 50, 50, 0, -50, 50, 0], idx = [0, 1, 2, 0, 2, 3];
    const d = meshDeviation(grid(() => 0.03).flat(), pos, idx);
    assert.ok(Math.abs(d.max - 0.03) < 1e-12 && Math.abs(d.mean - 0.03) < 1e-12);
});
