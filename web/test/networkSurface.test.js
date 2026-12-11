import test from 'node:test';
import assert from 'node:assert/strict';
import { networkSurface, networkFamilies } from '../src/networkSurface.js';
import { sheetAt } from '../src/gridFit.js';

const f = (x, y) => 8 * Math.sin(x / 25) * Math.cos(y / 30);
const along = (fn, n = 40) => Array.from({ length: n }, (_, k) => fn(k / (n - 1)));
const xLine = y => along(t => { const x = -40 + 80 * t; return [x, y, f(x, y)]; });
const yLine = x => along(t => { const y = -30 + 60 * t; return [x, y, f(x, y)]; });

test('the families are told apart by what they cross', () => {
    const curves = [xLine(-30), yLine(0), xLine(30), yLine(-40), yLine(40), xLine(0)];
    const { a, b } = networkFamilies(curves, 0.5);
    assert.deepEqual(a, [0, 2, 5]);
    assert.deepEqual(b, [1, 3, 4]);
});

test('the network sheet passes through every curve, whatever their order and direction', () => {
    const curves = [xLine(0), yLine(40).reverse(), xLine(-30), yLine(-40), xLine(30).reverse(), yLine(0), yLine(-15)];
    const { sheet, gap, rows, cols } = networkSurface(curves);
    assert.ok(gap < 0.05, `gap ${gap}`);
    assert.equal(rows * cols, 12);
    // Sample the sheet densely: every point lies near the true surface.
    let worst = 0;
    const U = sheet.vKnots, V = sheet.uKnots;
    for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
        const u = V[0] + (V.at(-1) - V[0]) * i / 20, v = U[0] + (U.at(-1) - U[0]) * j / 20;
        const p = sheetAt(sheet, u, v);
        worst = Math.max(worst, Math.abs(p[2] - f(p[0], p[1])));
    }
    assert.ok(worst < 0.15, `worst ${worst}`);
    // Its corners are the network's corners.
    const [c0, c1] = [sheetAt(sheet, V[0], U[0]), sheetAt(sheet, V.at(-1), U.at(-1))].map(p => p.slice(0, 2).map(Math.round));
    assert.deepEqual(c0.map(Math.abs), [40, 30]);
    assert.deepEqual(c1, c0.map(x => -x));
});

test('curves that do not cross are refused with the gap', () => {
    const curves = [xLine(-30), xLine(30), yLine(-40), yLine(40).map(p => [p[0], p[1], p[2] + 9])];
    assert.throws(() => networkSurface(curves, { tol: 1 }), /each way|cross/);
});
