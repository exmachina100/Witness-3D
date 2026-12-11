import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCage, cageWarp, cageIndex, cageMoved, cageLines, okCage } from '../src/cage.js';

const box = { min: [0, 0, 0], max: [10, 20, 30] };
const near = (a, b, e = 1e-9) => a.every((v, k) => Math.abs(v - b[k]) < e);

test('an untouched cage leaves every point where it is', () => {
    const c = makeCage(box, [3, 4, 2]);
    const w = cageWarp(c);
    for (const p of [[0, 0, 0], [5, 7, 11], [10, 20, 30], [2.5, 19, 0.1]]) assert.ok(near(w(p), p), `${w(p)} vs ${p}`);
    assert.ok(!cageMoved(c));
    assert.ok(okCage(c));
    assert.equal(cageLines(c).length / 2, 2 * 4 * 2 + 3 * 3 * 2 + 3 * 4 * 1);
});

test('a moved corner takes the corner with it and fades inside', () => {
    const c = makeCage(box, [2, 2, 2], 0);
    c.points[cageIndex(c, 1, 1, 1)] = [15, 25, 35];
    const w = cageWarp(c);
    assert.ok(near(w([10, 20, 30]), [15, 25, 35]));
    assert.ok(near(w([0, 0, 0]), [0, 0, 0]));
    const mid = w([5, 10, 15]);
    assert.ok(near(mid, [5 + 5 / 8, 10 + 5 / 8, 15 + 5 / 8]));
    assert.ok(cageMoved(c));
});

test('a flat box gets some depth so it can be bent', () => {
    const c = makeCage({ min: [0, 0, 0], max: [10, 10, 0] }, [2, 2, 2]);
    assert.ok(c.max[2] > c.min[2]);
});
