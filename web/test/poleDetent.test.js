import assert from 'node:assert/strict';
import { test } from 'node:test';
import { g1Detent, g2Detent, sideRows, thirdRow } from '../src/poleDetent.js';
import { movedSpline } from '../src/splineEval.js';
import { nearestSides, seamReadout } from '../src/seamReadout.js';

const knots = n => { const k = [0, 0, 0, 0]; for (let i = 1; i <= n - 4; i++) k.push(i / (n - 3)); return [...k, 1, 1, 1, 1]; };
// Two flat-ish sheets meeting along x = 0, the second bent up a little at the seam.
const sheet = (x0, x1, f) => ({ du: 3, dv: 3, uk: knots(5), vk: knots(5), poles: Array.from({ length: 5 }, (_, a) => Array.from({ length: 5 }, (_, c) => { const x = x0 + (x1 - x0) * a / 4; return [x, f(x), c * 25]; })) });

test('sideRows walks the side and the row next to it', () => {
    const s = sheet(0, 100, () => 0);
    assert.deepEqual(sideRows(s, 0)[0], [0, 5]);
    assert.deepEqual(sideRows(s, 3)[1], [9, 8]);
});

test('the G1 detent turns the next row into the neighbour\'s tangent plane', () => {
    const a = sheet(-100, 0, () => 0), b = sheet(0, 100, x => x * 0.03);   // about 1.7° apart
    const n = nearestSides(b, a), before = seamReadout(b, a, { ka: n.ka, kb: n.kb });
    assert.ok(before.angle > 1 && before.angle < 2.5, `angle ${before.angle}`);
    const moved = movedSpline(b, g1Detent(b, n.ka, a, n.kb));
    const after = seamReadout(moved, a, { ka: n.ka, kb: n.kb });
    assert.ok(after.angle < 0.01, `angle ${after.angle}`);
    assert.ok(after.gap < 1e-9);
});

test('the G2 detent moves the third row so the curvature across the seam is the neighbour\'s', () => {
    // Both level at x = 0 (G1), bent by different amounts.
    const a = sheet(-100, 0, x => 0.002 * x * x), raw = sheet(0, 100, x => 0.0012 * x * x);
    const n = nearestSides(raw, a), b = movedSpline(raw, g1Detent(raw, n.ka, a, n.kb));
    const before = seamReadout(b, a, { ka: n.ka, kb: n.kb });
    assert.ok(before.angle < 0.01, `angle ${before.angle}`);
    assert.ok(before.bend > 10, `bend ${before.bend}`);
    console.log('bend before', before.bend);
    const moves = g2Detent(b, n.ka, a, n.kb);
    assert.deepEqual(moves.map(m => m[0]).sort((x, y) => x - y), thirdRow(b, n.ka));
    const after = seamReadout(movedSpline(b, moves), a, { ka: n.ka, kb: n.kb });
    assert.ok(after.bend < 0.5, `bend ${after.bend}`);
    assert.ok(after.angle < 0.01 && after.gap < 1e-9, 'G1 kept');
    assert.equal(after.level, 'G2');
});

test('a sheet with two rows across has no G2 detent', () => {
    const two = { du: 1, dv: 3, uk: [0, 0, 1, 1], vk: knots(5), poles: [0, 50].map(x => Array.from({ length: 5 }, (_, c) => [x, 0, c * 25])) };
    assert.deepEqual(g2Detent(two, 0, sheet(-100, 0, () => 0), 1), []);
});
