// Plasticity's Square: a four-sided B-spline surface on boundary curves and edges, with its Degree
// and Spans chosen. Four sides meeting end to end fill as a Coons patch (each side exact in the
// blend, the corners counted once); two sides that don't touch loft straight between them; two or
// three chained end to end without closing sweep (sweepSurface). The
// patch is then fitted to a clamped B-spline of the chosen degree and spans by least squares over a
// grid, with the boundary rows fitted first and held, so the sheet's sides follow the sides given;
// with Spans at 0 (auto) the spans double until every side is within the gap allowed.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lerp = (a, b, t) => add(mul(a, 1 - t), mul(b, t));

/** A polyline as a function of its length fraction 0..1; with `values` (one per point), those interpolated instead. */
export function byLength(points, values = points) {
    const L = [0];
    for (let i = 1; i < points.length; i++) L.push(L[i - 1] + dist(points[i], points[i - 1]));
    const total = L[L.length - 1];
    if (!(total > 1e-9)) throw new Error('a side has no length');
    const at = s => {
        const x = Math.min(Math.max(s, 0), 1) * total;
        let lo = 0, hi = L.length - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m] <= x) lo = m; else hi = m; }
        const span = L[hi] - L[lo];
        return lerp(values[lo], values[hi], span > 0 ? (x - L[lo]) / span : 0);
    };
    at.total = total;
    return at;
}

/**
 * The sides (polylines) put in order round the loop, each running on from the one before: the
 * first as given, then whichever side starts or ends where the last one stopped. `gap` is how far
 * apart ends may be and still meet.
 */
export function orderLoop(sides, gap) {
    const left = sides.map(copy);
    const loop = [left.shift()];
    while (left.length) {
        const end = loop[loop.length - 1].at(-1);
        let best = null;
        left.forEach((s, i) => {
            for (const flip of [false, true]) {
                const d = dist(flip ? s.at(-1) : s[0], end);
                if (!best || d < best.d) best = { d, i, flip };
            }
        });
        if (best.d > gap) throw new Error(`the sides don't meet end to end: a gap of ${best.d.toFixed(3)} mm`);
        const [s] = left.splice(best.i, 1);
        loop.push(best.flip ? reversed(s) : s);
    }
    const closing = dist(loop.at(-1).at(-1), loop[0][0]);
    if (closing > gap) throw new Error(`the sides don't close: a gap of ${closing.toFixed(3)} mm`);
    return loop;
}

/**
 * Two or three sides chained end to end that don't close (Square's sweep-like inputs), each
 * running on from the one before, or null when they don't chain so.
 */
export function openChain(sides, gap) {
    if (sides.length !== 2 && sides.length !== 3) return null;
    for (let first = 0; first < sides.length; first++) for (const flip of [false, true]) {
        const left = sides.filter((_, i) => i !== first).map(copy);
        const chain = [flip ? reversed(sides[first]) : copy(sides[first])];
        while (left.length) {
            const end = chain.at(-1).at(-1);
            const i = left.findIndex(s => dist(s[0], end) <= gap || dist(s.at(-1), end) <= gap);
            if (i < 0) break;
            const [s] = left.splice(i, 1);
            chain.push(dist(s[0], end) <= gap ? s : reversed(s));
        }
        if (!left.length && dist(chain.at(-1).at(-1), chain[0][0]) > gap) return chain;
    }
    return null;
}

/**
 * Square's sweep-like fill: two sides meeting at a corner sweep each along the other (a
 * translation surface); three in an open chain sweep the middle one along the outer two as rails,
 * its ends on them and its shape carried along, leaning from one rail's movement to the other's
 * across it. The side opposite the middle one (or both far sides of two) is left free.
 */
function sweepSurface(chain) {
    if (chain.length === 2) {
        const a = reversed(chain[0]), b = chain[1], A = byLength(a), B = byLength(b), corner = A(0);
        return {
            kind: 'sweep',
            at: (u, v) => sub(add(A(u), B(v)), corner),
            sides: [A, null, null, B], outs: [outOf(a), null, null, outOf(b)], bends: [bendOf(a), null, null, bendOf(b)],
        };
    }
    const l = reversed(chain[0]), m = chain[1], r = chain[2];
    const L = byLength(l), M = byLength(m), R = byLength(r), L0 = L(0), R0 = R(0);
    return {
        kind: 'sweep',
        at: (u, v) => add(M(u), add(mul(sub(L(v), L0), 1 - u), mul(sub(R(v), R0), u))),
        sides: [M, R, null, L], outs: [outOf(m), outOf(r), null, outOf(l)], bends: [bendOf(m), bendOf(r), null, bendOf(l)],
    };
}

/** What a side may carry per point besides its position: the way out of its face, and for G2 the face's normal and its curvature that way (as [k, 0, 0]). */
const EXTRAS = ['out', 'normal', 'kappa'];
/** A side's copy, keeping its extras. */
function copy(side) {
    const c = side.map(p => [...p]);
    for (const k of EXTRAS) if (side[k]) c[k] = side[k].map(d => [...d]);
    return c;
}
/**
 * A loft through three profiles or more, in order (Loft with body edges among its profiles): v runs
 * from the first profile to the last, reaching each at its share of the way (by the mean distance
 * between neighbours), a cubic Hermite across each stretch with Catmull-Rom slopes at the inner
 * profiles; at the first and last, an edge with its face's way out leaves along it (as far out as
 * the next profile is, times tension), else heads straight for the next profile.
 */
