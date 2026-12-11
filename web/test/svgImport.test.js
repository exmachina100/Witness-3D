import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPath, readSvg, readTransform } from '../src/svgImport.js';

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

test('SVG import: a drawing in millimetres keeps its size and reads the right way up', () => {
    const { curves, units } = readSvg('<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 200 100"><rect x="20" y="10" width="40" height="20"/></svg>');
    assert.equal(units, 'mm');
    assert.equal(curves.length, 1);
    assert.equal(curves[0].kind, 'polyline');
    assert.equal(curves[0].closed, true);
    // Half a millimetre per unit; y turned over about the viewBox's height (100).
    assert.deepEqual(curves[0].points, [[10, 45], [30, 45], [30, 35], [10, 35]]);
});

test('SVG import: pixels are 25.4 / 96 mm', () => {
    const { curves } = readSvg('<svg height="96"><line x1="0" y1="0" x2="96" y2="96"/></svg>');
    close(curves[0].points[1][0], 25.4);
    close(curves[0].points[0][1], 25.4);
    close(curves[0].points[1][1], 0);
});

test('SVG import: path commands, relative and smooth', () => {
    const subs = readPath('M10 10 h10 v10 l-10 0 z m30 0 c0 10 10 10 10 0 s10 -10 10 0 q5 5 10 0 t10 0');
    assert.equal(subs.length, 2);
    assert.ok(subs[0].closed);
    assert.deepEqual(subs[0].segs.map(s => s.line), [[20, 10], [20, 20], [10, 20]]);
    assert.deepEqual(subs[1].start, [40, 10]);
    // S mirrors the last control point: (50, 20) about (50, 10) is (50, 0).
    assert.deepEqual(subs[1].segs[1].cubic, [[50, 0], [60, 0], [60, 10]]);
    assert.equal(subs[1].segs.length, 4);
    // T mirrors the quadratic's control point (65, 15) about (70, 10): (75, 5).
    const t = subs[1].segs[3].cubic;
    close(t[0][0], 70 + 2 / 3 * 5); close(t[0][1], 10 - 2 / 3 * 5);
});

test('SVG import: a circle is one closed cubic spline on the circle', () => {
    const { curves } = readSvg('<svg viewBox="0 0 100 100" width="100mm" height="100mm"><circle cx="50" cy="50" r="20"/></svg>');
    assert.equal(curves.length, 1);
    const c = curves[0];
    assert.equal(c.kind, 'nurbs');
    assert.equal(c.degree, 3);
    assert.equal(c.knots.length, c.poles.length + 4);
    assert.deepEqual(c.poles[0], c.poles.at(-1));
    // Every third pole is on the circle.
    for (let i = 0; i < c.poles.length; i += 3) close(Math.hypot(c.poles[i][0] - 50, c.poles[i][1] - 50), 20, 1e-9);
    // And a Bezier's middle is within a hair of it.
    const [a, b, d, e] = c.poles.slice(0, 4), mid = [0, 1].map(k => (a[k] + 3 * b[k] + 3 * d[k] + e[k]) / 8);
    close(Math.hypot(mid[0] - 50, mid[1] - 50), 20, 0.01);
});

test('SVG import: group and shape transforms combine, hidden definitions and text are left out', () => {
    assert.deepEqual(readTransform('translate(10 20) scale(2)'), [2, 0, 0, 2, 10, 20]);
    const { curves, skipped } = readSvg(`<svg viewBox="0 0 100 100" width="100mm" height="100mm">
        <defs><path d="M0 0L5 5"/></defs>
        <g transform="translate(10,0)"><g transform="scale(2)"><line x1="0" y1="0" x2="5" y2="0" transform="translate(1 0)"/></g></g>
        <text x="0" y="0">hello</text>
        <line x1="0" y1="100" x2="1" y2="100"/>
    </svg>`);
    assert.equal(curves.length, 2);
    assert.deepEqual(curves[0].points, [[12, 100], [22, 100]]);
    assert.deepEqual(curves[1].points, [[0, 0], [1, 0]]);
    assert.deepEqual(skipped, { TEXT: 1 });
    assert.throws(() => readSvg('not a drawing'), /not an SVG/);
});

test('SVG import: an arc with a rounded rectangle gives a closed spline through its corners', () => {
    const { curves } = readSvg('<svg viewBox="0 0 100 100" width="100mm" height="100mm"><rect x="10" y="10" width="40" height="20" rx="5"/></svg>');
    const c = curves[0];
    assert.equal(c.kind, 'nurbs');
    assert.deepEqual(c.poles[0], c.poles.at(-1));
    const xs = c.poles.map(p => p[0]), ys = c.poles.map(p => p[1]);
    close(Math.min(...xs), 10); close(Math.max(...xs), 50); close(Math.min(...ys), 70); close(Math.max(...ys), 90);
});
