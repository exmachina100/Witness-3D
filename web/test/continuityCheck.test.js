import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alongEdge, curvatureAlong, frameNormal, sampleState, seamResult, seamSamples } from '../src/continuityCheck.js';

// Frames as edgeFaces gives them. A plane z = 0 and a cylinder of radius r about the line
// (y = 0, z = r) (so it touches the plane along the x axis), both at points on the x axis.
const plane = x => ({ at: [x, 0, 0], su: [1, 0, 0], sv: [0, 1, 0], suu: [0, 0, 0], suv: [0, 0, 0], svv: [0, 0, 0], sign: 1 });
const cylinder = (x, r) => ({ at: [x, 0, 0], su: [1, 0, 0], sv: [0, r, 0], suu: [0, 0, 0], suv: [0, 0, 0], svv: [0, 0, r], sign: 1 });
const tilted = (x, deg) => { const a = deg * Math.PI / 180; return { ...plane(x), sv: [0, Math.cos(a), Math.sin(a)] }; };
const xs = [0, 1, 2, 3], along = xs.map(() => [1, 0, 0]);

test('Measure Continuity: two halves of one plane are G2, marked flat', () => {
    const s = seamSamples(xs.map(plane), xs.map(plane), along);
    const r = seamResult(s, 'G2');
    assert.equal(r.reached, 'G2');
    assert.ok(r.ok);
    assert.equal(sampleState(s[0], 'G2'), 'flat');
    assert.equal(sampleState(s[0], 'G1'), 'ok');
});

test('Measure Continuity: a plane meeting a cylinder tangent to it is G1, not G2', () => {
    const s = seamSamples(xs.map(plane), xs.map(x => cylinder(x, 10)), along);
    assert.ok(Math.abs(curvatureAlong(cylinder(0, 10), frameNormal(cylinder(0, 10)), [0, 1, 0]) - 0.1) < 1e-12);
    const r = seamResult(s, 'G2');
    assert.equal(r.reached, 'G1');
    assert.equal(r.ok, false);
    assert.ok(Math.abs(r.bend - 100) < 1e-9);
    assert.equal(sampleState(s[1], 'G2'), 'near');
    assert.equal(sampleState(s[1], 'G1'), 'ok');
});

test('Measure Continuity: a 3 degree fold is G0 only, and a gap is nothing', () => {
    const fold = seamSamples(xs.map(plane), xs.map(x => tilted(x, 3)), along);
    const r = seamResult(fold, 'G1');
    assert.equal(r.reached, 'G0');
    assert.ok(Math.abs(r.angle - 3) < 1e-9);
    assert.equal(sampleState(fold[0], 'G1'), 'near');
    const apart = seamSamples(xs.map(plane), xs.map(x => ({ ...plane(x), at: [x, 0, 0.5] })), along);
    assert.equal(seamResult(apart, 'G0').reached, null);
    assert.equal(sampleState(apart[0], 'G0'), 'fail');
    assert.equal(seamResult(apart, 'G0').at.gap, 0);
});

test('Measure Continuity: sheets facing opposite ways are still compared as surfaces', () => {
    const s = seamSamples(xs.map(plane), xs.map(x => ({ ...plane(x), sign: -1 })), along);
    assert.equal(seamResult(s, 'G1').reached, 'G2');
});

test('Measure Continuity: samples along an edge stay inside its ends', () => {
    const pts = alongEdge([0, 0, 0, 10, 0, 0, 10, 10, 0], 5);
    assert.equal(pts.length, 5);
    assert.ok(pts[0].at[0] > 0 && pts[0].at[0] < 2);
    assert.deepEqual(pts[0].tangent, [1, 0, 0]);
    assert.ok(pts[4].at[1] < 10 && pts[4].at[1] > 8);
    assert.deepEqual(pts[4].tangent, [0, 1, 0]);
});
