// Live cascade (S6): the dragged sheet answered from its spline, in the kernel's layout.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readEdgeFaces } from '../src/alignSurface.js';
import { cascadeBackend, edgeSide } from '../src/liveCascade.js';
import { surfacePoint } from '../src/splineEval.js';

const knots = n => { const k = [0, 0, 0, 0]; for (let i = 1; i <= n - 4; i++) k.push(i / (n - 3)); return [...k, 1, 1, 1, 1]; };
const sheet = () => ({ du: 3, dv: 3, uk: knots(5), vk: knots(5), poles: Array.from({ length: 5 }, (_, a) => Array.from({ length: 5 }, (_, c) => [a * 25, 0.01 * a * a * 25 + c, c * 25])) });

test('edgeSide finds the side an edge polyline runs along, either way', () => {
    const s = sheet(), pts = [];
    for (let i = 0; i <= 10; i++) pts.push(...surfacePoint(s, 1, 1 - i / 10));   // the u = 1 side, backwards
    const r = edgeSide(s, pts);
    assert.equal(r.k, 1);
    assert.equal(r.reversed, true);
    assert.ok(r.gap < 1e-6);
});

test('cascadeBackend answers edgeFaces in readEdgeFaces layout and passes other bodies on', async () => {
    const s = sheet(), real = { edgeFaces: async () => 'real', other: () => 7 };
    const b = cascadeBackend(real, 5, { spline: s, face: 0, sign: -1, sides: new Map([[2, { k: 1, reversed: false }]]) });
    assert.equal(await b.edgeFaces({ body: 9, edge: 0 }), 'real');
    assert.equal(b.other(), 7);
    const at = [surfacePoint(s, 1, 0.3), surfacePoint(s, 1, 0.8)];
    const [f] = readEdgeFaces(await b.edgeFaces({ body: 5, edge: 2, points: at }), 2);
    assert.equal(f.frames.length, 2);
    assert.ok(Math.hypot(...f.frames[0].at.map((x, i) => x - at[0][i])) < 1e-6);
    assert.equal(f.frames[1].sign, -1);
    assert.equal(f.spline.poles.length, 5);
    const teeth = await b.edgeCurvature({ body: 5, edge: 2, n: 5 });
    assert.equal(teeth.length, 5);
});