function loftSurface(sides, tension) {
    const [t0, t1] = ends(tension);
    const list = [sides[0]];
    for (const side of sides.slice(1)) {
        const a = list.at(-1);
        list.push(dist(a[0], side[0]) + dist(a.at(-1), side.at(-1)) > dist(a[0], side.at(-1)) + dist(a.at(-1), side[0]) ? reversed(side) : side);
    }
    const F = list.map(side => byLength(side)), n = F.length;
    const gaps = F.slice(1).map((f, k) => { let t = 0; for (let i = 0; i <= 8; i++) t += dist(f(i / 8), F[k](i / 8)); return t / 9; });
    if (gaps.some(g => !(g > 1e-9))) throw new Error('two profiles of the loft lie on each other');
    const total = gaps.reduce((a, b) => a + b, 0), vs = [0];
    for (const g of gaps) vs.push(vs.at(-1) + g / total);
    vs[n - 1] = 1;
    const oa = outOf(list[0]), oz = outOf(list[n - 1]);
    // dP/dv at profile k for parameter u.
    const slope = (k, u) => {
        if (k === 0) return oa ? mul(oa(u), gaps[0] * t0 / (vs[1] - vs[0])) : mul(sub(F[1](u), F[0](u)), 1 / (vs[1] - vs[0]));
        if (k === n - 1) return oz ? mul(oz(u), -gaps[n - 2] * t1 / (vs[n - 1] - vs[n - 2])) : mul(sub(F[n - 1](u), F[n - 2](u)), 1 / (vs[n - 1] - vs[n - 2]));
        return mul(sub(F[k + 1](u), F[k - 1](u)), 1 / (vs[k + 1] - vs[k - 1]));
    };
    const at = (u, v) => {
        let k = 0;
        while (k < n - 2 && v > vs[k + 1]) k++;
        const h = vs[k + 1] - vs[k], t = Math.min(Math.max((v - vs[k]) / h, 0), 1);
        return hermite(t, F[k](u), F[k + 1](u), mul(slope(k, u), h), mul(slope(k + 1, u), h));
    };
    const inner = F.slice(1, -1).map((f, i) => ({ v: vs[i + 1], f }));
    return { at, sides: [F[0], null, F[n - 1], null], outs: [oa, null, oz, null], bends: [bendOf(list[0]), null, bendOf(list[n - 1]), null], inner };
}

/** How far the surface strays from the inner profiles of a loft, at the v each is reached. */
function innerGap(surface, inner = [], n = 64) {
    let most = 0;
    for (const { v, f } of inner) for (let i = 0; i <= n; i++) most = Math.max(most, dist(surfaceAt(surface, i / n, v), f(i / n)));
    return most;
}

/** A side the other way round. */
function reversed(side) {
    const c = [...side].reverse();
    for (const k of EXTRAS) if (side[k]) c[k] = [...side[k]].reverse();
    return c;
}
/** A side cut in two at half its length, its extras cut with it. */
export function halves(side) {
    const at = byLength(side), half = at.total / 2;
    let run = 0, k = 1;
    for (; k < side.length - 1; k++) {
        const next = run + dist(side[k], side[k - 1]);
        if (next >= half) break;
        run = next;
    }
    // The cut lies on the piece from k - 1 to k, a fraction t along it.
    const piece = dist(side[k], side[k - 1]), t = piece > 0 ? (half - run) / piece : 0;
    const cut = values => lerp(values[k - 1], values[k], t);
    const a = [...side.slice(0, k).map(p => [...p]), cut(side)], b = [cut(side), ...side.slice(k).map(p => [...p])];
    for (const key of EXTRAS) if (side[key]) {
        const m = cut(side[key]);
        a[key] = [...side[key].slice(0, k).map(d => [...d]), m];
        b[key] = [m, ...side[key].slice(k).map(d => [...d])];
    }
    return [a, b];
}

/** For G2: the face's unit normal and normal curvature across the side at s, or null without them. */
const bendOf = side => {
    if (!side.out || !side.normal || !side.kappa) return null;
    const n = byLength(side, side.normal), k = byLength(side, side.kappa);
    return s => { const v = n(s), l = Math.hypot(...v); return { n: l > 0 ? mul(v, 1 / l) : v, k: k(s)[0] }; };
};
/** The way out of a side's face at its length fraction s, as a unit vector, or null for a curve. */
const outOf = side => {
    if (!side.out) return null;
    const f = byLength(side, side.out);
    return s => { const d = f(s), l = Math.hypot(...d); return l > 0 ? mul(d, 1 / l) : d; };
};

/** A tension for the first and last profile: one number for both, or [first, last] (Loft's per-edge Tension). */
const ends = tension => Array.isArray(tension) ? [tension[0] ?? 1, tension.at(-1) ?? 1] : [tension, tension];

/**
 * The surface the sides describe, as a function of (u, v) in 0..1. `tension` is one number, or for
 * a loft (two sides, or `loft`) [first, last]: each end's own.
 */
