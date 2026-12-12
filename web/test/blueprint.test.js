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

// --- tracing ---
import { combineViews, planeOf, snapPath, thin, toPlane } from '../src/app/blueprint.js';

test('a view plane and plane coordinates agree with the model point', () => {
    const bp = { ...newBlueprint(), views, scale: { mmPerPx: 10 } };
    for (const v of ['top', 'side', 'front', 'rear']) {
        const pl = planeOf(v), [a, b] = toPlane(bp, v, [300, 120]);
        const y = [pl.normal[1] * pl.x[2] - pl.normal[2] * pl.x[1], pl.normal[2] * pl.x[0] - pl.normal[0] * pl.x[2], pl.normal[0] * pl.x[1] - pl.normal[1] * pl.x[0]];
        const p = [0, 1, 2].map(i => pl.x[i] * a + y[i] * b + 0);
        assert.deepEqual(p, toModel(bp, v, [300, 120]), v);
    }
    assert.throws(() => planeOf('left'), /no view/);
});

test('a rough path goes to the middle of the drawn line', () => {
    // A horizontal line 3 px thick at y = 50..52 and a rough path 6 px above it.
    const w = 200, h = 100, m = new Uint8Array(w * h);
    for (let x = 20; x < 180; x++) for (let y = 50; y <= 52; y++) m[y * w + x] = 1;
    const r = snapPath(m, w, h, [[30, 44], [100, 46], [170, 43]], { radius: 12 });
    assert.equal(r.found, 1);
    assert.ok(r.points.every(p => Math.abs(p[1] - 51) < 0.01), JSON.stringify(r.points));
    assert.equal(r.points.length, 2);   // a straight line needs its two ends only
    assert.ok(r.shift <= 8.1);
    // Too far from the drawing: nothing is found.
    const none = snapPath(m, w, h, [[30, 10], [170, 10]], { radius: 12 });
    assert.equal(none.found, 0);
    assert.deepEqual(none.points, []);
    assert.throws(() => snapPath(m, w, h, [[1, 1]]), /2 points/);
});

test('a rough path follows a curved line', () => {
    const w = 240, h = 160, m = new Uint8Array(w * h);
    // A half circle (an arch) of radius 60 about (120, 120).
    for (let t = 0; t <= 1000; t++) { const a = Math.PI * t / 1000; m[Math.round(120 - 60 * Math.sin(a)) * w + Math.round(120 - 60 * Math.cos(a))] = 1; }
    const rough = [[55, 118], [70, 80], [120, 55], [170, 80], [185, 118]];
    const r = snapPath(m, w, h, rough, { radius: 14 });
    assert.ok(r.found > 0.95);
    assert.ok(r.points.length >= 6 && r.points.length <= 60);
    for (const p of r.points) assert.ok(Math.abs(Math.hypot(p[0] - 120, p[1] - 120) - 60) < 1.2, JSON.stringify(p));
    assert.deepEqual(thin([[0, 0], [5, 0.1], [10, 0]], 0.5), [[0, 0], [10, 0]]);
    assert.deepEqual(thin([[0, 0], [5, 3], [10, 0]], 0.5), [[0, 0], [5, 3], [10, 0]]);
});

test('two views of one line make the 3D curve', () => {
    // A roof rail: in the side view (plane y_model... normal +z) its height changes; in the top view (normal +y) its width does.
    const side = planeOf('side').normal, top = planeOf('top').normal;
    const truth = t => [1000 * t, 1200 + 200 * Math.sin(Math.PI * t), -(600 - 150 * t * t)];   // model x, up, -back
    const ts = Array.from({ length: 41 }, (_, i) => i / 40);
    const a = ts.map(t => { const p = truth(t); return [p[0], p[1], 0]; });      // side view: on z = 0
    const b = ts.map(t => { const p = truth(t); return [p[0], 0, p[2]]; });      // top view: on y = 0
    const out = combineViews(a, side, b, top, 21);
    assert.equal(out.length, 21);
    for (const p of out) {
        const t = p[0] / 1000, want = truth(t);
        assert.ok(Math.abs(p[1] - want[1]) < 1 && Math.abs(p[2] - want[2]) < 1, `${p} against ${want}`);
    }
    // The same answer with the views given the other way round, and with one curve drawn backwards.
    const back = combineViews(b.slice().reverse(), top, a, side, 21);
    for (const p of back) { const want = truth(p[0] / 1000); assert.ok(Math.abs(p[1] - want[1]) < 1 && Math.abs(p[2] - want[2]) < 1); }
    assert.throws(() => combineViews(a, side, a, side), /two different views/);
});

