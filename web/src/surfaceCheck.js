// LABS Surface Check (AI roadmap stage B): one face measured from a grid of points on it.
//   - curvature zones: the share of the face that is flat, convex, concave, saddle or bent one way
//     only, and its tightest radius;
//   - highlight smoothness: how evenly the normal turns along the grid's lines (a crease or flat
//     spot in a reflection shows as a jump in the turn per step), and how often that turn rate
//     swings up and down (ripples);
//   - inflections: how often the bend changes sign along the grid's lines;
//   - deviation: how far the face stands from a reference body's facets.
// Everything is finite differences on the grid, so both builds give the same numbers.
import { gridInflections, fitGrid } from './classAFit.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);

/** Target: the normal's turn per step may change this much (degrees) from one step to the next. */
export const HIGHLIGHT_JUMP = 1;
/** Curvatures below this (1/mm, a 10 m radius) count as flat. */
export const FLAT_CURVATURE = 1e-4;
export const ZONES = ['flat', 'convex', 'concave', 'saddle', 'single'];

/** Principal curvatures and the unit normal at interior node (a, b) of grid Q, or null where it has no area. */
export function nodeCurvature(Q, a, b) {
    const p = Q[a][b];
    const su = mul(sub(Q[a + 1][b], Q[a - 1][b]), 0.5), sv = mul(sub(Q[a][b + 1], Q[a][b - 1]), 0.5);
    const suu = sub(add(Q[a + 1][b], Q[a - 1][b]), mul(p, 2)), svv = sub(add(Q[a][b + 1], Q[a][b - 1]), mul(p, 2));
    const suv = mul(sub(add(Q[a + 1][b + 1], Q[a - 1][b - 1]), add(Q[a + 1][b - 1], Q[a - 1][b + 1])), 0.25);
    const N = cross(su, sv), m = len(N);
    if (!(m > 1e-15)) return null;
    const n = mul(N, 1 / m);
    const E = dot(su, su), F = dot(su, sv), G = dot(sv, sv), det = E * G - F * F;
    if (!(det > 1e-24)) return null;
    const L = dot(suu, n), M = dot(suv, n), Nn = dot(svv, n);
    const K = (L * Nn - M * M) / det, H = (E * Nn - 2 * F * M + G * L) / (2 * det);
    const d = Math.sqrt(Math.max(0, H * H - K));
    return { n, k1: H + d, k2: H - d, K, H };
}

/** The zone a node with principal curvatures k1 >= k2 falls in. */
export function zoneOf(k1, k2, flat = FLAT_CURVATURE) {
    const a = Math.abs(k1) >= flat, b = Math.abs(k2) >= flat;
    if (!a && !b) return 'flat';
    if (a && b) return k1 * k2 < 0 ? 'saddle' : k1 > 0 ? 'convex' : 'concave';
    return 'single';
}

/**
 * Grid `Q` (rows of [x, y, z], at least 5 each way) measured: zones (% of the interior nodes),
 * min_radius (mm, null when flat), highlight { worst (degrees), ripples }, inflections.
 * Convex and concave are told apart by the grid's own normal (su × sv).
 */