export function boundarySurface(sides, gap, tension = 1, loft = false) {
    if (loft && sides.length >= 3) return loftSurface(sides, tension);
    const [t0, t1] = ends(tension);
    // Two or three sides chained without closing: sweep-like, not a loft or a three-sided fill.
    const chain = loft ? null : openChain(sides, gap);
    if (chain) return sweepSurface(chain);
    if (sides.length === 2) {
        // A loft: the second side runs the same way as the first.
        let [a, b] = sides;
        if (dist(a[0], b[0]) + dist(a.at(-1), b.at(-1)) > dist(a[0], b.at(-1)) + dist(a.at(-1), b[0])) b = reversed(b);
        // The second side keeps its own tension, however it was turned.
        const A = byLength(a), B = byLength(b), oa = outOf(a), ob = outOf(b);
        const sides2 = [A, null, B, null], outs = [oa, null, ob, null], bends = [bendOf(a), null, bendOf(b), null];
        if (!oa && !ob) return { at: (u, v) => lerp(A(u), B(u), v), sides: sides2, outs, bends };
        // Leaving each edge side along its face, as far out as the sides are apart (times tension).
        const at = (u, v) => {
            const pa = A(u), pb = B(u), chord = sub(pb, pa), reach = Math.hypot(...chord);
            return hermite(v, pa, pb, oa ? mul(oa(u), reach * t0) : chord, ob ? mul(ob(u), -reach * t1) : chord);
        };
        return { at, sides: sides2, outs, bends };
    }
    if (sides.length !== 4 && sides.length !== 3) throw new Error('select three or four sides meeting end to end, or two to loft between');
    // Three sides: the longest is split at its middle into two, making four with a straight corner there.
    let loop = orderLoop(sides, gap);
    if (loop.length === 3) {
        const longest = loop.reduce((best, side, i) => byLength(side).total > byLength(loop[best]).total ? i : best, 0);
        loop = loop.flatMap((side, i) => i === longest ? halves(side) : [side]);
    }
    const [s0, s1, s2, s3] = loop;
    // Bottom runs along u, right along v, top and left are the loop's last two sides turned round.
    const r2 = reversed(s2), r3 = reversed(s3);
    const bottom = byLength(s0), right = byLength(s1), top = byLength(r2), leftSide = byLength(r3);
    const outs = [outOf(s0), outOf(s1), outOf(r2), outOf(r3)], all = [bottom, right, top, leftSide];
    const bends = [bendOf(s0), bendOf(s1), bendOf(r2), bendOf(r3)];
    const P00 = bottom(0), P10 = bottom(1), P01 = top(0), P11 = top(1);
    if (!outs.some(Boolean)) {
        const at = (u, v) => {
            const ruledV = lerp(bottom(u), top(u), v), ruledU = lerp(leftSide(v), right(v), u);
            const corners = lerp(lerp(P00, P10, u), lerp(P01, P11, u), v);
            return sub(add(ruledV, ruledU), corners);
        };
        return { at, sides: all, outs, bends };
    }
    // With faces to carry on: a Hermite-blended Coons patch. Across each side the patch leaves along
    // the face's way out (or, for a curve side, as its neighbours do at its ends), as fast as the
    // neighbouring sides do at the corners, nudged at the corners to agree with those sides.
    const e = 1e-4, d = (f, x) => x < 0.5 ? mul(sub(f(x + e), f(x)), 1 / e) : mul(sub(f(x), f(x - e)), 1 / e);
    const dL0 = d(leftSide, 0), dL1 = d(leftSide, 1), dR0 = d(right, 0), dR1 = d(right, 1);
    const dB0 = d(bottom, 0), dB1 = d(bottom, 1), dT0 = d(top, 0), dT1 = d(top, 1);
    const len = v => Math.hypot(...v);
    // The cross derivative along a side: from its face (sign: +1 leaving into the sheet in the
    // parameter's direction, -1 against it), or straight between the corner derivatives.
    const across = (out, sign, c0, c1) => {
        if (!out) return t => lerp(c0, c1, t);
        const m0 = len(c0) * t0, m1 = len(c1) * t0;
        const fix0 = sub(c0, mul(out(0), sign * m0)), fix1 = sub(c1, mul(out(1), sign * m1));
        return t => add(mul(out(t), sign * ((1 - t) * m0 + t * m1)), lerp(fix0, fix1, t));
    };
    const Dv0 = across(outs[0], 1, dL0, dR0), Dv1 = across(outs[2], -1, dL1, dR1);
    const Du0 = across(outs[3], 1, dB0, dT0), Du1 = across(outs[1], -1, dB1, dT1);
    const RV = (u, v) => hermite(v, bottom(u), top(u), Dv0(u), Dv1(u));
    const RU = (u, v) => hermite(u, leftSide(v), right(v), Du0(v), Du1(v));
    const dRU = (u, v) => d(t => RU(u, t), v);
    const at = (u, v) => {
        const T = hermite(v, RU(u, 0), RU(u, 1), dRU(u, 0), dRU(u, 1));
        return sub(add(RV(u, v), RU(u, v)), T);
    };
    return { at, sides: all, outs, bends };
}

/** The cubic Hermite curve from `a` to `b` leaving with derivative `da` and arriving with `db`, at t. */
function hermite(t, a, b, da, db) {
    const t2 = t * t, t3 = t2 * t;
    return add(add(mul(a, 2 * t3 - 3 * t2 + 1), mul(b, 3 * t2 - 2 * t3)), add(mul(da, t3 - 2 * t2 + t), mul(db, t3 - t2)));
}

/** A clamped uniform knot vector of `spans` spans for degree `p`, over 0..1. */
const knots = (spans, p) => [...Array(p + 1).fill(0), ...Array.from({ length: spans - 1 }, (_, i) => (i + 1) / spans), ...Array(p + 1).fill(1)];

/** The degree-`p` basis functions of `t` at `x`, all of them (zeros included). */
export function basisRow(t, p, x) {
    const n = t.length - p - 1;
    x = Math.min(Math.max(x, 0), 1);
    let s = p;
    while (s < n - 1 && x >= t[s + 1]) s++;
    const N = [1], left = [], right = [];
    for (let j = 1; j <= p; j++) {
        left[j] = x - t[s + 1 - j];
        right[j] = t[s + j] - x;
        let saved = 0;
        for (let r = 0; r < j; r++) {
            const tmp = N[r] / (right[r + 1] + left[j - r]);
            N[r] = saved + right[r + 1] * tmp;
            saved = left[j - r] * tmp;
        }
        N[j] = saved;
    }
    const row = new Array(n).fill(0);
    for (let j = 0; j <= p; j++) row[s - p + j] = N[j];
    return row;
}

