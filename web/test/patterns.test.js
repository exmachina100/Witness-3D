import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, generate, fits, inside, thumbnail, cleanParams, MAX_CELLS } from '../src/patterns.js';

const plate = { outer: [[0, 0], [100, 0], [100, 60], [0, 60]], holes: [[[40, 20], [60, 20], [60, 40], [40, 40]]] };

test('every preset fills a plate with whole cells inside the margin and clear of the hole', () => {
    for (const p of PRESETS) {
        const { cells, dropped } = generate(p.id, plate, { size: 5, gap: 3, margin: 2 });
        assert.ok(cells.length > 3, `${p.id} made ${cells.length}`);
        assert.ok(dropped >= 0);
        for (const c of cells) {
            assert.ok(c.pts.length >= 3);
            assert.ok(fits(plate, c.pts, 2 - 1e-9), `${p.id} cell leaves the region`);
            for (const q of c.pts) assert.ok(!inside(plate.holes[0], q));
        }
    }
});

test('dots: count, true circles, and vary shrinks them near the point', () => {
    const open = { outer: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [] };
    const even = generate('dots', open, { size: 6, gap: 4, margin: 0 });
    assert.equal(even.cells.length, 81);
    assert.ok(even.cells.every(c => Math.abs(c.circle.r - 3) < 1e-9));
    const varied = generate('dots', open, { size: 6, gap: 4, margin: 0, vary: 0.8, varyAt: [50, 50], varyRadius: 60 });
    const near = varied.cells.find(c => Math.hypot(c.circle.c[0] - 50, c.circle.c[1] - 50) < 1);
    const far = varied.cells.find(c => Math.hypot(c.circle.c[0] - 50, c.circle.c[1] - 50) > 50);
    assert.ok(near.circle.r < far.circle.r);
});

test('seeded presets repeat for a seed and change with it; too many cells is refused', () => {
    const a = generate('voronoi', plate, { seed: 3 }), b = generate('voronoi', plate, { seed: 3 }), c = generate('voronoi', plate, { seed: 4 });
    assert.deepEqual(a.cells, b.cells);
    assert.notDeepEqual(a.cells, c.cells);
    const big = { outer: [[0, 0], [5000, 0], [5000, 5000], [0, 5000]], holes: [] };
    const r = generate('dots', big, { size: 1, gap: 1 });
    assert.ok(r.tooMany && r.cells.length <= MAX_CELLS);
});

test('thumbnails draw, and params are held inside their limits', () => {
    for (const p of PRESETS) assert.match(thumbnail(p.id), /^M[\d. -]+L/);
    assert.equal(cleanParams({ size: -5, vary: 7, seed: 2.6 }).size, 0.2);
    assert.equal(cleanParams({ vary: 7 }).vary, 0.9);
    assert.equal(cleanParams({ seed: 2.6 }).seed, 3);
});

test('a face region: edges chained into the outline and its hole, cells turned into curves', async () => {
    const { faceRegion, cellCurves, fromPlane } = await import('../src/patternRegion.js');
    // A 40 x 20 plate at height 5 (normal +y) with a square hole, edges in shuffled order and directions.
    const P = (x, z) => [x, 5, z];
    const seg = (a, b) => [...a, ...b];
    const edges = [seg(P(0, 0), P(40, 0)), seg(P(40, 20), P(40, 0)), seg(P(40, 20), P(0, 20)), seg(P(0, 20), P(0, 0)),
        seg(P(15, 5), P(25, 5)), seg(P(25, 5), P(25, 15)), seg(P(15, 15), P(25, 15)), seg(P(15, 15), P(15, 5))];
    const r = faceRegion(edges, { origin: [0, 5, 0], normal: [0, 1, 0] });
    assert.equal(r.outer.length, 4);
    assert.equal(r.holes.length, 1);
    assert.ok(Math.abs(Math.max(r.width, r.height) - 40) < 1e-9 && Math.abs(Math.min(r.width, r.height) - 20) < 1e-9);
    const { cells } = generate('dots', r, { size: 3, gap: 2, margin: 1 });
    assert.ok(cells.length > 10);
    const curves = cellCurves(r, cells);
    assert.equal(curves[0].kind, 'circle');
    const world = fromPlane(r.frame, curves[0].center);
    assert.ok(Math.abs(world[1] - 5) < 1e-9 && world[0] > 0 && world[0] < 40 && world[2] > 0 && world[2] < 20);
});
