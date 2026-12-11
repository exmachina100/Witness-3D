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
