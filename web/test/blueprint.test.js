import test from 'node:test';
import assert from 'node:assert/strict';
import { FRAMES, agreement, checkBlueprint, findBlocks, grow, guessViews, inkBox, inkMask, newBlueprint, placements, quaternionOf, report, scaleFromExtent, scaleFromPoints, toModel, toSheet, viewShowing } from '../src/app/blueprint.js';

/** A white sheet with black boxes [x, y, w, h] drawn on it (outline only, as a line drawing is). */
function sheet(w, h, boxes) {
    const px = new Uint8ClampedArray(w * h * 4).fill(255);
    const dot = (x, y) => { const i = 4 * (y * w + x); px[i] = px[i + 1] = px[i + 2] = 0; };
    for (const [x, y, bw, bh] of boxes) {
        for (let i = x; i < x + bw; i++) { dot(i, y); dot(i, y + bh - 1); }
        for (let j = y; j < y + bh; j++) { dot(x, j); dot(x + bw - 1, j); }
    }
    return px;
}
// A car 450 long, 180 wide, 140 high at 1 px = 10 mm: side above, top below, front and rear at the right.
const SIDE = [40, 30, 450, 140], TOP = [40, 230, 450, 180], FRONT = [560, 30, 180, 140], REAR = [800, 30, 180, 140];
const W = 1040, H = 460;

test('the drawing is found on white paper and on clear paper', () => {
    const m = inkMask(sheet(W, H, [SIDE]), W, H);
    assert.deepEqual(inkBox(m, W, H), SIDE);
    const clear = new Uint8ClampedArray(20 * 20 * 4);
    clear.set([0, 0, 0, 255], 4 * (5 * 20 + 7));
    assert.deepEqual(inkBox(inkMask(clear, 20, 20), 20, 20), [7, 5, 1, 1]);
    assert.equal(inkBox(inkMask(new Uint8ClampedArray(400).fill(255), 10, 10), 10, 10), null);
});

test('four views are found and named by their sizes', () => {
    const m = inkMask(sheet(W, H, [SIDE, TOP, FRONT, REAR]), W, H);
    const blocks = findBlocks(m, W, H);
    assert.equal(blocks.length, 4);
    const { views, inferred } = guessViews(blocks);
    assert.deepEqual(views, { side: SIDE, top: TOP, front: FRONT, rear: REAR });
    assert.deepEqual(inferred, ['front', 'rear']);
});

test('a small label is not a view, and two long views are a guess', () => {
    const m = inkMask(sheet(W, H, [SIDE, TOP, [900, 440, 10, 6]]), W, H);
    const { views, inferred } = guessViews(findBlocks(m, W, H));
    assert.deepEqual(views, { side: SIDE, top: TOP });
    assert.deepEqual(inferred, ['side', 'top']);
});

const views = { side: { rect: grow(SIDE, 0.05, W, H), ink: SIDE }, top: { rect: grow(TOP, 0.05, W, H), ink: TOP }, front: { rect: grow(FRONT, 0.05, W, H), ink: FRONT }, rear: { rect: grow(REAR, 0.05, W, H), ink: REAR } };

test('scale from two points and from a size of the drawing', () => {
    assert.equal(scaleFromPoints([40, 100], [490, 100], 4500), 10);
    assert.equal(scaleFromExtent(views, 'side', 'length', 4500), 10);
    assert.equal(scaleFromExtent(views, 'front', 'height', 1400), 10);
    assert.throws(() => scaleFromExtent(views, 'top', 'height', 1400), /does not show/);
    assert.throws(() => scaleFromPoints([1, 1], [1, 1], 5), /apart/);
    assert.equal(viewShowing(views, 'width'), 'top');
    assert.equal(viewShowing({ front: views.front }, 'length'), null);
});

