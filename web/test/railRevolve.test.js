import test from 'node:test';
import assert from 'node:assert/strict';
import { railRevolve } from '../src/railRevolve.js';
import { fitCurve, curveAt, fitGrid, sheetAt, sheetData } from '../src/gridFit.js';

const circle = (rx, rz, y = 0, n = 64) => Array.from({ length: n }, (_, i) => { const t = 2 * Math.PI * i / n; return [rx * Math.cos(t), y, rz * Math.sin(t)]; });

test('fitCurve and fitGrid pass through their points', () => {
    const pts = [[0, 0, 0], [1, 2, 0], [3, 3, 1], [5, 1, 0], [6, 0, 2]];
    const c = fitCurve(pts);
    const ts = [0, 0.25, 0.5, 0.75, 1];
    const g = fitGrid([pts, pts.map(p => [p[0], p[1], p[2] + 5]), pts.map(p => [p[0], p[1] + 1, p[2] + 9])], [0, 0.5, 1], ts);
    assert.equal(g.du, 2);
    for (let i = 0; i < 5; i++) assert.ok(Math.hypot(...sheetAt(g, 0.5, ts[i]).map((v, k) => v - pts[i][k] - [0, 0, 5][k])) < 1e-9);
    assert.ok(Math.hypot(...curveAt(c, 0).map((v, k) => v - pts[0][k])) < 1e-12);
    const d = sheetData(g);
    assert.equal(d.length, 6 + g.uKnots.length + g.vKnots.length + 15 * 3);
});

test('a straight profile on a circular rail makes a cylinder', () => {
    const profile = [[10, 0, 0], [10, 20, 0]];
    const { sheet } = railRevolve(profile, circle(10, 10), { o: [0, 0, 0], a: [0, 1, 0] }, { closed: true });
    for (const [u, v] of [[0.1, 0.5], [0.37, 0.2], [0.8, 0.9]]) {
        const p = sheetAt(sheet, u, v);
        assert.ok(Math.abs(Math.hypot(p[0], p[2]) - 10) < 0.05, `radius ${Math.hypot(p[0], p[2])}`);
    }
});

test('an elliptic rail stretches the profile out to it, the axis end stays', () => {
    // A cone-like profile from the axis top out to the rail.
    const profile = [[0, 20, 0], [5, 10, 0], [10, 0, 0]];
    const { Q } = railRevolve(profile, circle(10, 25), { o: [0, 0, 0], a: [0, 1, 0] }, { closed: true, rows: 33 });
    for (const row of Q) {
        assert.ok(Math.hypot(row[0][0], row[0][2]) < 1e-9 && Math.abs(row[0][1] - 20) < 1e-9);   // apex fixed
        const end = row.at(-1), r = Math.hypot(end[0], end[2]);
        assert.ok(r >= 10 - 1e-6 && r <= 25 + 1e-6);
        assert.ok(Math.abs(end[1]) < 1e-9);
    }
});

test('a rail through the axis is refused', () => {
    assert.throws(() => railRevolve([[0, 0, 0], [0, 5, 0]], circle(5, 5), { o: [0, 0, 0], a: [0, 1, 0] }), /axis/);
});