/** Least squares for the poles of rows `B` (samples × poles) against values `Q` (samples × k), poles in `fixed` (index → value) held. */
function fit(B, Q, fixed = new Map()) {
    const n = B[0].length, free = [...Array(n).keys()].filter(i => !fixed.has(i)), at = new Map(free.map((i, j) => [i, j]));
    const k = Q[0].length, A = free.map(() => new Array(free.length).fill(0)), R = free.map(() => new Array(k).fill(0));
    B.forEach((row, s) => {
        const q = [...Q[s]];
        for (const [i, val] of fixed) if (row[i]) for (let c = 0; c < k; c++) q[c] -= row[i] * val[c];
        for (const i of free) {
            if (!row[i]) continue;
            const a = at.get(i);
            for (const j of free) if (row[j]) A[a][at.get(j)] += row[i] * row[j];
            for (let c = 0; c < k; c++) R[a][c] += row[i] * q[c];
        }
    });
    // Gaussian elimination with partial pivoting.
    const m = free.length, M = A.map((r, i) => [...r, ...R[i]]);
    for (let c = 0; c < m; c++) {
        let piv = c;
        for (let r = c + 1; r < m; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
        if (Math.abs(M[piv][c]) < 1e-14) throw new Error('too many spans for the sides: try fewer');
        [M[c], M[piv]] = [M[piv], M[c]];
        for (let r = 0; r < m; r++) {
            if (r === c || !M[r][c]) continue;
            const f = M[r][c] / M[c][c];
            for (let x = c; x < m + k; x++) M[r][x] -= f * M[c][x];
        }
    }
    const out = new Array(n);
    for (const [i, val] of fixed) out[i] = val;
    free.forEach((i, j) => { out[i] = M[j].slice(m).map(v => v / M[j][j]); });
    return out;
}

/** The largest distance between the sheet's sides and the sides given, sampled. */
function sideGap(surface, sides, n = 64) {
    const edges = [[u => [u, 0]], [v => [1, v]], [u => [u, 1]], [v => [0, v]]];
    let most = 0;
    sides.forEach((side, k) => {
        if (!side) return;
        for (let i = 0; i <= n; i++) {
            const [u, v] = edges[k][0](i / n);
            most = Math.max(most, dist(surfaceAt(surface, u, v), side(i / n)));
        }
    });
    return most;
}

/** A point of the fitted surface at (u, v) in 0..1. */
export function surfaceAt({ degree, uKnots, vKnots, poles }, u, v) {
    const bu = basisRow(uKnots, degree[0], u), bv = basisRow(vKnots, degree[1], v), out = [0, 0, 0];
    bu.forEach((a, i) => { if (a) bv.forEach((b, j) => { if (b) { const P = poles[i][j]; out[0] += a * b * P[0]; out[1] += a * b * P[1]; out[2] += a * b * P[2]; } }); });
    return out;
}

/**
 * `sides` (polylines) split into four sides for a quad-sided fill (Plasticity's Patch option): the
 * loop is chained, then cut at its four sharpest corners, each side keeping its corner points. With
 * four sides already, they are only put in order. Each turn is measured over a window of points, so
 * sampled curves do not read as corners.
 */
/**
 * How many corners the closed loop of `sides` has: joints between sides (in loop order) where the
 * way on turns by more than `angle` radians. Four or fewer means it can be one quad-sided sheet.
 */
export function loopCorners(sides, gap, angle = 10 * Math.PI / 180) {
    const loop = orderLoop(sides, gap);
    let n = 0;
    loop.forEach((s, i) => {
        const t = loop[(i + 1) % loop.length];
        const a = sub(s[s.length - 1], s[Math.max(0, s.length - 2)]), b = sub(t[Math.min(1, t.length - 1)], t[0]);
        const la = Math.hypot(...a), lb = Math.hypot(...b);
        if (la > 1e-12 && lb > 1e-12 && Math.acos(Math.min(1, Math.max(-1, dot(a, b) / (la * lb)))) > angle) n++;
    });
    return n;
}

export function quadSides(sides, gap) {
    const loop = orderLoop(sides, gap);
    if (loop.length === 4) return loop;
    const pts = [];
    for (const s of loop) for (const p of s) if (!pts.length || dist(pts[pts.length - 1], p) > 1e-9) pts.push(p);
    if (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) <= Math.max(gap, 1e-9)) pts.pop();
    // A polyline sampled at its corners only: points added along each segment, so the corner
    // window below has points to measure the turn over.
    // Long straight runs (a closed polyline's segments) get points along them too, so a side can
    // be cut in their middle when the loop has fewer than four corners.
    if (pts.length >= 3) {
        const perimeter = pts.reduce((t, p, i) => t + dist(p, pts[(i + 1) % pts.length]), 0), step = perimeter / 96, dense = [];
        pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], k = Math.max(1, Math.ceil(dist(p, q) / step)); for (let j = 0; j < k; j++) dense.push(p.map((x, m) => x + (q[m] - x) * j / k)); });
        pts.splice(0, pts.length, ...dense);
    }
    const n = pts.length;
    if (n < 12) throw new Error('that loop has too few points to split into four sides');
    const w = Math.max(2, Math.round(n / 48)), at = i => pts[((i % n) + n) % n];
    const turn = i => {
        const a = sub(at(i), at(i - w)), b = sub(at(i + w), at(i));
        const la = Math.hypot(...a), lb = Math.hypot(...b);
        if (!(la > 1e-12 && lb > 1e-12)) return 0;
        return Math.acos(Math.min(1, Math.max(-1, dot(a, b) / (la * lb))));
    };
    // The four sharpest corners, each well away from the ones already taken.
    const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => turn(j) - turn(i));
    const apart = Math.max(w + 1, Math.floor(n / 8)), corners = [];
    for (const i of order) {
        if (corners.length === 4) break;
        // Only real corners (a turn of 15° or more): a smooth loop such as a circle has none.
        if (turn(i) < 15 * Math.PI / 180) break;
        if (corners.every(j => { const d = Math.abs(i - j); return Math.min(d, n - d) >= apart })) corners.push(i);
    }
    // Fewer than four corners (a circle, an ellipse, a D shape): the longest stretches between the
    // corners there are are halved until there are four, so the sides come out even.
    if (!corners.length) corners.push(0);
    corners.sort((a, b) => a - b);
    const along = [0];
    for (let i = 1; i <= n; i++) along.push(along[i - 1] + dist(at(i - 1), at(i)));
    const len = (a, b) => { const d = along[n]; let l = along[b % n] - along[a % n]; if (b % n <= a % n) l += d; return l; };
    while (corners.length < 4) {
        let k = 0, best = -1;
        corners.forEach((c, j) => { const l = len(c, corners[(j + 1) % corners.length]); if (l > best) { best = l; k = j; } });
        const start = corners[k], half = best / 2;
        let i = start;
        while (len(start, i + 1) < half && (i + 1) % n !== corners[(k + 1) % corners.length]) i++;
        corners.splice(k + 1, 0, (i + 1) % n);
        corners.sort((a, b) => a - b);
    }
    return corners.map((start, k) => {
        const end = corners[(k + 1) % 4];
        const out = [];
        for (let i = start; ; i++) { out.push(at(i)); if (((i % n) + n) % n === ((end % n) + n) % n) break; }
        return out;
    });
}

