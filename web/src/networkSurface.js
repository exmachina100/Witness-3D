// Patch NETWORK (beyond Plasticity; Rhino's NetworkSrf): one sheet through two families of curves
// that cross each other, as a Gordon surface: the loft through the first family, plus the loft
// through the second, less the sheet through their crossing points. The curves are told apart by
// what they cross, put in order and turned to run the same way; each is re-timed so it meets the
// others at shared parameters, which makes the sheet pass through every curve.

import { fitCurve, curveAt, fitGrid, sheetAt } from './gridFit.js';

const sub = (a, b) => a.map((v, i) => v - b[i]);
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const dist = (a, b) => Math.hypot(...sub(a, b));

/** A polyline with its arc-length parameters 0..1 and a lookup by parameter. */
function track(pts) {
    const d = [0];
    for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + dist(pts[i], pts[i - 1]));
    const L = d.at(-1) || 1, t = d.map(x => x / L);
    const at = s => {
        if (s <= 0) return pts[0];
        if (s >= 1) return pts.at(-1);
        let lo = 0, hi = t.length - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= s) lo = m; else hi = m; }
        return lerp(pts[lo], pts[hi], t[hi] > t[lo] ? (s - t[lo]) / (t[hi] - t[lo]) : 0);
    };
    return { pts, t, at, length: L };
}

/** Where polylines `A` and `B` (tracks) come closest: { s, t, d, p }. */
export function closest(A, B) {
    let best = { d: Infinity };
    for (let i = 0; i + 1 < A.pts.length; i++) for (let j = 0; j + 1 < B.pts.length; j++) {
        const p0 = A.pts[i], p1 = A.pts[i + 1], q0 = B.pts[j], q1 = B.pts[j + 1];
        const u = sub(p1, p0), v = sub(q1, q0), w = sub(p0, q0);
        const a = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], b = u[0] * v[0] + u[1] * v[1] + u[2] * v[2], c = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
        const dd = u[0] * w[0] + u[1] * w[1] + u[2] * w[2], e = v[0] * w[0] + v[1] * w[1] + v[2] * w[2], D = a * c - b * b;
        let sc = D > 1e-12 ? (b * e - c * dd) / D : 0, tc;
        sc = Math.min(1, Math.max(0, sc));
        tc = c > 1e-12 ? (b * sc + e) / c : 0;
        if (tc < 0 || tc > 1) { tc = Math.min(1, Math.max(0, tc)); sc = a > 1e-12 ? Math.min(1, Math.max(0, (tc * b - dd) / a)) : 0; }
        const P = lerp(p0, p1, sc), Q = lerp(q0, q1, tc), d = dist(P, Q);
        if (d < best.d) best = { d, s: A.t[i] + (A.t[i + 1] - A.t[i]) * sc, t: B.t[j] + (B.t[j + 1] - B.t[j]) * tc, p: lerp(P, Q, 0.5) };
    }
    return best;
}

/** Piecewise-linear map through the pairs (x[k] -> y[k]), x rising. */
const remap = (x, y) => s => {
    if (s <= x[0]) return y[0] + (s - x[0]) * ((y[1] - y[0]) / ((x[1] - x[0]) || 1));
    for (let k = 0; k + 1 < x.length; k++) if (s <= x[k + 1]) return y[k] + (y[k + 1] - y[k]) * ((s - x[k]) / ((x[k + 1] - x[k]) || 1));
    const n = x.length - 1;
    return y[n] + (s - x[n]) * ((y[n] - y[n - 1]) / ((x[n] - x[n - 1]) || 1));
};

/**
 * Split `curves` (polylines [[x, y, z]]) into the two families of a network: those crossing the
 * first curve, and the rest (with it). `tol` is how near two curves must come to cross.
 */
export function networkFamilies(curves, tol) {
    if (curves.length < 4) throw new Error('a network needs at least two curves each way');
    const T = curves.map(track);
    const crossesFirst = T.map((t, i) => i > 0 && closest(T[0], t).d <= tol);
    const a = T.map((_, i) => i).filter(i => !crossesFirst[i]), b = T.map((_, i) => i).filter(i => crossesFirst[i]);
    if (a.length < 2 || b.length < 2) throw new Error('a network needs at least two curves each way, each crossing every curve of the other way');
    return { a, b };
}

