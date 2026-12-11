// A 2D sketch constraint solver (stage 1 of docs/proposals: parametric sketch). Pure; shared by
// both builds. A sketch is points {x, y}, circles {c: point, r} and constraints between them; the
// solver moves the points as little as it can until every constraint holds (damped least squares,
// Levenberg-Marquardt, with a numeric Jacobian). Lines and arcs are pairs and triples of points,
// so a constraint names points. Beyond Plasticity, which has no sketch constraints.

const EPS = 1e-7;

/**
 * The residuals of one constraint (all 0 when it holds). `P(i)` gives point i as [x, y]; `R(i)`
 * the radius of circle i; `value` is a driving dimension. Lines are [a, b] point indices.
 */
const KINDS = {
    coincident: (P, R, c) => { const a = P(c.a), b = P(c.b); return [a[0] - b[0], a[1] - b[1]]; },
    horizontal: (P, R, c) => [P(c.a)[1] - P(c.b)[1]],
    vertical: (P, R, c) => [P(c.a)[0] - P(c.b)[0]],
    fix: (P, R, c) => { const a = P(c.a); return [a[0] - c.at[0], a[1] - c.at[1]]; },
    // Dimensions.
    distance: (P, R, c) => { const a = P(c.a), b = P(c.b); return [Math.hypot(a[0] - b[0], a[1] - b[1]) - c.value]; },
    dx: (P, R, c) => [P(c.b)[0] - P(c.a)[0] - c.value],
    dy: (P, R, c) => [P(c.b)[1] - P(c.a)[1] - c.value],
    radius: (P, R, c) => [R(c.circle) - c.value],
    /** The angle from line l1 to line l2, in degrees, counter-clockwise. */
    angle: (P, R, c) => {
        const u = dir(P, c.l1), v = dir(P, c.l2), t = c.value * Math.PI / 180;
        const cross = u[0] * v[1] - u[1] * v[0], dot = u[0] * v[0] + u[1] * v[1];
        return [cross * Math.cos(t) - dot * Math.sin(t)];
    },
    // Relations between lines.
    parallel: (P, R, c) => { const u = dir(P, c.l1), v = dir(P, c.l2); return [u[0] * v[1] - u[1] * v[0]]; },
    perpendicular: (P, R, c) => { const u = dir(P, c.l1), v = dir(P, c.l2); return [u[0] * v[0] + u[1] * v[1]]; },
    equal: (P, R, c) => [len(P, c.l1) - len(P, c.l2)],
    /** Point p on the (endless) line l. */
    'point-on-line': (P, R, c) => { const a = P(c.l[0]), u = dir(P, c.l), p = P(c.p); return [(p[0] - a[0]) * u[1] - (p[1] - a[1]) * u[0]]; },
    midpoint: (P, R, c) => { const a = P(c.l[0]), b = P(c.l[1]), p = P(c.p); return [p[0] - (a[0] + b[0]) / 2, p[1] - (a[1] + b[1]) / 2]; },
    // Circles.
    'point-on-circle': (P, R, c) => { const o = P(c.center), p = P(c.p); return [Math.hypot(p[0] - o[0], p[1] - o[1]) - R(c.circle)]; },
    /** Line l touches circle `circle` (centre point `center`). */
    tangent: (P, R, c) => { const a = P(c.l[0]), u = dir(P, c.l), o = P(c.center); return [Math.abs((o[0] - a[0]) * u[1] - (o[1] - a[1]) * u[0]) - R(c.circle)]; },
    'equal-radius': (P, R, c) => [R(c.c1) - R(c.c2)],
};
export const CONSTRAINT_KINDS = Object.keys(KINDS);
export const DIMENSION_KINDS = ['distance', 'dx', 'dy', 'radius', 'angle'];

function dir(P, [i, j]) { const a = P(i), b = P(j), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }
function len(P, [i, j]) { const a = P(i), b = P(j); return Math.hypot(b[0] - a[0], b[1] - a[1]); }

function residuals(x, n, constraints) {
    const P = i => [x[2 * i], x[2 * i + 1]], R = i => x[2 * n + i];
    const out = [];
    for (const c of constraints) { const f = KINDS[c.kind]; if (!f) throw new Error(`unknown constraint ${c.kind}`); out.push(...f(P, R, c)); }
    return out;
}

function jacobian(x, n, constraints, r0) {
    const J = r0.map(() => new Float64Array(x.length));
    for (let k = 0; k < x.length; k++) {
        const h = EPS * Math.max(1, Math.abs(x[k])), keep = x[k];
        x[k] = keep + h;
        const r1 = residuals(x, n, constraints);
        x[k] = keep;
        for (let i = 0; i < r0.length; i++) J[i][k] = (r1[i] - r0[i]) / h;
    }
    return J;
}