/**
 * Plasticity's Square on `sides` (polylines, [x, y, z] points): { degree, uKnots, vKnots, poles,
 * spans, gap (largest miss along the sides, mm) }. `degree` 1 to 7; `spans` [u, v], or 0 for auto;
 * `tolerance` the side gap auto spans aim for and the gap the sides' ends may have. `continuity`
 * is 'FREE' (one span each way unless set: near the sides, not on them), 'G0', 'G1' or 'G2'.
 * `flatness` 0 to 1 pulls the inner control points (those the sides and continuity leave free)
 * toward the plane of the boundary, 1 onto it.
 */
export function square(sides, { degree = 3, spans = 0, tolerance = 0.01, continuity = 'G0', angle = 0.5, tension = 1, flatness = 0, boundary = 'natural', weight = 1, loft = false } = {}) {
    if (!BOUNDARY.includes(boundary)) throw new Error('the boundary is Natural, Normal, Next or Adjacent');
    if (!(weight > 0 && weight <= 1)) throw new Error('the weight runs from above 0 to 1');
    if (!(degree >= 1 && degree <= 7)) throw new Error('the degree runs from 1 to 7');
    const curved = continuity === 'G2', tangent = continuity === 'G1' || curved;
    if (tangent && degree < 2) throw new Error(`${continuity} needs degree 2 or more`);
    if (curved && degree < 3) throw new Error('G2 needs degree 3 or more');
    // Control points each way that G1 (two rows from each side) or G2 (three) needs.
    const rows = curved ? 6 : tangent ? 4 : 2;
    const size = Math.max(...sides.flat().map(p => dist(p, sides[0][0])));
    const shape = boundarySurface(sides, Math.max(tolerance, 1e-3 * size), tension, loft);
    const make = (su, sv) => {
        const uk = knots(su, degree), vk = knots(sv, degree), nu = su + degree, nv = sv + degree;
        const mu = 4 * su + degree + 1, mv = 4 * sv + degree + 1;
        const us = Array.from({ length: mu }, (_, i) => i / (mu - 1)), vs = Array.from({ length: mv }, (_, j) => j / (mv - 1));
        const Bu = us.map(u => basisRow(uk, degree, u)), Bv = vs.map(v => basisRow(vk, degree, v));
        const G = us.map(u => vs.map(v => shape.at(u, v)));
        // The four boundary rows first, from the sides alone, corners held by the first two.
        const ends = (row, B) => new Map([[0, row[0]], [B[0].length - 1, row[row.length - 1]]]);
        const rowV0 = fit(Bu, G.map(r => r[0]), ends(G.map(r => r[0]), Bu)), rowV1 = fit(Bu, G.map(r => r[mv - 1]), ends(G.map(r => r[mv - 1]), Bu));
        const colU0 = fit(Bv, G[0], new Map([[0, rowV0[0]], [nv - 1, rowV1[0]]])), colU1 = fit(Bv, G[mu - 1], new Map([[0, rowV0[nu - 1]], [nv - 1, rowV1[nu - 1]]]));
        // Then each grid row along v, its ends held to the boundary columns, then along u.
        const C = G.map(row => fit(Bv, row, new Map([[0, row[0]], [nv - 1, row[mv - 1]]])));
        const poles = Array.from({ length: nu }, () => new Array(nv));
        for (let j = 0; j < nv; j++) {
            const held = new Map([[0, colU0[j]], [nu - 1, colU1[j]]]);
            if (j === 0) rowV0.forEach((P, i) => held.set(i, P));
            if (j === nv - 1) rowV1.forEach((P, i) => held.set(i, P));
            const column = fit(Bu, C.map(r => r[j]), held);
            for (let i = 0; i < nu; i++) poles[i][j] = column[i];
        }
        // A loft's open ends (no side there) leave their end columns free to follow too.
        const open = shape.sides.map(x => !x);
        if (tangent) tangentRows(poles, uk, vk, degree, shape.outs, open);
        if (curved) curvatureRows(poles, uk, vk, degree, shape.bends, open);
        if (flatness > 0) flatten(poles, Math.min(1, flatness), rowsU / 2, rowsV / 2);
        const out = { degree: [degree, degree], uKnots: uk, vKnots: vk, poles, spans: [su, sv], kind: shape.kind ?? (sides.length === 2 ? 'loft' : 'fill') };
        out.gap = Math.max(sideGap(out, shape.sides), innerGap(out, shape.inner));
        out.turn = tangent ? sideTurn(out, shape.outs) : 0;
        out.bend = curved ? sideBend(out, shape.bends) : 0;
        return out;
    };
    // Only a direction with held edge sides at its ends needs them: u for the right and left sides.
    const rowsU = shape.outs[1] || shape.outs[3] ? rows : 2, rowsV = shape.outs[0] || shape.outs[2] ? rows : 2;
    // Free: the sides only guide the sheet (corners held), one span each way unless set, for a
    // clean surface with few control points rather than one on the sides.
    if (continuity === 'Free' || continuity === 'FREE') spans = spans || 1;
    // Boundary and Weight act on the chosen fit: the isocurves' flow at free sides, then the loosening.
    const finish = out => {
        if (boundary === 'natural' && weight === 1) return out;
        const held = shape.outs.map(Boolean);
        if (boundary !== 'natural') crossFlow(out.poles, boundary, held);
        if (weight < 1) loosen(out.poles, 1 - weight, held.map(h => h ? (curved ? 3 : 2) : 0));
        out.gap = Math.max(sideGap(out, shape.sides), innerGap(out, shape.inner));
        out.turn = tangent ? sideTurn(out, shape.outs) : 0;
        out.bend = curved ? sideBend(out, shape.bends) : 0;
        return out;
    };
    if (spans) {
        const [su, sv] = Array.isArray(spans) ? spans : [spans, spans];
        if (su + degree < rowsU || sv + degree < rowsV) throw new Error(`${continuity} needs more spans: at least ${rows} control points across the edge sides`);
        return finish(make(su, sv));
    }
    let out;
    for (let s = Math.max(1, Math.max(rowsU, rowsV) - degree); s <= 64; s *= 2) {
        out = make(s, s);
        if (out.gap <= tolerance && out.turn <= angle && out.bend <= bendTolerance(shape.bends)) break;
    }
    return finish(out);
}

/** Square's boundary conditions, as Plasticity names them. */
export const BOUNDARY = ['natural', 'normal', 'next', 'adjacent'];

