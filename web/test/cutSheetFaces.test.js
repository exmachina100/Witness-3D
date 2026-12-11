// Cut on a sheet of several faces: the faces are split where the cutter crosses them, and those
// that still share one of the sheet's own edges stay together as one piece.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { count, loadKernel, oc, planeSheet, splitWithHistory } from '../src/Kernel.js';
import { joinSheets } from '../src/Join.js';
import { splineSheet } from '../src/splineSheet.js';

before(async () => { await loadKernel() });

/** A flat bicubic sheet over x x0..x1, z 0..10. */
function flat(x0, x1) {
    const d = [3, 3, 4, 4, 8, 8, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) d.push(x0 + (x1 - x0) * i / 3, 0, 10 * j / 3);
    return splineSheet(d);
}

test('a sheet of two faces is cut across both into two sheets of two faces', () => {
    const sheet = joinSheets([flat(0, 10), flat(10, 20)]);
    assert.equal(count(sheet, 'TopAbs_FACE'), 2);
    // The plane z = 4 crosses both faces.
    const { pieces } = splitWithHistory(sheet, [planeSheet([0, 0, 4], [0, 0, 1], 1000)]);
    assert.equal(pieces.length, 2);
    for (const p of pieces) assert.equal(count(p, 'TopAbs_FACE'), 2);
    // 6 × 20 and 4 × 20, the larger first (a trimmed face's box is its whole surface's, so by area).
    const o = oc(), area = p => { const g = new o.GProp_GProps(); o.BRepGProp.SurfaceProperties(p, g, false, false); return g.Mass(); };
    assert.ok(Math.abs(area(pieces[0]) - 120) < 1e-6 && Math.abs(area(pieces[1]) - 80) < 1e-6);
});

test('a cut along one face only leaves that part alone and the rest joined', () => {
    const sheet = joinSheets([flat(0, 10), flat(10, 20)]);
    // The plane x = 4 crosses the first face only: 0..4 alone, 4..10 still joined to 10..20.
    const { pieces } = splitWithHistory(sheet, [planeSheet([4, 0, 0], [1, 0, 0], 1000)]);
    assert.deepEqual(pieces.map(p => count(p, 'TopAbs_FACE')), [2, 1]);
});

test('a cutter that misses the sheet is refused', () => {
    const sheet = joinSheets([flat(0, 10), flat(10, 20)]);
    assert.throws(() => splitWithHistory(sheet, [planeSheet([40, 0, 0], [1, 0, 0], 1000)]), /does not cross/);
});