test('views that agree give 0 %, a view drawn too large gives its error', () => {
    const a = agreement(views, 10);
    assert.equal(a.unit, 'mm');
    assert.equal(a.worst, 0);
    assert.deepEqual(a.length, { top: 4500, side: 4500, mean: 4500, spread: 0, percent: 0 });
    const off = { ...views, top: { rect: TOP, ink: [40, 230, 459, 180] } };
    const b = agreement(off, 10);
    assert.equal(b.length.spread, 90);
    assert.ok(Math.abs(b.worst - 1.98) < 0.01);
    assert.equal(agreement({ side: views.side }).worst, null);
    assert.equal(agreement({ side: views.side }).unit, 'px');
});

test('a sheet pixel goes to the model and back', () => {
    const bp = { ...newBlueprint(), views, scale: { mmPerPx: 10 } };
    // Side view: the middle of the ground line is the origin; the roof is 1400 up (model y).
    assert.deepEqual(toModel(bp, 'side', [265, 170]), [0, 0, 0]);
    assert.deepEqual(toModel(bp, 'side', [490, 30]), [2250, 1400, 0]);
    // Top view: the middle is the origin; picture up is the user's back (model -z).
    assert.deepEqual(toModel(bp, 'top', [40, 230]), [-2250, 0, -900]);
    // Front view (seen from low x): picture right is the user's front (model +z).
    assert.deepEqual(toModel(bp, 'front', [740, 30]), [0, 1400, 900]);
    assert.deepEqual(toModel(bp, 'rear', [980, 30]), [0, 1400, -900]);
    for (const v of ['top', 'side', 'front', 'rear']) {
        const s = toSheet(bp, v, toModel(bp, v, [123, 77]));
        assert.ok(Math.abs(s[0] - 123) < 1e-9 && Math.abs(s[1] - 77) < 1e-9, v);
    }
    assert.throws(() => toModel({ ...bp, scale: null }, 'side', [0, 0]), /scale/);
});

test('each view stands on its plane with its picture the right way up', () => {
    const bp = { ...newBlueprint(), views, scale: { mmPerPx: 10 } };
    const turn = (q, v) => {   // v turned by the quaternion q
        const [x, y, z, w] = q, c = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        const t = c([x, y, z], v).map(n => 2 * n), u = c([x, y, z], t);
        return v.map((n, i) => Math.round((n + w * t[i] + u[i]) * 1e6) / 1e6 + 0);
    };
    const all = placements(bp);
    assert.deepEqual(all.map(p => p.view), ['top', 'side', 'front', 'rear']);
    for (const p of all) {
        // An image's own right is +x and its own up is -z (images.js).
        assert.deepEqual(turn(p.quaternion, [1, 0, 0]), FRAMES[p.view].right, p.view);
        assert.deepEqual(turn(p.quaternion, [0, 0, -1]), FRAMES[p.view].up, p.view);
        assert.ok(Math.abs(p.width - p.rect[2] * 10) < 1e-9);
    }
    // The side view's middle is half the drawing's height above the ground.
    assert.deepEqual(all[1].origin, [0, 700, 0]);
    assert.deepEqual(quaternionOf([1, 0, 0], [0, 1, 0], [0, 0, 1]), [0, 0, 0, 1]);
    assert.throws(() => placements({ ...bp, views: {} }), /no view/);
});

test('a stored blueprint is checked, and the report has no picture in it', () => {
    assert.deepEqual(checkBlueprint(newBlueprint()), []);
    assert.deepEqual(checkBlueprint({ ...newBlueprint(), views: { up: {} }, scale: { mmPerPx: 0 } }), ['view up', 'scale']);
    assert.deepEqual(checkBlueprint(null), ['blueprint']);
    const bp = { ...newBlueprint(), sheet: { name: 'car.png', src: 'data:image/png;base64,AAAA', width: W, height: H }, views, scale: { mmPerPx: 10 }, images: { side: 3 } };
    assert.deepEqual(checkBlueprint(bp), []);
    const r = report(bp);
    assert.equal(JSON.stringify(r).includes('base64'), false);
    assert.deepEqual(r.sheet, { name: 'car.png', width: W, height: H });
    assert.equal(r.scale.mm_per_pixel, 10);
    assert.deepEqual(r.views.side, { rect: views.side.rect, drawing: SIDE });
    assert.deepEqual(r.placed, ['side']);
});
