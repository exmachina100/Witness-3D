import assert from 'node:assert/strict';
import { test } from 'node:test';
import { g1Detent, sideRows } from '../src/poleDetent.js';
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