/**
 * The flow of the isocurves leaving each side that no face holds (G1/G2 sides keep their faces'):
 * Normal turns the second row of poles to leave square to the side; Next does so only where the
 * side is nearly flat (within 1% of its length of a plane); Adjacent leans it from the one
 * neighbouring side's direction to the other's along the side. Each pole keeps its reach; poles
 * that two sides move take the average. Sides in order bottom (v = 0), right, top, left.
 */
function crossFlow(poles, mode, held) {
    const nu = poles.length, nv = poles[0].length;
    if (nu < 3 || nv < 3) return;
    // Per side: the side's poles in order and the next row in, as [i, j] index pairs.
    const sides = [
        { side: Array.from({ length: nu }, (_, i) => [i, 0]), next: Array.from({ length: nu }, (_, i) => [i, 1]) },
        { side: Array.from({ length: nv }, (_, j) => [nu - 1, j]), next: Array.from({ length: nv }, (_, j) => [nu - 2, j]) },
        { side: Array.from({ length: nu }, (_, i) => [i, nv - 1]), next: Array.from({ length: nu }, (_, i) => [i, nv - 2]) },
        { side: Array.from({ length: nv }, (_, j) => [0, j]), next: Array.from({ length: nv }, (_, j) => [1, j]) },
    ];
    const P = ([i, j]) => poles[i][j];
    const moves = new Map();
    sides.forEach(({ side, next }, s) => {
        if (held[s]) return;
        const B = side.map(P), m = B.length;
        if (mode === 'next' && !nearlyFlat(B)) return;
        // The neighbouring sides' directions at this side's ends, away from it.
        const a0 = sub(P(next[0]), B[0]), a1 = sub(P(next[m - 1]), B[m - 1]);
        for (let j = 1; j < m - 1; j++) {
            const d = sub(P(next[j]), B[j]), reach = Math.hypot(...d);
            if (reach < 1e-12) continue;
            let dir;
            if (mode === 'adjacent') {
                const f = j / (m - 1), l0 = Math.hypot(...a0) || 1, l1 = Math.hypot(...a1) || 1;
                dir = add(mul(a0, (1 - f) / l0), mul(a1, f / l1));
            } else {
                const t = sub(B[j + 1], B[j - 1]), tt = dot(t, t);
                dir = tt > 1e-18 ? sub(d, mul(t, dot(d, t) / tt)) : d;
            }
            const l = Math.hypot(...dir);
            if (l < 1e-12) continue;
            const at = add(B[j], mul(dir, reach / l)), [i2, j2] = next[j], k = `${i2},${j2}`;
            const mv = moves.get(k) ?? { i: i2, j: j2, sum: [0, 0, 0], n: 0 };
            mv.sum = add(mv.sum, at); mv.n++;
            moves.set(k, mv);
        }
    });
    for (const { i, j, sum, n } of moves.values()) poles[i][j] = mul(sum, 1 / n);
}

/** Whether points lie within 1% of their extent of one plane (Newell's normal through their middle). */
export function nearlyFlat(pts) {
    const c = [0, 1, 2].map(k => pts.reduce((a, p) => a + p[k], 0) / pts.length);
    const n = [0, 0, 0];
    pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length];
        n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]);
    });
    const size = Math.max(...pts.map(p => Math.hypot(...sub(p, pts[0])))) || 1, len = Math.hypot(...n);
    // A straight side lies in many planes: flat.
    if (len < 1e-9 * size * size) return true;
    return pts.every(p => Math.abs(dot(sub(p, c), n)) / len <= 0.01 * size);
}

/**
 * Weight below 1 loosens the sides: every pole but the corners is drawn a fraction `f` of the way
 * toward the mean of its neighbours (along the side for a side's poles), a few rounds, for a fairer
 * sheet that follows the sides less closely. The rows a face holds (`keep` per side, rows in from
 * it) stay as they are.
 */
function loosen(poles, f, keep) {
    const nu = poles.length, nv = poles[0].length;
    const fixed = (i, j) => (j < keep[0]) || (i > nu - 1 - keep[1]) || (j > nv - 1 - keep[2]) || (i < keep[3]);
    for (let round = 0; round < 8; round++) {
        const next = poles.map(r => r.map(p => [...p]));
        for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
            const corner = (i === 0 || i === nu - 1) && (j === 0 || j === nv - 1);
            if (corner || fixed(i, j)) continue;
            const onU = i === 0 || i === nu - 1, onV = j === 0 || j === nv - 1;
            const near = [];
            if (!onU || onV) { if (i > 0) near.push(poles[i - 1][j]); if (i < nu - 1) near.push(poles[i + 1][j]); }
            if (!onV || onU) { if (j > 0) near.push(poles[i][j - 1]); if (j < nv - 1) near.push(poles[i][j + 1]); }
            if (onU && onV) continue;
            const mean = [0, 1, 2].map(k => near.reduce((a, q) => a + q[k], 0) / near.length);
            next[i][j] = poles[i][j].map((x, k) => x + f * (mean[k] - x));
        }
        for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) poles[i][j] = next[i][j];
    }
}

/**
 * Flatness: the poles `ku` rows in from the u ends and `kv` in from the v ends and beyond move a
 * fraction `f` of the way to the boundary ring's mean plane (Newell's normal through its centre).
 */
function flatten(poles, f, ku, kv) {
    const nu = poles.length, nv = poles[0].length;
    const ring = [...poles.map(r => r[0]), ...poles[nu - 1].slice(1), ...poles.map(r => r[nv - 1]).reverse().slice(1), ...poles[0].slice(1, -1).reverse()];
    const c = [0, 1, 2].map(k => ring.reduce((a, p) => a + p[k], 0) / ring.length);
    const n = [0, 0, 0];
    ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length];
        n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]);
    });
    const len = Math.hypot(...n);
    if (len < 1e-12) return;
    const u = n.map(x => x / len);
    for (let i = ku; i <= nu - 1 - ku; i++) {
        for (let j = kv; j <= nv - 1 - kv; j++) {
            const p = poles[i][j], h = (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1] + (p[2] - c[2]) * u[2];
            poles[i][j] = p.map((x, k) => x - f * h * u[k]);
        }
    }
}

