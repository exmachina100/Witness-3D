// Live editing foundation: B-spline sheets evaluated in JS (splineEval.js) match the kernel; a body
// drawn from moved points (fastSheets.js) matches the kernel's own result of the same move; the
// seam readout (seamReadout.js) tells G0, G1 and G2 seams apart.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { loadKernel } from '../src/Kernel.js';
import { LocalBackend } from '../src/app/LocalBackend.js';
import { clampedKnots } from '../src/g3Blend.js';
import { readEdgeFaces } from '../src/alignSurface.js';
import { boundaries, domain, meshArea, normalCurvatureAt, surfacePoint, tessellate } from '../src/splineEval.js';
import { fastBody, loadFaceSplines, untrimmed } from '../src/fastSheets.js';
import { nearestSides, readoutText, seamReadout } from '../src/seamReadout.js';

before(async () => { await loadKernel() });

/** A sheet of n x n poles (degree 3, uniform knots) over x in [x0, x1], y in [0, 100], poles on z = f(x, y). */
const data = (x0, x1, f, n = 4) => {
    const poles = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x = x0 + (x1 - x0) * i / (n - 1), y = 100 * j / (n - 1);
        poles.push(x, y, f(x, y));
    }
    const k = clampedKnots(n, 3);
    return [3, 3, n, n, k.length, k.length, ...k, ...k, ...poles];
};
const splineOf = d => {
    const [du, dv, nu, nv, nku, nkv] = d, uk = d.slice(6, 6 + nku), vk = d.slice(6 + nku, 6 + nku + nkv), at = 6 + nku + nkv;
    return { du, dv, uk, vk, rational: false, poles: Array.from({ length: nu }, (_, a) => Array.from({ length: nv }, (_, c) => d.slice(at + 3 * (a * nv + c), at + 3 * (a * nv + c) + 3))) };
};
const near = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

test('JS evaluation matches a hand-built Bezier patch and its curvature', () => {
    // z = x^2 / 200 over a 100 x 100 sheet: a cylinder-like bend of curvature 1/100 at x = 0 along x.
    const f = (x) => x * x / 200;
    const s = splineOf(data(-50, 50, (x) => 0, 4));
    // Exact cubic Bernstein form of x^2/200 on [-50, 50]: b0 = 12.5, b1 = -4.1667, b2 = -4.1667, b3 = 12.5.
    s.poles.forEach((row, i) => row.forEach(p => { p[2] = [12.5, -12.5 / 3, -12.5 / 3, 12.5][i]; }));
    for (const u of [0, 0.25, 0.5, 0.9]) {
        const p = surfacePoint(s, u, 0.3), x = -50 + 100 * u;
        assert.ok(near(p, [x, 30, f(x)], 1e-9), `point at u ${u}: ${p}`);
    }
    const k = normalCurvatureAt(s, 0.5, 0.5, [1, 0, 0]).k;
    assert.ok(Math.abs(Math.abs(k) - 0.01) < 1e-9, `curvature ${k}`);
    assert.ok(Math.abs(normalCurvatureAt(s, 0.5, 0.5, [0, 1, 0]).k) < 1e-12, 'straight along y');
    const t = tessellate(s);
    assert.ok(Math.abs(meshArea(t.positions, t.indices) - 10402) < 20, 'area that of the bent sheet (100 x 104.02)');
    assert.deepEqual(domain(s), [0, 1, 0, 1]);
});

test('the kernel and JS agree on a sheet: points, sides, untrimmed', async () => {
    const be = new LocalBackend();
    const d = data(0, 90, (x, y) => 0.002 * x * x + 0.001 * x * y, 6);
    const { ids, scene } = await be.commitSplineSheet({ data: d });
    const body = scene.find(b => b.id === ids[0]);
    const splines = await loadFaceSplines(be, body);
    assert.equal(splines.size, 1);
    const s = [...splines.values()][0], mine = splineOf(d);
    for (const [u, v] of [[0, 0], [0.3, 0.7], [1, 0.5]]) {
        const [u0, u1, v0, v1] = domain(s), [m0, m1, w0, w1] = domain(mine);
        assert.ok(near(surfacePoint(s, u0 + (u1 - u0) * u, v0 + (v1 - v0) * v), surfacePoint(mine, m0 + (m1 - m0) * u, w0 + (w1 - w0) * v), 1e-6));
    }
    assert.equal(untrimmed(s, body, 0), true);
    // Each side of the spline lies on one of the body's edges.
    for (const side of boundaries(s, 8)) {
        const q = side.slice(12, 15);
        assert.ok(body.edges.some(e => { for (let i = 0; i < e.length; i += 3) if (Math.hypot(e[i] - q[0], e[i + 1] - q[1], e[i + 2] - q[2]) < 1) return true; return false; }));
    }
});