/** Solve A y = b for a symmetric positive matrix (Gauss with pivoting); null when singular. */
function solveLinear(A, b) {
    const n = b.length, M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
        let p = c;
        for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
        if (Math.abs(M[p][c]) < 1e-14) return null;
        [M[c], M[p]] = [M[p], M[c]];
        for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    const y = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * y[k]; y[r] = s / M[r][r]; }
    return y;
}

/** The rank of J (rows = residuals), by elimination with a tolerance. */
function rankOf(J, cols) {
    const M = J.map(r => Array.from(r));
    let rank = 0;
    for (let c = 0; c < cols && rank < M.length; c++) {
        let p = rank;
        for (let r = rank + 1; r < M.length; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
        if (Math.abs(M[p][c]) < 1e-7) continue;
        [M[rank], M[p]] = [M[p], M[rank]];
        for (let r = rank + 1; r < M.length; r++) { const f = M[r][c] / M[rank][c]; if (f) for (let k = c; k < cols; k++) M[r][k] -= f * M[rank][k]; }
        rank++;
    }
    return rank;
}

/**
 * Solve a sketch. `sketch` = { points: [[x, y]], circles: [{ c: pointIndex, r }], constraints }.
 * Returns { ok, points, circles, error (largest residual), free (degrees of freedom left),
 * state: 'fixed' | 'free' | 'conflict', conflicts: [constraint index] }. The input is not changed.
 */
export function solveSketch(sketch, { tolerance = 1e-7, steps = 80 } = {}) {
    const n = sketch.points.length, circles = sketch.circles ?? [], constraints = sketch.constraints ?? [];
    const x = new Float64Array(2 * n + circles.length);
    sketch.points.forEach((p, i) => { x[2 * i] = p[0]; x[2 * i + 1] = p[1]; });
    circles.forEach((c, i) => { x[2 * n + i] = c.r; });
    const norm = r => r.reduce((s, v) => s + v * v, 0);
    let r = residuals(x, n, constraints), cost = norm(r), damp = 1e-3;
    for (let it = 0; it < steps && Math.sqrt(cost) > tolerance * 0.1; it++) {
        const J = jacobian(x, n, constraints, r), m = x.length;
        // Normal equations (JᵀJ + damp·I) d = −Jᵀr: the small step that lowers the residuals most.
        const A = Array.from({ length: m }, () => new Array(m).fill(0)), g = new Array(m).fill(0);
        for (let i = 0; i < r.length; i++) for (let a = 0; a < m; a++) {
            const ja = J[i][a];
            if (!ja) continue;
            g[a] -= ja * r[i];
            for (let b = a; b < m; b++) A[a][b] += ja * J[i][b];
        }
        for (let a = 0; a < m; a++) for (let b = 0; b < a; b++) A[a][b] = A[b][a];
        let moved = false;
        for (let tries = 0; tries < 12 && !moved; tries++) {
            const d = solveLinear(A.map((row, a) => row.map((v, b) => v + (a === b ? damp * (1 + A[a][a]) : 0))), g);
            if (d) {
                const y = x.map((v, k) => v + d[k]), r1 = residuals(y, n, constraints), c1 = norm(r1);
                if (c1 < cost) { x.set(y); r = r1; cost = c1; damp = Math.max(1e-9, damp / 4); moved = true; break; }
            }
            damp *= 8;
        }
        if (!moved) break;
    }
    const error = r.reduce((m, v) => Math.max(m, Math.abs(v)), 0), ok = error <= tolerance * Math.max(1, scaleOf(sketch));
    const J = r.length ? jacobian(x, n, constraints, r) : [];
    const free = x.length - (J.length ? rankOf(J, x.length) : 0);
    // The constraints that still miss are the ones in conflict (with each other or with a dimension).
    const conflicts = [];
    if (!ok) { let k = 0; constraints.forEach((c, i) => { const cnt = KINDS[c.kind]((j => [x[2 * j], x[2 * j + 1]]), j => x[2 * n + j], c).length; if (r.slice(k, k + cnt).some(v => Math.abs(v) > tolerance * 10)) conflicts.push(i); k += cnt; }); }
    return {
        ok, error, free, conflicts, state: !ok ? 'conflict' : free > 0 ? 'free' : 'fixed',
        points: sketch.points.map((_, i) => [x[2 * i], x[2 * i + 1]]),
        circles: circles.map((c, i) => ({ ...c, r: x[2 * n + i] })),
    };
}
const scaleOf = s => Math.max(1, ...s.points.flat().map(Math.abs));

/** A sketch with dimension `index` set to `value` (a new object; the points start where they are). */
export function withDimension(sketch, index, value) {
    return { ...sketch, constraints: sketch.constraints.map((c, i) => i === index ? { ...c, value } : c) };
}