/** Greville abscissae of knots `t`, degree `p`. */
const greville = (t, p) => Array.from({ length: t.length - p - 1 }, (_, i) => t.slice(i + 1, i + p + 1).reduce((a, b) => a + b, 0) / p);

/**
 * G1 to the faces along edge sides: the second row of poles in from each such side is turned to
 * leave the side along the face's way out (the face's tangent plane, carried on past the edge),
 * keeping its reach. A pole that two sides both move (next to a corner) takes the average.
 */
function tangentRows(poles, uk, vk, p, outs, open = []) {
    const nu = poles.length, nv = poles[0].length, gu = greville(uk, p), gv = greville(vk, p);
    const moves = new Map();
    const propose = (i, j, from, d) => {
        const reach = dist(poles[i][j], from);
        const at = add(from, mul(d, reach));
        const k = `${i},${j}`, m = moves.get(k) ?? { i, j, sum: [0, 0, 0], n: 0 };
        m.sum = add(m.sum, at); m.n++;
        moves.set(k, m);
    };
    // Bottom (v = 0) and top (v = 1) run along u; right (u = 1) and left (u = 0) along v.
    const [i0, i1, j0, j1] = [open[3] ? 0 : 1, open[1] ? nu : nu - 1, open[0] ? 0 : 1, open[2] ? nv : nv - 1];
    if (outs[0]) for (let i = i0; i < i1; i++) propose(i, 1, poles[i][0], outs[0](gu[i]));
    if (outs[2]) for (let i = i0; i < i1; i++) propose(i, nv - 2, poles[i][nv - 1], outs[2](gu[i]));
    if (outs[1]) for (let j = j0; j < j1; j++) propose(nu - 2, j, poles[nu - 1][j], outs[1](gv[j]));
    if (outs[3]) for (let j = j0; j < j1; j++) propose(1, j, poles[0][j], outs[3](gv[j]));
    for (const { i, j, sum, n } of moves.values()) poles[i][j] = mul(sum, 1 / n);
}

/**
 * G2 to the faces along edge sides (after {@link tangentRows}): the third row of poles in from each
 * such side is moved square to the face, only, so the sheet bends across the side as the face does
 * (its normal curvature that way). At the side, the second derivative across is
 * p(p-1) / ((t[p+1] - t[2]) (t[p+2] - t[2])) · (P2 - P1) along the normal once P1 - P0 lies in the
 * tangent plane, and the curvature is that over the first derivative's length squared,
 * p (P1 - P0) / (t[p+1] - t[1]). Poles that two sides move take the average.
 */
function curvatureRows(poles, uk, vk, p, bends, open = []) {
    const nu = poles.length, nv = poles[0].length, gu = greville(uk, p), gv = greville(vk, p);
    const flipKnots = t => t.map(x => 1 - x).reverse();
    const moves = new Map();
    const propose = (P0, P1, P2, i, j, t, bend) => {
        const { n, k } = bend;
        const d1 = p / (t[p + 1] - t[1]), first = mul(sub(P1, P0), d1);
        const want = k * (first[0] ** 2 + first[1] ** 2 + first[2] ** 2) * (t[p + 1] - t[2]) * (t[p + 2] - t[2]) / (p * (p - 1));
        const off = sub(P2, P1), now = off[0] * n[0] + off[1] * n[1] + off[2] * n[2];
        const at = add(P2, mul(n, want - now));
        const key = `${i},${j}`, m = moves.get(key) ?? { i, j, sum: [0, 0, 0], n: 0 };
        m.sum = add(m.sum, at); m.n++;
        moves.set(key, m);
    };
    const rv = flipKnots(vk), ru = flipKnots(uk);
    const [i0, i1, j0, j1] = [open[3] ? 0 : 1, open[1] ? nu : nu - 1, open[0] ? 0 : 1, open[2] ? nv : nv - 1];
    if (bends[0]) for (let i = i0; i < i1; i++) propose(poles[i][0], poles[i][1], poles[i][2], i, 2, vk, bends[0](gu[i]));
    if (bends[2]) for (let i = i0; i < i1; i++) propose(poles[i][nv - 1], poles[i][nv - 2], poles[i][nv - 3], i, nv - 3, rv, bends[2](gu[i]));
    if (bends[1]) for (let j = j0; j < j1; j++) propose(poles[nu - 1][j], poles[nu - 2][j], poles[nu - 3][j], nu - 3, j, ru, bends[1](gv[j]));
    if (bends[3]) for (let j = j0; j < j1; j++) propose(poles[0][j], poles[1][j], poles[2][j], 2, j, uk, bends[3](gv[j]));
    for (const { i, j, sum, n } of moves.values()) poles[i][j] = mul(sum, 1 / n);
}

/** How far the sheet's curvature across a side may miss the face's: 1% of the largest, at least 1e-5 per mm. */
function bendTolerance(bends) {
    let most = 0;
    for (const b of bends) if (b) for (let i = 0; i <= 8; i++) most = Math.max(most, Math.abs(b(i / 8).k));
    return Math.max(1e-5, 0.01 * most);
}

/** The largest difference (per mm) between the sheet's normal curvature across an edge side and its face's. */
function sideBend(surface, bends, n = 32) {
    const e = 1e-4;
    const sides = [[s => [s, 0], [0, 1]], [s => [1, s], [-1, 0]], [s => [s, 1], [0, -1]], [s => [0, s], [1, 0]]];
    let most = 0;
    sides.forEach(([uv, inward], k) => {
        if (!bends[k]) return;
        for (let i = 1; i < n; i++) {
            const s = i / n, [u, v] = uv(s), { n: N, k: want } = bends[k](s);
            const [f0, f1, f2, f3] = [0, 1, 2, 3].map(h => surfaceAt(surface, u + h * e * inward[0], v + h * e * inward[1]));
            // Second-order one-sided differences into the sheet: first and second derivatives across.
            const d1 = [0, 1, 2].map(c => (-3 * f0[c] + 4 * f1[c] - f2[c]) / (2 * e));
            const d2 = [0, 1, 2].map(c => (2 * f0[c] - 5 * f1[c] + 4 * f2[c] - f3[c]) / (e * e));
            const l2 = d1[0] ** 2 + d1[1] ** 2 + d1[2] ** 2;
            if (l2 < 1e-18) continue;
            most = Math.max(most, Math.abs((d2[0] * N[0] + d2[1] * N[1] + d2[2] * N[2]) / l2 - want));
        }
    });
    return most;
}