test('a wheel arch that doubles back in the side view reads its width from the top view', () => {
    const side = planeOf('side').normal, top = planeOf('top').normal;
    const arch = Array.from({ length: 41 }, (_, i) => { const t = Math.PI * i / 40; return [-350 * Math.cos(t), 350 * Math.sin(t), 0]; });
    // In the front view it would be a line; in the top view it is a straight line at 900 back.
    const line = [[-400, 0, -900], [400, 0, -900]];
    const out = combineViews(arch, side, line, top, 15);
    for (const p of out) { assert.ok(Math.abs(p[2] + 900) < 1e-6); assert.ok(Math.abs(Math.hypot(p[0], p[1]) - 350) < 1.5); }
});

// --- checking ---
import { deviation, distanceMap, edgeOf, outerEdge } from '../src/app/blueprint.js';

test('the distance map is exact', () => {
    const w = 40, h = 30, m = new Uint8Array(w * h);
    m[10 * w + 5] = 1; m[20 * w + 30] = 1;
    const d = distanceMap(m, w, h);
    for (const [x, y] of [[5, 10], [0, 0], [39, 29], [17, 15], [30, 5]]) {
        const want = Math.min(Math.hypot(x - 5, y - 10), Math.hypot(x - 30, y - 20));
        assert.ok(Math.abs(d[y * w + x] - want) < 1e-4, `${x},${y}: ${d[y * w + x]} against ${want}`);
    }
    assert.equal(distanceMap(new Uint8Array(12), 4, 3)[0], Infinity);
});

test('the outline of a drawing leaves out the lines inside it', () => {
    const w = 60, h = 40, m = new Uint8Array(w * h);
    const boxLine = (x, y, bw, bh) => { for (let i = x; i < x + bw; i++) { m[y * w + i] = 1; m[(y + bh - 1) * w + i] = 1; } for (let j = y; j < y + bh; j++) { m[j * w + x] = 1; m[j * w + x + bw - 1] = 1; } };
    boxLine(10, 8, 40, 24);   // the body
    boxLine(20, 14, 10, 8);   // a window inside it
    const o = outerEdge(m, w, h, [4, 4, 52, 32]);
    assert.equal(o[8 * w + 10], 1);
    assert.equal(o[14 * w + 20], 0);
    assert.equal(o.reduce((a, c) => a + c, 0), 2 * 40 + 2 * 22);
    const fill = new Uint8Array(w * h);
    for (let y = 8; y < 32; y++) for (let x = 10; x < 50; x++) fill[y * w + x] = 1;
    assert.deepEqual([...edgeOf(fill, w, h)], [...o]);
});

test('a model 5 pixels too high is 5 pixels off the drawing', () => {
    const w = 80, h = 60, draw = new Uint8Array(w * h), model = new Uint8Array(w * h);
    for (let y = 20; y < 50; y++) for (let x = 10; x < 70; x++) draw[y * w + x] = 1;
    for (let y = 15; y < 50; y++) for (let x = 10; x < 70; x++) model[y * w + x] = 1;
    const de = edgeOf(draw, w, h), me = edgeOf(model, w, h);
    const a = deviation(me, distanceMap(de, w, h), w, h, 2), b = deviation(de, distanceMap(me, w, h), w, h, 2);
    assert.equal(a.largest, 5);
    assert.equal(a.at[1], 15);
    assert.equal(b.largest, 5);
    assert.ok(a.within > 0.5 && a.within < 1);
    // A point at y = 25 is 4.5 below the middle of the drawing's top row (20.5).
    assert.equal(deviation([[10.2, 20.1], [40, 25]], distanceMap(de, w, h), w, h).largest, 4.5);
    assert.equal(deviation([], distanceMap(de, w, h), w, h), null);
});
