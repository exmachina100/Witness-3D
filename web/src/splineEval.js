// Fast B-spline sheets in JavaScript, for live editing (no kernel call per frame).
//
// While control points are dragged, a B-spline face can be drawn straight from its points: the
// kernel is only asked once the drag ends. A spline here is the layout readEdgeFaces gives
// (alignSurface.js): { du, dv, uk, vk, poles, rational }, knots flat with their repeats, poles
// rows u slowest. Rational sheets are not handled (their weights are not reported), and the
// callers fall back to the kernel for them.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = len(a); return l > 1e-15 ? mul(a, 1 / l) : [0, 0, 0]; };

/** The knot span of `x` for degree `p` on flat knots `U` with `n` + 1 points (The NURBS Book A2.1). */
export function findSpan(n, p, x, U) {
    if (x >= U[n + 1]) return n;
    if (x <= U[p]) return p;
    let lo = p, hi = n + 1, mid = (lo + hi) >> 1;
    while (x < U[mid] || x >= U[mid + 1]) {
        if (x < U[mid]) hi = mid; else lo = mid;
        mid = (lo + hi) >> 1;
    }
    return mid;
}

/** The p + 1 non-zero basis functions at `x` in span `i`, and their derivatives up to `k` (A2.3): ders[d][j]. */
export function basisDerivs(i, x, p, U, k) {
    const ndu = Array.from({ length: p + 1 }, () => new Array(p + 1).fill(0));
    const left = new Array(p + 1).fill(0), right = new Array(p + 1).fill(0);
    ndu[0][0] = 1;
    for (let j = 1; j <= p; j++) {
        left[j] = x - U[i + 1 - j];
        right[j] = U[i + j] - x;
        let saved = 0;
        for (let r = 0; r < j; r++) {
            ndu[j][r] = right[r + 1] + left[j - r];
            const t = ndu[j][r] ? ndu[r][j - 1] / ndu[j][r] : 0;
            ndu[r][j] = saved + right[r + 1] * t;
            saved = left[j - r] * t;
        }
        ndu[j][j] = saved;
    }
    const ders = Array.from({ length: k + 1 }, () => new Array(p + 1).fill(0));
    for (let j = 0; j <= p; j++) ders[0][j] = ndu[j][p];
    const a = [new Array(p + 1).fill(0), new Array(p + 1).fill(0)];
    for (let r = 0; r <= p; r++) {
        let s1 = 0, s2 = 1;
        a[0][0] = 1;
        for (let q = 1; q <= k; q++) {
            let d = 0;
            const rk = r - q, pk = p - q;
            if (r >= q) {
                a[s2][0] = ndu[pk + 1][rk] ? a[s1][0] / ndu[pk + 1][rk] : 0;
                d = a[s2][0] * ndu[rk][pk];
            }
            const j1 = rk >= -1 ? 1 : -rk, j2 = r - 1 <= pk ? q - 1 : p - r;
            for (let j = j1; j <= j2; j++) {
                a[s2][j] = ndu[pk + 1][rk + j] ? (a[s1][j] - a[s1][j - 1]) / ndu[pk + 1][rk + j] : 0;
                d += a[s2][j] * ndu[rk + j][pk];
            }
            if (r <= pk) {
                a[s2][q] = ndu[pk + 1][r] ? -a[s1][q - 1] / ndu[pk + 1][r] : 0;
                d += a[s2][q] * ndu[r][pk];
            }
            ders[q][r] = d;
            [s1, s2] = [s2, s1];
        }
    }
    let f = p;
    for (let q = 1; q <= k; q++) { for (let j = 0; j <= p; j++) ders[q][j] *= f; f *= p - q; }
    return ders;
}

/** The parameter range of `spline`: [u0, u1, v0, v1]. */
export function domain({ du, dv, uk, vk }) {
    return [uk[du], uk[uk.length - 1 - du], vk[dv], vk[vk.length - 1 - dv]];
}

/**
 * The sheet at (u, v) with its derivatives up to order `k` (0 to 2): S[a][b] is d^(a+b)S / du^a dv^b.
 */
export function surfaceDerivs(spline, u, v, k = 1) {
    const { du, dv, uk, vk, poles } = spline;
    const nu = poles.length - 1, nv = poles[0].length - 1;
    const su = findSpan(nu, du, u, uk), sv = findSpan(nv, dv, v, vk);
    const Nu = basisDerivs(su, u, du, uk, Math.min(k, du)), Nv = basisDerivs(sv, v, dv, vk, Math.min(k, dv));
    const S = Array.from({ length: k + 1 }, () => Array.from({ length: k + 1 }, () => [0, 0, 0]));
    for (let a = 0; a <= Math.min(k, du); a++) {
        const temp = [];
        for (let s = 0; s <= dv; s++) {
            let t = [0, 0, 0];
            for (let r = 0; r <= du; r++) { const w = Nu[a][r]; if (w) t = add(t, mul(poles[su - du + r][sv - dv + s], w)); }
            temp.push(t);
        }
        for (let b = 0; a + b <= k && b <= Math.min(k, dv); b++) {
            let t = [0, 0, 0];
            for (let s = 0; s <= dv; s++) { const w = Nv[b][s]; if (w) t = add(t, mul(temp[s], w)); }
            S[a][b] = t;
        }
    }
    return S;
}