/** Square's Analysis tolerances, as Align Surface's: gap (mm), angle (degrees), curvature difference (1/mm). */
export const SQUARE_TOLERANCES = { g0: 0.01, g1: 0.5, g2: 0.001 };

/**
 * Square's Analysis: how the fitted `surface` meets its `sides` (as square() takes them, edge sides
 * carrying their faces' directions and curvature), whatever continuity it was fitted for. The worst
 * gap to the sides, the worst angle out of an edge side's face (null with no edge sides) and the
 * worst normal-curvature difference across one (null when no side knows its face's curvature), each
 * against `tol`.
 */
export function squareAnalysis(surface, sides, tol = SQUARE_TOLERANCES) {
    const size = Math.max(...sides.flat().map(p => dist(p, sides[0][0])));
    const shape = boundarySurface(sides, Math.max(1e-3, 1e-3 * size));
    const gap = sideGap(surface, shape.sides);
    const turn = shape.outs.some(Boolean) ? sideTurn(surface, shape.outs) : null;
    const bend = shape.bends.some(Boolean) ? sideBend(surface, shape.bends) : null;
    const ok = (v, t) => v === null ? null : v <= t;
    return { gap, turn, bend, ok: { g0: gap <= tol.g0, g1: ok(turn, tol.g1), g2: ok(bend, tol.g2) } };
}

/** The largest angle in degrees by which the sheet leaves an edge side out of the face's tangent plane. */
function sideTurn(surface, outs, n = 48) {
    const e = 1e-4;
    const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    // For each side: where along it, the parameters there, and which way is across into the sheet.
    const sides = [
        [s => [s, 0], [0, 1], [1, 0]], [s => [1, s], [-1, 0], [0, 1]],
        [s => [s, 1], [0, -1], [1, 0]], [s => [0, s], [1, 0], [0, 1]],
    ];
    let most = 0;
    sides.forEach(([uv, inward, along], k) => {
        if (!outs[k]) return;
        for (let i = 1; i < n; i++) {
            const s = i / n, [u, v] = uv(s), P = surfaceAt(surface, u, v);
            const A = surfaceAt(surface, u + e * along[0], v + e * along[1]);
            const I = surfaceAt(surface, u + e * inward[0], v + e * inward[1]);
            const T = sub(A, P), X = sub(I, P), d = outs[k](s);
            const N = cross3(T, d), ln = Math.hypot(...N), lx = Math.hypot(...X);
            if (ln < 1e-14 || lx < 1e-14) continue;
            most = Math.max(most, Math.asin(Math.min(1, Math.abs(N[0] * X[0] + N[1] * X[1] + N[2] * X[2]) / (ln * lx))) * 180 / Math.PI);
        }
    });
    return most;
}

/**
 * A closed loop given as one side (a closed polyline or spline) cut at its corners (a turn of
 * `angle` or more between neighbouring points), or null when it has four corners or fewer:
 * xNURBS' Quad sided cuts those itself (quadSides), more go round a centre as patches.
 */
export function splitClosedAtCorners(side, gap, angle = 25 * Math.PI / 180) {
    if (side.length < 4 || dist(side[0], side[side.length - 1]) > Math.max(gap, 1e-9)) return null;
    const pts = side.slice(0, -1), n = pts.length, at = i => pts[((i % n) + n) % n];
    const corners = [];
    for (let i = 0; i < n; i++) {
        const a = sub(at(i), at(i - 1)), b = sub(at(i + 1), at(i));
        const la = Math.hypot(...a), lb = Math.hypot(...b);
        if (la > 1e-12 && lb > 1e-12 && Math.acos(Math.min(1, Math.max(-1, dot(a, b) / (la * lb)))) >= angle) corners.push(i);
    }
    if (corners.length <= 4) return null;
    return corners.map((start, k) => {
        const end = corners[(k + 1) % corners.length], out = [];
        for (let i = start; ; i++) { out.push(at(i)); if (((i % n) + n) % n === end) break; }
        return out;
    });
}

/**
 * xNURBS bridges small gaps between the sides it is given (its manual: it "can bridge gaps even
 * with bad inputs"). Each side end with another side's end within `limit` but further than
 * `gap` meets it at their middle: the move fades out along the side, so the rest stays where it
 * was. Returns the sides and the widest gap bridged (0 when none). How Plasticity bridges is not
 * documented; this is our own reading (inferred).
 */
export function bridgeGaps(sides, gap, limit) {
    const out = sides.map(copy);
    const ends = [];
    out.forEach((s, i) => { ends.push({ i, at: 0 }, { i, at: s.length - 1 }); });
    const point = e => out[e.i][e.at];
    const taken = new Set();
    let widest = 0;
    const pairs = [];
    for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) {
        if (ends[a].i === ends[b].i) continue;
        pairs.push({ a, b, d: dist(point(ends[a]), point(ends[b])) });
    }
    pairs.sort((x, y) => x.d - y.d);
    const moves = [];
    for (const { a, b, d } of pairs) {
        if (taken.has(a) || taken.has(b) || d > limit) continue;
        taken.add(a); taken.add(b);
        if (d <= gap) continue;
        const mid = point(ends[a]).map((x, k) => (x + point(ends[b])[k]) / 2);
        moves.push([ends[a], mid], [ends[b], mid]);
        widest = Math.max(widest, d);
    }
    for (const [e, mid] of moves) {
        const s = out[e.i], n = s.length, delta = sub(mid, s[e.at]);
        // Faded linearly along the whole side by arc length, so a straight side stays straight
        // and a curved one is only sheared a little.
        const along = [0];
        for (let k = 1; k < n; k++) along.push(along[k - 1] + dist(s[k - 1], s[k]));
        const total = along[n - 1] || 1;
        for (let k = 0; k < n; k++) {
            const w = e.at === 0 ? 1 - along[k] / total : along[k] / total;
            s[k] = s[k].map((x, m) => x + delta[m] * w);
        }
    }
    return { sides: out, widest };
}
