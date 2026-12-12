import test from 'node:test';
import assert from 'node:assert/strict';
import { crossing, cutPolylines, naturalSpline, networkSurface, throughGrid } from '../src/networkSurface.js';
import { surfaceAt } from '../src/constrainedSurface.js';

const line = (f, n = 60) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
// A roof-like surface over 0..1000 by 0..600 (model x, height y, model z).
const H = (x, z) => 200 * Math.sin(Math.PI * x / 1000) + 80 * Math.cos(Math.PI * (z - 300) / 600) + 0.0001 * x * z;
const S = (x, z) => [x, H(x, z), z];
/** The largest distance from points to the surface, by a search over its parameters. */
function off(surf, pts) {
    const d = (p, u, v) => { const g = surfaceAt(surf, u, v); return Math.hypot(g[0] - p[0], g[1] - p[1], g[2] - p[2]); };
    return Math.max(...pts.map(p => {
        let bu = 0.5, bv = 0.5, best = Infinity, span = 0.5;
        for (let round = 0; round < 7; round++) {
            const cu = bu, cv = bv;
            for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) {
                const u = Math.min(1, Math.max(0, cu + span * i / 10)), v = Math.min(1, Math.max(0, cv + span * j / 10)), x = d(p, u, v);
                if (x < best) { best = x; bu = u; bv = v; }
            }
            span /= 4;
        }
        return best;
    }));
}

test('a natural spline goes through its nodes, and two nodes make a line', () => {
    const f = naturalSpline([0, 1, 3, 4], [0, 2, 1, 5]);
    for (const [x, y] of [[0, 0], [1, 2], [3, 1], [4, 5]]) assert.ok(Math.abs(f(x) - y) < 1e-9);
    assert.deepEqual(naturalSpline([0, 2], [[0, 0, 0], [4, 2, 0]])(1), [2, 1, 0]);
});

test('two polylines that cross are found where they cross', () => {
    const by = p => { const acc = [0]; for (let i = 1; i < p.length; i++) acc.push(acc[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2])); return { poly: p, acc, total: acc.at(-1) }; };
    const x = crossing(by([[0, 0, 0], [10, 0, 0]]), by([[4, -5, 1], [4, 5, 1]]));
    assert.ok(Math.abs(x.s - 0.4) < 1e-9 && Math.abs(x.t - 0.5) < 1e-9);
    assert.ok(Math.abs(x.gap - 1) < 1e-9);
    assert.deepEqual(x.point, [4, 0, 0.5]);
});

test('a surface through a grid of points passes through each point', () => {
    const grid = Array.from({ length: 7 }, (_, i) => Array.from({ length: 6 }, (_, j) => S(i * 1000 / 6, j * 120)));
    const surf = throughGrid(grid);
    assert.equal(surf.poles.length, 7);
    assert.equal(surf.poles[0].length, 6);
    for (let i = 0; i < 7; i++) for (let j = 0; j < 6; j++) {
        const p = surfaceAt(surf, i / 6, j / 5);
        assert.ok(Math.hypot(...p.map((c, k) => c - grid[i][j][k])) < 1e-6);
    }
});

test('four boundary curves make the patch between them', () => {
    const us = [line(t => S(1000 * t, 0)), line(t => S(1000 * t, 600))];
    const vs = [line(t => S(0, 600 * t)), line(t => S(1000, 600 * t))];
    const r = networkSurface(us, vs);
    assert.ok(r.gap < 1e-6);
    // The surface holds the four curves.
    assert.ok(off(r, [...us, ...vs].flat().filter((_, i) => i % 6 === 0)) < 0.5);
});

test('inner curves pull the surface onto the true shape', () => {
    const zs = [0, 200, 400, 600], xs = [0, 250, 500, 750, 1000];
    const us = zs.map(z => line(t => S(1000 * t, z))), vs = xs.map(x => line(t => S(x, 600 * t)));
    const r = networkSurface(us, vs);
    assert.ok(off(r, [...us, ...vs].flat().filter((_, i) => i % 7 === 0)) < 0.5, 'the curves lie on it');
    // Between the curves it is near the true surface (the boundary curves alone are much farther off).
    const mid = [S(125, 100), S(375, 300), S(625, 500), S(875, 300), S(500, 100)];
    const net = off(r, mid), coons = off(networkSurface([us[0], us[3]], [vs[0], vs[4]]), mid);
    assert.ok(net < 3, `network ${net}`);
    assert.ok(coons > 5 * net, `coons ${coons} against ${net}`);
});

test('the curves can come in any order and direction, and can run past the outer curves', () => {
    const us = [line(t => S(1100 - 1200 * t, 600)), line(t => S(-100 + 1200 * t, 0)), line(t => S(1000 * t, 300))];
    const vs = [line(t => S(1000, 650 - 700 * t)), line(t => S(0, -50 + 700 * t)), line(t => S(500, 600 * t))];
    const r = networkSurface(us, vs);
    assert.deepEqual(r.order.u.length, 3);
    // The corners are the crossings of the outer curves.
    const corners = [surfaceAt(r, 0, 0), surfaceAt(r, 1, 0), surfaceAt(r, 0, 1), surfaceAt(r, 1, 1)].map(p => `${Math.round(p[0])},${Math.round(p[2])}`).sort();
    assert.deepEqual(corners, ['0,0', '0,600', '1000,0', '1000,600']);
    assert.ok(off(r, [S(500, 300), S(250, 300), S(500, 150)]) < 1);
});

test('curves that do not cross give an error with the distance', () => {
    const us = [line(t => S(1000 * t, 0)), line(t => S(1000 * t, 600))];
    const vs = [line(t => S(0, 600 * t)), line(t => { const p = S(1000, 600 * t); return [p[0], p[1] + 25, p[2]]; })];
    assert.throws(() => networkSurface(us, vs), /do not cross: they are 2\d\.\d{3} mm apart/);
    assert.ok(networkSurface(us, vs, { gap: 30 }).gap > 20);
    assert.throws(() => networkSurface(us, [vs[0]]), /2 curves or more/);
});

test('flat cuts through curves give the points on each plane', () => {
    const a = [[0, 0, 0], [10, 10, 0]], b = [[0, 5, 5], [10, 5, 5], [10, 20, 5]];
    const r = cutPolylines([a, b], 0, [5, 10, 20]);
    assert.deepEqual(r[0].points, [{ curve: 0, point: [5, 5, 0] }, { curve: 1, point: [5, 5, 5] }]);
    assert.deepEqual(r[1].points.map(p => p.curve), [0, 1]);
    assert.deepEqual(r[2].points, []);
});