export function surfaceMetrics(Q, { flat = FLAT_CURVATURE } = {}) {
    const m = Q.length, n = Q[0]?.length ?? 0;
    if (m < 5 || n < 5) throw new Error('the grid needs 5 points or more each way');
    const count = Object.fromEntries(ZONES.map(z => [z, 0]));
    const normals = Array.from({ length: m }, () => new Array(n).fill(null));
    let total = 0, kmax = 0;
    for (let a = 1; a < m - 1; a++) for (let b = 1; b < n - 1; b++) {
        const c = nodeCurvature(Q, a, b);
        if (!c) continue;
        normals[a][b] = c.n;
        count[zoneOf(c.k1, c.k2, flat)]++; total++;
        kmax = Math.max(kmax, Math.abs(c.k1), Math.abs(c.k2));
    }
    if (!total) throw new Error('that face has no area to measure');
    const zones = Object.fromEntries(ZONES.map(z => [z, Math.round(1000 * count[z] / total) / 10]));
    // Highlights: along every interior row and column, how evenly the normal turns. A reflection
    // slides smoothly where the turn from one step to the next changes little; a jump in it is a
    // crease or flat spot, and a turn rate that swings up and down is a ripple.
    let worst = 0, ripples = 0;
    const deg = (u, v) => Math.acos(Math.min(1, Math.max(-1, dot(u, v)))) * 180 / Math.PI;
    const line = ns => {
        const v = ns.filter(Boolean), turn = [];
        for (let i = 1; i < v.length; i++) turn.push(deg(v[i - 1], v[i]));
        let last = 0;
        for (let i = 1; i < turn.length; i++) {
            const d = turn[i] - turn[i - 1];
            worst = Math.max(worst, Math.abs(d));
            const sgn = Math.abs(d) < 0.05 ? 0 : Math.sign(d);
            if (sgn && last && sgn !== last) ripples++;
            if (sgn) last = sgn;
        }
    };
    for (let a = 1; a < m - 1; a++) line(normals[a].slice(1, n - 1));
    for (let b = 1; b < n - 1; b++) line(normals.slice(1, m - 1).map(r => r[b]));
    return {
        zones, min_radius: kmax >= flat ? 1 / kmax : null,
        highlight: { worst, ripples, ok: worst <= HIGHLIGHT_JUMP },
        inflections: gridInflections(Q, { flat }),
    };
}

/** The distance from point p to triangle (a, b, c). */
export function pointTriangle(p, a, b, c) {
    const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
    const d1 = dot(ab, ap), d2 = dot(ac, ap);
    if (d1 <= 0 && d2 <= 0) return len(ap);
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) return len(bp);
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) return len(sub(ap, mul(ab, d1 / (d1 - d3))));
    const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
    if (d6 >= 0 && d5 <= d6) return len(cp);
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) return len(sub(ap, mul(ac, d2 / (d2 - d6))));
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return len(sub(bp, mul(sub(c, b), w))); }
    const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
    return len(sub(ap, add(mul(ab, v), mul(ac, w))));
}

/**
 * How far `points` stand from a facet mesh (flat positions, triangle indices): { max, mean, at }
 * in mm, `at` the point furthest off. The facets stand a little off a curved reference themselves
 * (its mesh tolerance), so read small values on round references with that in mind.
 */
export function meshDeviation(points, positions, indices) {
    if (!indices?.length) throw new Error('the reference has no facets');
    const V = i => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];
    let max = 0, sum = 0, at = null;
    for (const p of points) {
        let best = Infinity;
        for (let t = 0; t < indices.length; t += 3) {
            const d = pointTriangle(p, V(indices[t]), V(indices[t + 1]), V(indices[t + 2]));
            if (d < best) best = d;
        }
        sum += best;
        if (best >= max) { max = best; at = p; }
    }
    return { max, mean: sum / points.length, at };
}

/**
 * Face `face` of `body` measured through the backend (faceUvn), against `reference` (a scene body
 * with positions and indices) when given. Returns surfaceMetrics plus deviation and `count`.
 */
export async function checkSurface(backend, { body, face }, { count = 41, reference = null, flat = FLAT_CURVATURE } = {}) {
    const { points } = await backend.faceUvn({ body, face, map: true, points: fitGrid(count) });
    const Q = Array.from({ length: count }, (_, a) => points.slice(a * count, (a + 1) * count));
    const r = surfaceMetrics(Q, { flat });
    const mesh = reference?.mesh ?? reference;
    return { ...r, count, deviation: mesh?.indices ? meshDeviation(points, mesh.positions, mesh.indices) : null };
}

/** One line for the result. */
export function surfaceSummary(r) {
    const z = ZONES.filter(k => r.zones[k] > 0).map(k => `${k.toUpperCase()} ${r.zones[k]}%`).join(' · ');
    return `${z} · MIN RADIUS ${r.min_radius === null ? '—' : r.min_radius.toFixed(2) + ' mm'} · HIGHLIGHT ${r.highlight.worst.toFixed(2)}° ${r.highlight.ok ? '✓' : '✗'} · RIPPLES ${r.highlight.ripples} · INFLECTIONS ${r.inflections}${r.deviation ? ` · OFF REFERENCE ${r.deviation.max.toFixed(4)} mm (MEAN ${r.deviation.mean.toFixed(4)})` : ''}`;
}
