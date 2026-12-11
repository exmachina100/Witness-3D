// Measure Continuity between two surfaces along the edge where they touch (manual: "Select two
// adjacent, touching surface edges"). Pure: it reads the surface frames both kernels give for
// points along an edge (edgeFaces / w3d_edge_faces: the point, Su, Sv, Suu, Suv, Svv and the
// normal's sign) and gives, for each sample, the gap (G0), the angle between the normals (G1) and
// the difference in curvature across the edge (G2, percent of the larger).

import { ANALYSIS_TOLERANCES } from './alignSurface.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = norm(a); return l > 1e-15 ? mul(a, 1 / l) : [0, 0, 0]; };

export const CONTINUITY_LEVELS = ['G0', 'G1', 'G2'];
/** Below this curvature (1/mm) on both sides the seam is flat: G2 holds with nothing to compare. */
export const FLAT = 1e-6;

/** The unit normal of frame `f` (edgeFaces layout), with the face's sign. */
export const frameNormal = f => mul(unit(cross(f.su, f.sv)), f.sign || 1);

/** The normal curvature of frame `f`'s surface along direction `e` (in its tangent plane), about normal `n`. */
export function curvatureAlong(f, n, e) {
    const E = dot(f.su, f.su), F = dot(f.su, f.sv), G = dot(f.sv, f.sv), det = E * G - F * F;
    if (Math.abs(det) < 1e-18) return 0;
    const p = dot(e, f.su), q = dot(e, f.sv);
    const a = (p * G - q * F) / det, b = (q * E - p * F) / det;
    const first = E * a * a + 2 * F * a * b + G * b * b;
    if (first < 1e-18) return 0;
    return (dot(f.suu, n) * a * a + 2 * dot(f.suv, n) * a * b + dot(f.svv, n) * b * b) / first;
}

/**
 * The seam between two faces, from their frames at the same points along the edge and the edge's
 * direction at each (`tangents`). Each sample: { at, normal, gap, angle, bend, flat }, where bend is
 * null when the surfaces do not share a tangent plane there (curvature is then not compared).
 */
export function seamSamples(framesA, framesB, tangents) {
    return framesA.map((fa, i) => {
        const fb = framesB[i], t = unit(tangents[i]);
        const na = frameNormal(fa);
        let nb = frameNormal(fb);
        // Sheets may face opposite ways: compare the planes, not the sides.
        const flip = dot(na, nb) < 0 ? -1 : 1;
        nb = mul(nb, flip);
        const angle = Math.acos(Math.min(1, Math.max(-1, dot(na, nb)))) * 180 / Math.PI;
        const gap = norm(sub(fa.at, fb.at));
        // Across the edge, in each surface's own tangent plane.
        const ea = unit(cross(na, t)), eb = unit(cross(nb, t));
        const ka = curvatureAlong(fa, na, ea), kb = curvatureAlong(fb, nb, eb);
        const big = Math.max(Math.abs(ka), Math.abs(kb)), flat = big < FLAT;
        const bend = flat ? 0 : Math.abs(ka - kb) / big * 100;
        return { at: fa.at, normal: na, gap, angle, bend, ka, kb, flat };
    });
}

/**
 * How sample `s` does at `level` ('G0' | 'G1' | 'G2'): 'ok' (it holds), 'flat' (G2 holds because
 * both sides are flat there), 'near' (it fails, the level below holds) or 'fail'.
 */
export function sampleState(s, level, tol = ANALYSIS_TOLERANCES) {
    const g0 = s.gap <= tol.g0, g1 = g0 && s.angle <= tol.g1, g2 = g1 && s.bend <= tol.g2;
    if (level === 'G0') return g0 ? 'ok' : 'fail';
    if (level === 'G1') return g1 ? 'ok' : g0 ? 'near' : 'fail';
    return g2 ? (s.flat ? 'flat' : 'ok') : g1 ? 'near' : 'fail';
}

/** The whole seam at `level`: the worst gap, angle and bend, where each is, the level reached and whether `level` holds. */
export function seamResult(samples, level, tol = ANALYSIS_TOLERANCES) {
    const worst = key => samples.reduce((m, s, i) => s[key] > samples[m][key] ? i : m, 0);
    const at = { gap: worst('gap'), angle: worst('angle'), bend: worst('bend') };
    const gap = samples[at.gap].gap, angle = samples[at.angle].angle, bend = samples[at.bend].bend;
    const reached = gap > tol.g0 ? null : angle > tol.g1 ? 'G0' : bend > tol.g2 ? 'G1' : 'G2';
    const rank = g => g === null ? -1 : CONTINUITY_LEVELS.indexOf(g);
    return { gap, angle, bend, at, reached, ok: rank(reached) >= rank(level) };
}

/** The value a comb tooth shows for `level`, before its scale: mm, degrees or percent. */
export const levelValue = (s, level) => level === 'G0' ? s.gap : level === 'G1' ? s.angle : s.bend;

/** `n` points spread along the polyline `flat` ([x, y, z, ...]) by length, each with the direction there. */
export function alongEdge(flat, n = 12) {
    const pts = [];
    for (let i = 0; i + 2 < flat.length; i += 3) pts.push([flat[i], flat[i + 1], flat[i + 2]]);
    if (pts.length < 2) return [];
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + norm(sub(pts[i], pts[i - 1])));
    const total = cum[cum.length - 1];
    if (total < 1e-12) return [];
    const out = [];
    let k = 1;
    for (let j = 0; j < n; j++) {
        // Just inside both ends: a corner belongs to the next edge too.
        const d = total * (0.04 + 0.92 * (n === 1 ? 0.5 : j / (n - 1)));
        while (k < pts.length - 1 && cum[k] < d) k++;
        const span = cum[k] - cum[k - 1] || 1, f = (d - cum[k - 1]) / span;
        const dir = sub(pts[k], pts[k - 1]);
        out.push({ at: [0, 1, 2].map(x => pts[k - 1][x] + dir[x] * f), tangent: unit(dir) });
    }
    return out;
}
