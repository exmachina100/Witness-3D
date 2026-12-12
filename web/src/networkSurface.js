// Network surface (beyond Plasticity, for the blueprint work): one B-spline surface through two
// sets of curves that cross, the U curves and the V curves (two or more of each). It is the
// Gordon construction on sampled curves: the surface through the U curves, plus the surface through
// the V curves, less the surface through their crossing points. Each set is carried across by a
// natural cubic spline. A grid of its points is then interpolated by a bicubic B-spline surface,
// which goes to the kernels as spline sheet numbers (constrainedSurface.js splineSheetData).
// The surface runs between the first and the last curve of each set: what a curve has past the
// outer curves of the other set is left out.

import { basisRow } from './square.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A polyline with the length along it at each point, for reading points by their part of the length (0 to 1). */
function byLength(poly) {
    const acc = [0];
    for (let i = 1; i < poly.length; i++) acc.push(acc[i - 1] + dist(poly[i], poly[i - 1]));
    const total = acc[acc.length - 1];
    if (!(total > 1e-9)) throw new Error('a curve has no length');
    return {
        poly, acc, total,
        at(t) {
            const s = Math.min(1, Math.max(0, t)) * total;
            let lo = 0, hi = acc.length - 1;
            while (hi - lo > 1) { const m = (lo + hi) >> 1; if (acc[m] <= s) lo = m; else hi = m; }
            const span = acc[hi] - acc[lo];
            return mix(poly[lo], poly[hi], span > 1e-12 ? (s - acc[lo]) / span : 0);
        },
    };
}

/** Where two polylines come nearest: the part of the length on each (0 to 1), the gap and the middle point. */
export function crossing(a, b) {
    let best = { gap: Infinity };
    for (let i = 0; i < a.poly.length - 1; i++) {
        const p = a.poly[i], d1 = sub(a.poly[i + 1], p), l1 = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2];
        for (let j = 0; j < b.poly.length - 1; j++) {
            const q = b.poly[j], d2 = sub(b.poly[j + 1], q), l2 = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2];
            const r = sub(p, q), ab = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2], c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2], f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];
            const den = l1 * l2 - ab * ab;
            let s = den > 1e-12 ? Math.min(1, Math.max(0, (ab * f - c * l2) / den)) : 0;
            let t = l2 > 1e-12 ? (ab * s + f) / l2 : 0;
            if (t < 0) { t = 0; s = l1 > 1e-12 ? Math.min(1, Math.max(0, -c / l1)) : 0; } else if (t > 1) { t = 1; s = l1 > 1e-12 ? Math.min(1, Math.max(0, (ab - c) / l1)) : 0; }
            const pa = mix(p, a.poly[i + 1], s), pb = mix(q, b.poly[j + 1], t), gap = dist(pa, pb);
            if (gap < best.gap) best = { gap, s: (a.acc[i] + s * Math.sqrt(l1)) / a.total, t: (b.acc[j] + t * Math.sqrt(l2)) / b.total, point: mix(pa, pb, 0.5) };
        }
    }
    return best;
}

/** The natural cubic spline through values `ys` (numbers or points) at rising nodes `xs`, as a function of x. Two nodes: a straight line. */
export function naturalSpline(xs, ys) {
    const n = xs.length, dim = Array.isArray(ys[0]) ? ys[0].length : 0, val = (i, k) => (dim ? ys[i][k] : ys[i]);
    const second = [];
    for (let k = 0; k < Math.max(1, dim); k++) {
        const m = new Array(n).fill(0);
        if (n > 2) {
            const a = new Array(n).fill(0), b = new Array(n).fill(1), c = new Array(n).fill(0), d = new Array(n).fill(0);
            for (let i = 1; i < n - 1; i++) {
                const h0 = xs[i] - xs[i - 1], h1 = xs[i + 1] - xs[i];
                a[i] = h0; b[i] = 2 * (h0 + h1); c[i] = h1;
                d[i] = 6 * ((val(i + 1, k) - val(i, k)) / h1 - (val(i, k) - val(i - 1, k)) / h0);
            }
            for (let i = 1; i < n; i++) { const w = a[i] / b[i - 1]; b[i] -= w * c[i - 1]; d[i] -= w * d[i - 1]; }
            m[n - 1] = d[n - 1] / b[n - 1];
            for (let i = n - 2; i >= 0; i--) m[i] = (d[i] - c[i] * m[i + 1]) / b[i];
        }
        second.push(m);
    }
    return x => {
        let i = 0;
        while (i < n - 2 && x > xs[i + 1]) i++;
        const h = xs[i + 1] - xs[i], A = (xs[i + 1] - x) / h, B = (x - xs[i]) / h;
        const one = k => A * val(i, k) + B * val(i + 1, k) + ((A * A * A - A) * second[k][i] + (B * B * B - B) * second[k][i + 1]) * h * h / 6;
        return dim ? Array.from({ length: dim }, (_, k) => one(k)) : one(0);
    };
}

