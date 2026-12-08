// G1 detent while dragging control points (beyond Plasticity; inferred look and feel): when a
// sheet's side, as dragged, nearly meets a neighbour's side in G1 (the seam readout's angle within
// a degree and a half, the gap within the G0 tolerance), its second row of control points is
// turned into the neighbour's tangent plane so the seam holds G1 exactly; it lets go when the drag
// pulls the angle past three degrees. Pure: splines in (splineEval.js layout), moves out.

import { sideParams } from './seamReadout.js';
import { surfaceNormal, surfacePoint } from './splineEval.js';

export const DETENT = { catchAngle: 1.5, releaseAngle: 3, gap: 0.01 };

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