/** The point at (u, v). */
export const surfacePoint = (spline, u, v) => surfaceDerivs(spline, u, v, 0)[0][0];

/** The unit normal at (u, v) (Su × Sv). */
export function surfaceNormal(spline, u, v) {
    const S = surfaceDerivs(spline, u, v, 1);
    return unit(cross(S[1][0], S[0][1]));
}

/**
 * The normal curvature at (u, v) in the tangent direction `dir` (any 3-vector, projected onto the
 * tangent plane), signed by Su × Sv; with its point and normal.
 */
export function normalCurvatureAt(spline, u, v, dir) {
    const S = surfaceDerivs(spline, u, v, 2);
    const Su = S[1][0], Sv = S[0][1], n = unit(cross(Su, Sv));
    const E = dot(Su, Su), F = dot(Su, Sv), G = dot(Sv, Sv);
    const L = dot(S[2][0], n), M = dot(S[1][1], n), N = dot(S[0][2], n);
    // dir = a Su + b Sv in the tangent plane.
    const det = E * G - F * F;
    if (Math.abs(det) < 1e-24) return { at: S[0][0], normal: n, k: 0 };
    const ru = dot(dir, Su), rv = dot(dir, Sv);
    const a = (G * ru - F * rv) / det, b = (E * rv - F * ru) / det;
    const I = E * a * a + 2 * F * a * b + G * b * b;
    return { at: S[0][0], normal: n, k: I > 1e-24 ? (L * a * a + 2 * M * a * b + N * b * b) / I : 0 };
}

/** `spline` with `moves` ([[pole, [dx, dy, dz]]], poles numbered row by row, u slowest) applied; a new spline. */
export function movedSpline(spline, moves) {
    const nv = spline.poles[0].length;
    const poles = spline.poles.map(r => r.map(q => [...q]));
    for (const [n, by] of moves) {
        const row = poles[Math.floor(n / nv)], q = row?.[n % nv];
        if (q) { q[0] += by[0]; q[1] += by[1]; q[2] += by[2]; }
    }
    return { ...spline, poles };
}

/** Parameters across [a, b] in `n` steps, with each inner knot of `knots` in it added so creases stay sharp. */
function steps(a, b, n, knots) {
    const out = [];
    for (let i = 0; i <= n; i++) out.push(a + (b - a) * i / n);
    for (const k of knots) if (k > a && k < b) out.push(k);
    return [...new Set(out)].sort((x, y) => x - y);
}

/**
 * Triangles for `spline` over its whole domain: { positions, indices, normals, grid: [nu, nv] }.
 * `n` is the number of steps each way (default by the number of points, 8 per span, at most 64).
 */
export function tessellate(spline, { nu = null, nv = null } = {}) {
    const [u0, u1, v0, v1] = domain(spline);
    const spans = (k, d) => new Set(k.slice(d, k.length - d)).size - 1;
    const us = steps(u0, u1, nu ?? Math.min(64, Math.max(8, 8 * spans(spline.uk, spline.du))), spline.uk);
    const vs = steps(v0, v1, nv ?? Math.min(64, Math.max(8, 8 * spans(spline.vk, spline.dv))), spline.vk);
    const positions = [], normals = [], indices = [];
    for (const u of us) for (const v of vs) {
        const S = surfaceDerivs(spline, u, v, 1);
        positions.push(...S[0][0]);
        normals.push(...unit(cross(S[1][0], S[0][1])));
    }
    const m = vs.length;
    for (let i = 1; i < us.length; i++) for (let j = 1; j < m; j++) {
        const a = (i - 1) * m + j - 1, b = i * m + j - 1, c = i * m + j, d = (i - 1) * m + j;
        indices.push(a, b, c, a, c, d);
    }
    return { positions, normals, indices, grid: [us.length, m], us, vs };
}

/**
 * The four sides of `spline` as polylines (flat [x, y, z, ...]), in the order u = u0, u = u1,
 * v = v0, v = v1, each `n` steps.
 */
export function boundaries(spline, n = 32) {
    const [u0, u1, v0, v1] = domain(spline);
    const iso = (fixU, c) => {
        const out = [];
        for (let i = 0; i <= n; i++) {
            const t = fixU ? v0 + (v1 - v0) * i / n : u0 + (u1 - u0) * i / n;
            out.push(...(fixU ? surfacePoint(spline, c, t) : surfacePoint(spline, t, c)));
        }
        return out;
    };
    return [iso(true, u0), iso(true, u1), iso(false, v0), iso(false, v1)];
}

/** The area of a triangle mesh, or of the triangles of one face when `faceIds` and `face` are given. */
export function meshArea(positions, indices, faceIds = null, face = null) {
    let area = 0;
    const P = i => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];
    for (let t = 0; t < indices.length / 3; t++) {
        if (faceIds && faceIds[t] !== face) continue;
        const a = P(indices[3 * t]), b = P(indices[3 * t + 1]), c = P(indices[3 * t + 2]);
        area += len(cross(sub(b, a), sub(c, a))) / 2;
    }
    return area;
}