/** Solve A x = b for a small dense system (rows of numbers; b rows may be points). */
function solve(A, b) {
    const n = A.length, M = A.map((r, i) => [...r, ...b[i]]), w = M[0].length;
    for (let c = 0; c < n; c++) {
        let p = c;
        for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
        if (Math.abs(M[p][c]) < 1e-12) throw new Error('the surface could not be fitted through the curves');
        [M[c], M[p]] = [M[p], M[c]];
        for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; if (f) for (let k = c; k < w; k++) M[r][k] -= f * M[c][k]; }
    }
    const x = new Array(n);
    for (let r = n - 1; r >= 0; r--) {
        x[r] = M[r].slice(n);
        for (let k = r + 1; k < n; k++) for (let q = 0; q < x[r].length; q++) x[r][q] -= M[r][k] * x[k][q];
        for (let q = 0; q < x[r].length; q++) x[r][q] /= M[r][r];
    }
    return x;
}

/** The knots (0 to 1, clamped, degree 3) that let a cubic B-spline go through points at the rising parameters `ts`. */
function knotsFor(ts) {
    const n = ts.length, p = 3, k = [0, 0, 0, 0];
    for (let j = 1; j <= n - 1 - p; j++) k.push((ts[j] + ts[j + 1] + ts[j + 2]) / 3);
    k.push(1, 1, 1, 1);
    return k;
}

/**
 * The surface through a rows × columns grid of points (`grid[i][j]`, i along U): a bicubic
 * B-spline surface that passes through every one. Returns { degree, uKnots, vKnots, poles }.
 */
export function throughGrid(grid) {
    const nu = grid.length, nv = grid[0].length;
    if (nu < 4 || nv < 4) throw new Error('the grid needs 4 points or more each way');
    const tu = Array.from({ length: nu }, (_, i) => i / (nu - 1)), tv = Array.from({ length: nv }, (_, j) => j / (nv - 1));
    const uKnots = knotsFor(tu), vKnots = knotsFor(tv);
    const Au = tu.map(t => basisRow(uKnots, 3, t)), Av = tv.map(t => basisRow(vKnots, 3, t));
    // Along V for each row, then along U for each column of the result.
    const rows = grid.map(row => solve(Av, row));
    const poles = Array.from({ length: nu }, () => new Array(nv));
    for (let j = 0; j < nv; j++) { const col = solve(Au, rows.map(r => r[j])); for (let i = 0; i < nu; i++) poles[i][j] = col[i]; }
    return { degree: [3, 3], uKnots, vKnots, poles };
}

/**
 * The network surface of polylines `us` and `vs` (model points; two or more of each; each U curve
 * must cross each V curve within `gap`). Returns the surface ({ degree, uKnots, vKnots, poles }),
 * `gap` (the largest distance between two curves where they cross) and `order` (the curves' places,
 * as indices into `us` and `vs`, in the order they lie across the surface).
 */
