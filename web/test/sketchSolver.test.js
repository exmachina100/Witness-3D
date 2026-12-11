import test from 'node:test';
import assert from 'node:assert/strict';
import { solveSketch, withDimension } from '../src/sketchSolver.js';

const near = (a, b, tol = 1e-5) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

// A rough four-sided shape: points 0..3 counter-clockwise from the bottom left.
const rectangle = (w, h) => ({
    points: [[0.3, -0.2], [9, 0.7], [10.5, 6], [-0.4, 5.1]],
    constraints: [
        { kind: 'fix', a: 0, at: [0, 0] },
        { kind: 'horizontal', a: 0, b: 1 }, { kind: 'horizontal', a: 3, b: 2 },
        { kind: 'vertical', a: 0, b: 3 }, { kind: 'vertical', a: 1, b: 2 },
        { kind: 'dx', a: 0, b: 1, value: w }, { kind: 'dy', a: 0, b: 3, value: h },
    ],
});

test('a rough rectangle with two dimensions solves to the exact one and is fully fixed', () => {
    const s = solveSketch(rectangle(40, 25));
    assert.equal(s.state, 'fixed');
    assert.equal(s.free, 0);
    [[0, 0], [40, 0], [40, 25], [0, 25]].forEach((p, i) => { near(s.points[i][0], p[0]); near(s.points[i][1], p[1]); });
});

test('a changed dimension moves the shape from where it was', () => {
    const first = solveSketch(rectangle(40, 25));
    const next = solveSketch(withDimension({ ...rectangle(40, 25), points: first.points }, 5, 60));
    assert.equal(next.state, 'fixed');
    near(next.points[2][0], 60); near(next.points[2][1], 25);
});

test('without the height dimension one degree of freedom is left', () => {
    const sk = rectangle(40, 25);
    sk.constraints.pop();
    const s = solveSketch(sk);
    assert.equal(s.state, 'free');
    assert.equal(s.free, 1);
});

test('two dimensions that disagree are reported as a conflict', () => {
    const sk = rectangle(40, 25);
    sk.constraints.push({ kind: 'distance', a: 0, b: 1, value: 55 });
    const s = solveSketch(sk);
    assert.equal(s.state, 'conflict');
    assert.ok(s.conflicts.includes(5) || s.conflicts.includes(7));
});

test('parallel, perpendicular, equal and angle hold together', () => {
    const s = solveSketch({
        points: [[0, 0], [10, 1], [11, 8], [1, 9]],
        constraints: [
            { kind: 'fix', a: 0, at: [0, 0] }, { kind: 'horizontal', a: 0, b: 1 },
            { kind: 'parallel', l1: [0, 1], l2: [3, 2] }, { kind: 'parallel', l1: [0, 3], l2: [1, 2] },
            { kind: 'equal', l1: [0, 1], l2: [0, 3] }, { kind: 'distance', a: 0, b: 1, value: 20 },
            { kind: 'angle', l1: [0, 1], l2: [0, 3], value: 60 },
        ],
    });
    assert.equal(s.state, 'fixed');
    near(s.points[1][0], 20); near(s.points[1][1], 0);
    near(s.points[3][0], 10); near(s.points[3][1], 20 * Math.sin(Math.PI / 3));
    near(s.points[2][0], 30);
});

test('a line tangent to a circle with a driving radius', () => {
    const s = solveSketch({
        points: [[0, 0], [-10, 4], [12, 6]],
        circles: [{ c: 0, r: 3 }],
        constraints: [
            { kind: 'fix', a: 0, at: [0, 0] }, { kind: 'radius', circle: 0, value: 5 },
            { kind: 'horizontal', a: 1, b: 2 }, { kind: 'tangent', l: [1, 2], center: 0, circle: 0 },
            { kind: 'dx', a: 1, b: 0, value: 10 }, { kind: 'dx', a: 0, b: 2, value: 12 },
        ],
    });
    assert.equal(s.state, 'fixed');
    near(s.circles[0].r, 5);
    near(s.points[1][1], 5); near(s.points[2][1], 5);
});

test('point on a circle and midpoint', () => {
    const s = solveSketch({
        points: [[0, 0], [10, 0], [4, 1], [3, 7]],
        circles: [{ c: 2, r: 4 }],
        constraints: [
            { kind: 'fix', a: 0, at: [0, 0] }, { kind: 'fix', a: 1, at: [10, 0] },
            { kind: 'midpoint', p: 2, l: [0, 1] }, { kind: 'radius', circle: 0, value: 6 },
            { kind: 'point-on-circle', p: 3, center: 2, circle: 0 }, { kind: 'vertical', a: 2, b: 3 },
        ],
    });
    assert.equal(s.state, 'fixed');
    near(s.points[2][0], 5); near(s.points[3][0], 5); near(Math.abs(s.points[3][1]), 6);
});