test('a body drawn from moved points matches the kernel making the same move', async () => {
    const be = new LocalBackend();
    const d = data(0, 90, () => 0, 5);
    const { ids, scene } = await be.commitSplineSheet({ data: d });
    const body = scene.find(b => b.id === ids[0]);
    const splines = await loadFaceSplines(be, body);
    const moves = [[0, 12, [0, 0, 20]], [0, 13, [0, 0, 10]], [0, 7, [0, 0, 5]]];
    const fast = fastBody(body, splines, moves);
    assert.ok(fast && fast.body.fast);
    const exact = await be.previewMoveFacePoles({ body: ids[0], moves });
    // Every exact vertex lies on the moved spline: its nearest point of a dense grid on it.
    const P = fast.body.positions, dense = tessellate(fast.moved.get(0), { nu: 300, nv: 300 }).positions;
    let worst = 0;
    for (let i = 0; i < exact.positions.length; i += 3) {
        let best = Infinity;
        for (let j = 0; j < dense.length; j += 3) best = Math.min(best, Math.hypot(dense[j] - exact.positions[i], dense[j + 1] - exact.positions[i + 1], dense[j + 2] - exact.positions[i + 2]));
        worst = Math.max(worst, best);
    }
    assert.ok(worst < 0.3, `worst ${worst} mm off the moved spline (grid step 0.3 mm)`);
    const zMax = Math.max(...P.filter((_, i) => i % 3 === 2)), eMax = Math.max(...exact.positions.filter((_, i) => i % 3 === 2));
    assert.ok(Math.abs(zMax - eMax) < 0.5, `top ${zMax} vs ${eMax}`);
    assert.equal(fast.body.edges.length, 4, 'the sheet keeps four sides');
    // A move on a face that cannot be drawn this way goes to the kernel.
    assert.equal(fastBody(body, new Map(), moves), null);
});

test('a trimmed face is not drawn from its points', async () => {
    const be = new LocalBackend();
    const d = data(0, 90, () => 0, 4);
    const { ids, scene } = await be.commitSplineSheet({ data: d });
    const body = scene.find(b => b.id === ids[0]);
    const s = splineOf(d);
    // Half the shown triangles: as if a trim had cut the face in two.
    const half = { ...body, indices: body.indices.slice(0, Math.floor(body.indices.length / 6) * 3), faceIds: body.faceIds.slice(0, Math.floor(body.faceIds.length / 2)) };
    assert.equal(untrimmed(s, half, 0), false);
});

test('the seam readout tells an open, a G0, a G1 and a G2 seam apart', () => {
    // Sheet a: x in [-90, 0]; sheet b continues it at x in [0, 90].
    const a = splineOf(data(-90, 0, () => 0));
    // Flat a, flat b: G2.
    let b = splineOf(data(0, 90, () => 0));
    let r = seamReadout(a, b);
    assert.equal(r.level, 'G2', readoutText(r));
    assert.deepEqual([r.ka, r.kb], [1, 0]);
    // b turned up by 10 degrees about the seam: G0.
    b = splineOf(data(0, 90, (x) => x * Math.tan(10 * Math.PI / 180)));
    r = seamReadout(a, b);
    assert.equal(r.level, 'G0', readoutText(r));
    assert.ok(Math.abs(r.angle - 10) < 0.01, `angle ${r.angle}`);
    // b bent (x^2/400, tangent at the seam): G1, curvature differs.
    b = splineOf(data(0, 90, () => 0));
    b.poles.forEach((row, i) => row.forEach(p => { p[2] = [0, 0, 90 * 90 / 400 / 3, 90 * 90 / 400][i]; }));
    r = seamReadout(a, b);
    assert.equal(r.level, 'G1', readoutText(r));
    assert.ok(r.bend > 99, `bend ${r.bend}`);
    // b lifted 2 mm: open.
    b = splineOf(data(0, 90, () => 2));
    r = seamReadout(a, b);
    assert.equal(r.level, null);
    assert.ok(Math.abs(r.gap - 2) < 1e-6);
    assert.match(readoutText(r), /^OPEN · 2.000 MM/);
    assert.equal(nearestSides(a, b).ka, 1);
});
