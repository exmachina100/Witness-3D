// G1 detent while dragging control points (beyond Plasticity; inferred look and feel): when a
// sheet's side, as dragged, nearly meets a neighbour's side in G1 (the seam readout's angle within
// a degree and a half, the gap within the G0 tolerance), its second row of control points is
// turned into the neighbour's tangent plane so the seam holds G1 exactly; it lets go when the drag
// pulls the angle past three degrees. Pure: splines in (splineEval.js layout), moves out.
//
// G2 detent, one step on: with the seam in G1 (held by the detent or dragged there) and the
// curvature across it nearly the neighbour's (within 15 %), the third row of control points is
// moved along the sheet's normal so the curvature across the seam is the neighbour's; it lets go
// past 30 %. The third row does not touch the side or its tangent plane, so G1 stays as it was.

import { nearestOnSide, sideParams } from './seamReadout.js';
import { solve } from './seamSolver.js';
import { movedSpline, normalCurvatureAt, surfaceDerivs, surfaceNormal, surfacePoint } from './splineEval.js';

export const DETENT = { catchAngle: 1.5, releaseAngle: 3, gap: 0.01, catchBend: 15, releaseBend: 30 };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(...a);

/** Pole indices (a * nv + c) of side `k`'s row and the row next to it, along the side. */
export function sideRows(spline, k) {
    const nu = spline.poles.length, nv = spline.poles[0].length;
    if (k < 2) { const a0 = k ? nu - 1 : 0, a1 = k ? nu - 2 : 1; return Array.from({ length: nv }, (_, c) => [a0 * nv + c, a1 * nv + c]); }
    const c0 = k === 3 ? nv - 1 : 0, c1 = k === 3 ? nv - 2 : 1;
    return Array.from({ length: nu }, (_, a) => [a * nv + c0, a * nv + c1]);
}

/** The normal of `spline` at the point of its side `k` nearest `p`. */
function normalNear(spline, k, p) {
    const at = sideParams(spline, k);
    let bt = 0, bd = Infinity;
    for (let i = 0; i <= 64; i++) { const d = len(sub(surfacePoint(spline, ...at(i / 64)), p)); if (d < bd) { bd = d; bt = i / 64; } }
    return surfaceNormal(spline, ...at(bt));
}

/**
 * Moves ([n, by], by from the dragged spline's poles) that put side `ka` of `dragged` in G1 with
 * side `kb` of `other`: each pole of the next row turned into the other face's tangent plane at
 * the matching point, its distance from the side kept.
 */
export function g1Detent(dragged, ka, other, kb) {
    const nv = dragged.poles[0].length, pole = n => dragged.poles[Math.floor(n / nv)][n % nv];
    const out = [];
    for (const [n0, n1] of sideRows(dragged, ka)) {
        const p0 = pole(n0), p1 = pole(n1), d = sub(p1, p0), N = normalNear(other, kb, p0);
        const flat = sub(d, N.map(x => x * dot(d, N))), l = len(flat);
        if (l < 1e-12) continue;
        const want = p0.map((x, i) => x + flat[i] * (len(d) / l));
        out.push([n1, sub(want, p1)]);
    }
    return out;
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = len(a); return l > 1e-15 ? a.map(x => x / l) : [0, 0, 0]; };

/** Pole indices of the third row in from side `k`, along the side; empty with fewer than three rows. */
export function thirdRow(spline, k) {
    const nu = spline.poles.length, nv = spline.poles[0].length;
    if ((k < 2 ? nu : nv) < 3 || (k < 2 ? spline.du : spline.dv) < 2) return [];
    if (k < 2) { const a = k ? nu - 3 : 2; return Array.from({ length: nv }, (_, c) => a * nv + c); }
    const c = k === 3 ? nv - 3 : 2;
    return Array.from({ length: nu }, (_, a) => a * nv + c);
}

/**
 * Moves ([n, by]) that put side `ka` of `dragged` (already G1 with side `kb` of `other`) in G2 with
 * it: the third row moved along the sheet's normal at the side. The curvature across the side is
 * linear in those moves (the side, its tangent plane and its normal come from the first two rows),
 * so one least-squares solve over samples along the side does it. Empty when the sheet has no
 * third row to give.
 */
export function g2Detent(dragged, ka, other, kb) {
    const row = thirdRow(dragged, ka), n = row.length;
    if (!n) return [];
    const atA = sideParams(dragged, ka), atB = sideParams(other, kb), m = Math.max(3 * n, 12);
    const ts = Array.from({ length: m }, (_, i) => (i + 0.5) / m);
    // Each sample: where it is on the sheet, across the seam, and the neighbour's curvature there.
    const frames = ts.map(t => {
        const [u, v] = atA(t), S = surfaceDerivs(dragged, u, v, 1), na = unit(cross(S[1][0], S[0][1]));
        const across = unit(cross(na, ka < 2 ? S[0][1] : S[1][0]));
        const [ub, vb] = atB(nearestOnSide(other, kb, S[0][0])), nb = surfaceNormal(other, ub, vb);
        return { u, v, across, want: normalCurvatureAt(other, ub, vb, across).k * (dot(na, nb) < 0 ? -1 : 1) };
    });
    const bends = sp => frames.map(f => normalCurvatureAt(sp, f.u, f.v, f.across).k);
    const dirs = row.map((_, c) => surfaceNormal(dragged, ...atA(n > 1 ? c / (n - 1) : 0.5)));
    const k0 = bends(dragged);
    const J = row.map((p, c) => { const k1 = bends(movedSpline(dragged, [[p, dirs[c]]])); return k1.map((x, i) => x - k0[i]); });
    // Normal equations, lightly damped so a column no sample feels stays put.
    const A = row.map((_, a) => row.map((_, b) => J[a].reduce((t, x, i) => t + x * J[b][i], 0)));
    const scale = Math.max(...A.map((r, i) => r[i]), 1e-30);
    A.forEach((r, i) => { r[i] += 1e-9 * scale; });
    const rhs = row.map((_, a) => J[a].reduce((t, x, i) => t + x * (frames[i].want - k0[i]), 0));
    let d;
    try { d = solve(A, rhs.map(x => [x, 0, 0])).map(r => r[0]); } catch { return []; }
    if (d.some(x => !Number.isFinite(x))) return [];
    return row.map((p, c) => [p, dirs[c].map(x => x * d[c])]);
}
