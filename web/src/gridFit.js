// Interpolating B-splines through points: curves through a row of points and sheets through a grid
// (NURBS Book 9.2, averaged knots), with the flat spline-sheet numbers splineSheet.js and the
// backends' commitSplineSheet take. Shared by Revolve Rail and Patch Network.

/** B-spline basis functions of degree `p` that are non-zero at `t`: { first, values }. */
export function basis(knots, p, t) {
    const n = knots.length - p - 1;
    let k = p;
    if (t >= knots[n]) k = n - 1;
    else while (k < n - 1 && t >= knots[k + 1]) k++;
    const N = [1], left = [], right = [];
    for (let j = 1; j <= p; j++) {
        left[j] = t - knots[k + 1 - j];
        right[j] = knots[k + j] - t;
        let saved = 0;
        for (let r = 0; r < j; r++) {
            const den = right[r + 1] + left[j - r], tmp = den ? N[r] / den : 0;
            N[r] = saved + right[r + 1] * tmp;
            saved = left[j - r] * tmp;
        }
        N[j] = saved;
    }
    return { first: k - p, values: N };
}

function solve(A, B) {
    const n = A.length, m = B[0].length, M = A.map((r, i) => [...r, ...B[i]]);
    for (let c = 0; c < n; c++) {
        let piv = c;
        for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
        [M[c], M[piv]] = [M[piv], M[c]];
        if (Math.abs(M[c][c]) < 1e-14) throw new Error('the points cannot be fitted (two share a place)');
        for (let r = 0; r < n; r++) if (r !== c && M[r][c]) { const f = M[r][c] / M[c][c]; for (let k = c; k < n + m; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r.slice(n).map(x => x / M[i][i]));
}

/** Knots (averaged) and basis matrix to interpolate at parameters `ts` with degree min(3, n-1). */
export function interpSetup(ts, degree = 3) {
    const n = ts.length, p = Math.min(degree, n - 1);
    if (p < 1) throw new Error('at least two points are needed');
    const knots = Array(p + 1).fill(ts[0]);
    for (let j = 1; j < n - p; j++) { let s = 0; for (let i = j; i < j + p; i++) s += ts[i]; knots.push(s / p); }
    knots.push(...Array(p + 1).fill(ts[n - 1]));
    const A = ts.map(t => { const row = Array(n).fill(0), b = basis(knots, p, t); b.values.forEach((v, i) => { row[b.first + i] = v; }); return row; });
    return { p, knots, A };
}

/** Parameters 0..1 by chord length for `pts` ([x, y, z]). */
export function chordParams(pts) {
    const d = [0];
    for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(...pts[i].map((v, k) => v - pts[i - 1][k])));
    const L = d.at(-1) || 1;
    return d.map(x => x / L);
}

/** A curve { p, knots, poles } through `pts` at parameters `ts` (chord length when left out). */
export function fitCurve(pts, ts = chordParams(pts), degree = 3) {
    const S = interpSetup(ts, degree);
    return { p: S.p, knots: S.knots, poles: solve(S.A, pts) };
}

/** Point of curve `c` (fitCurve) at `t`. */
export function curveAt(c, t) {
    const b = basis(c.knots, c.p, t), out = Array(c.poles[0].length).fill(0);
    b.values.forEach((w, i) => { const q = c.poles[b.first + i]; for (let k = 0; k < out.length; k++) out[k] += w * q[k]; });
    return out;
}

/** `n` points evenly by length along the polyline `pts`. */
export function resample(pts, n) {
    const t = chordParams(pts), out = [];
    let k = 0;
    for (let i = 0; i < n; i++) {
        const s = i / (n - 1);
        while (k < pts.length - 2 && t[k + 1] < s) k++;
        const f = t[k + 1] > t[k] ? (s - t[k]) / (t[k + 1] - t[k]) : 0;
        out.push(pts[k].map((v, j) => v + (pts[k + 1][j] - v) * Math.min(1, Math.max(0, f))));
    }
    return out;
}

/**
 * A sheet through the grid `Q[i][j]` ([x, y, z]) at parameters `us` (rows) and `vs` (columns):
 * { du, dv, uKnots, vKnots, poles[i][j] }.
 */
export function fitGrid(Q, us, vs, degree = 3) {
    const U = interpSetup(us, degree), V = interpSetup(vs, degree);
    const R = Q.map(row => solve(V.A, row));
    const poles = Q.map(() => Array(vs.length));
    for (let j = 0; j < vs.length; j++) { const col = solve(U.A, R.map(r => r[j])); for (let i = 0; i < us.length; i++) poles[i][j] = col[i]; }
    return { du: U.p, dv: V.p, uKnots: U.knots, vKnots: V.knots, poles };
}

/** Point of sheet `S` (fitGrid) at (u, v). */
export function sheetAt(S, u, v) {
    const bu = basis(S.uKnots, S.du, u), bv = basis(S.vKnots, S.dv, v), out = [0, 0, 0];
    bu.values.forEach((a, i) => bv.values.forEach((b, j) => { const q = S.poles[bu.first + i][bv.first + j]; for (let k = 0; k < 3; k++) out[k] += a * b * q[k]; }));
    return out;
}

/** The flat numbers of a non-rational sheet, as commitSplineSheet takes them. */
export const sheetData = S => [S.du, S.dv, S.poles.length, S.poles[0].length, S.uKnots.length, S.vKnots.length, ...S.uKnots, ...S.vKnots, ...S.poles.flat(2)];