/**
 * The network sheet through polylines `curves`: { sheet (fitGrid shape), gap (largest distance
 * between two curves where they cross), rows, cols }. `tol` defaults to 2% of the size.
 */
export function networkSurface(curves, { tol = null, grid = 25 } = {}) {
    const all = curves.flat(), lo = [0, 1, 2].map(k => Math.min(...all.map(p => p[k]))), hi = [0, 1, 2].map(k => Math.max(...all.map(p => p[k])));
    const size = dist(lo, hi) || 1;
    tol ??= Math.max(0.05, 0.02 * size);
    const fam = networkFamilies(curves, tol);
    let A = fam.a.map(i => track(curves[i])), B = fam.b.map(i => track(curves[i]));
    // Crossings, X[i][j] for A_i with B_j; every pair must meet.
    const cross = () => A.map(a => B.map(b => closest(a, b)));
    let X = cross();
    const gap = Math.max(...X.flat().map(x => x.d));
    if (!(gap <= tol)) throw new Error(`the curves do not all cross: ${gap.toFixed(2)} mm apart at the worst crossing`);
    // Order: the B curves by where they cross A_0, the A curves by where they cross B_0.
    const bOrder = B.map((_, j) => j).sort((p, q) => X[0][p].s - X[0][q].s), aOrder = A.map((_, i) => i).sort((p, q) => X[p][0].t - X[q][0].t);
    A = aOrder.map(i => A[i]); B = bOrder.map(j => B[j]);
    X = aOrder.map(i => bOrder.map(j => X[i][j]));
    // Direction: each A runs from B_0 toward B_last, each B from A_0 toward A_last.
    const flip = tr => track([...tr.pts].reverse());
    A = A.map((a, i) => X[i][0].s > X[i].at(-1).s ? flip(a) : a);
    B = B.map((b, j) => X[0][j].t > X.at(-1)[j].t ? flip(b) : b);
    X = cross();
    const m = A.length, n = B.length;
    // Shared parameters: u_j for the B curves (along A), v_i for the A curves (along B).
    const us = B.map((_, j) => X.reduce((s, row) => s + row[j].s, 0) / m);
    const vs = A.map((_, i) => X[i].reduce((s, x) => s + x.t, 0) / n);
    for (let k = 1; k < n; k++) if (!(us[k] > us[k - 1])) throw new Error('the curves cross in a tangle: their order differs from curve to curve');
    for (let k = 1; k < m; k++) if (!(vs[k] > vs[k - 1])) throw new Error('the curves cross in a tangle: their order differs from curve to curve');
    // Re-time: A_i(u) passes X_ij at u = us[j]; B_j(v) passes X_ij at v = vs[i].
    const Au = A.map((a, i) => { const f = remap(us, X[i].map(x => x.s)); return u => a.at(f(u)); });
    const Bv = B.map((b, j) => { const f = remap(vs, X.map(row => row[j].t)); return v => b.at(f(v)); });
    const P = X.map(row => row.map(x => x.p));
    const T = fitGrid(P, vs, us);   // indexed (v, u)
    const U = Array.from({ length: grid }, (_, k) => us[0] + (us.at(-1) - us[0]) * k / (grid - 1));
    const V = Array.from({ length: grid }, (_, k) => vs[0] + (vs.at(-1) - vs[0]) * k / (grid - 1));
    // Loft through the A curves at each u (along v), through the B curves at each v (along u).
    const loftA = U.map(u => fitCurve(Au.map(f => f(u)), vs));
    const loftB = V.map(v => fitCurve(Bv.map(f => f(v)), us));
    const Q = V.map((v, r) => U.map((u, c) => {
        const a = curveAt(loftA[c], v), b = curveAt(loftB[r], u), t = sheetAt(T, v, u);
        return [0, 1, 2].map(k => a[k] + b[k] - t[k]);
    }));
    return { sheet: fitGrid(Q, V, U), gap, rows: m, cols: n };
}