export function networkSurface(us, vs, { gap = 1, grid = 0 } = {}) {
    if (us.length < 2 || vs.length < 2) throw new Error('give 2 curves or more each way');
    let U = us.map(byLength), V = vs.map(byLength);
    const meet = (Ua, Va) => Ua.map(u => Va.map(v => crossing(u, v)));
    let X = meet(U, V), worst = 0;
    X.forEach((row, i) => row.forEach((x, j) => { if (x.gap > worst) worst = x.gap; if (x.gap > gap) throw new Error(`U curve ${i + 1} and V curve ${j + 1} do not cross: they are ${x.gap.toFixed(3)} mm apart (the most is ${gap} mm)`); }));
    // Order each set along the first curve of the other set, and turn every curve to run the same way.
    const uOrder = U.map((_, i) => i).sort((a, b) => X[a][0].t - X[b][0].t), vOrder = V.map((_, j) => j).sort((a, b) => X[0][a].s - X[0][b].s);
    U = uOrder.map(i => U[i]);
    V = vOrder.map(j => V[j]);
    X = meet(U, V);
    const m = U.length, n = V.length;
    U = U.map((u, i) => (X[i][0].s > X[i][n - 1].s ? byLength(u.poly.slice().reverse()) : u));
    V = V.map((v, j) => (X[0][j].t > X[m - 1][j].t ? byLength(v.poly.slice().reverse()) : v));
    X = meet(U, V);
    for (let i = 0; i < m; i++) for (let j = 1; j < n; j++) if (!(X[i][j].s > X[i][j - 1].s + 1e-9)) throw new Error('the V curves cross a U curve in a different order; the curves must make a grid');
    for (let j = 0; j < n; j++) for (let i = 1; i < m; i++) if (!(X[i][j].t > X[i - 1][j].t + 1e-9)) throw new Error('the U curves cross a V curve in a different order; the curves must make a grid');
    // Shared parameters: a for the place of each V curve along U, b for each U curve along V.
    const a = Array.from({ length: n }, (_, j) => j / (n - 1)), b = Array.from({ length: m }, (_, i) => i / (m - 1));
    // Each curve read by the shared parameter (straight between its crossings' own places).
    const reader = (curve, nodes, own) => x => {
        let k = 0;
        while (k < nodes.length - 2 && x > nodes[k + 1]) k++;
        const f = (x - nodes[k]) / (nodes[k + 1] - nodes[k]);
        return curve.at(own[k] + (own[k + 1] - own[k]) * f);
    };
    const Ur = U.map((u, i) => reader(u, a, X[i].map(x => x.s))), Vr = V.map((v, j) => reader(v, b, X.map(row => row[j].t)));
    // Crossing points: where the two curves do not quite meet, the middle is used, and each curve is
    // moved onto it by a correction that fades to the next crossings.
    const P = X.map(row => row.map(x => x.point));
    const fixU = U.map((_, i) => naturalSpline(a, P[i].map((p, j) => sub(p, Ur[i](a[j])))));
    const fixV = V.map((_, j) => naturalSpline(b, P.map((row, i) => sub(row[j], Vr[j](b[i])))));
    const Uc = (i, x) => { const p = Ur[i](x), f = fixU[i](x); return [p[0] + f[0], p[1] + f[1], p[2] + f[2]]; };
    const Vc = (j, y) => { const p = Vr[j](y), f = fixV[j](y); return [p[0] + f[0], p[1] + f[1], p[2] + f[2]]; };
    const gu = grid || Math.max(8, Math.min(40, (n - 1) * 6 + 1)), gv = grid || Math.max(8, Math.min(40, (m - 1) * 6 + 1));
    const rowsT = P.map(row => naturalSpline(a, row));   // the crossing points of U curve i, along a
    const pts = Array.from({ length: gu }, () => new Array(gv));
    for (let ia = 0; ia < gu; ia++) {
        const x = ia / (gu - 1);
        const acrossU = naturalSpline(b, U.map((_, i) => Uc(i, x)));          // through the U curves at this place
        const acrossT = naturalSpline(b, rowsT.map(f => f(x)));               // through the crossing points
        for (let ib = 0; ib < gv; ib++) {
            const y = ib / (gv - 1), l1 = acrossU(y), t = acrossT(y);
            const l2 = naturalSpline(a, V.map((_, j) => Vc(j, y)))(x);       // through the V curves at this place
            pts[ia][ib] = [l1[0] + l2[0] - t[0], l1[1] + l2[1] - t[1], l1[2] + l2[2] - t[2]];
        }
    }
    return { ...throughGrid(pts), gap: worst, order: { u: uOrder, v: vOrder } };
}

/**
 * Points of flat cuts through polylines: for each value in `at`, where each polyline crosses the
 * plane axis = value. A point within `eps` of the plane is on it (so a cut at the end of a curve finds the end).
 */
export function cutPolylines(polys, axis, at, eps = 0) {
    return at.map(value => {
        const points = [];
        polys.forEach((poly, c) => {
            const d = poly.map(p => { const v = p[axis] - value; return Math.abs(v) <= eps ? 0 : v; });
            for (let i = 0; i < poly.length; i++) {
                if (d[i] === 0) { if (i === 0 || d[i - 1] !== 0) points.push({ curve: c, point: [...poly[i]] }); }
                else if (i < poly.length - 1 && d[i] * d[i + 1] < 0) points.push({ curve: c, point: mix(poly[i], poly[i + 1], d[i] / (d[i] - d[i + 1])) });
            }
        });
        return { at: value, points };
    });
}
