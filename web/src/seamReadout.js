// Live seam readout (foundation F6): while a sheet is edited, how well its side meets the sheet
// beside it: the worst gap (mm), angle (degrees) and curvature difference across the seam
// (percent of the larger), each against the Analysis tolerances, and the G level all three reach.
// Pure: both sheets are B-spline layouts (splineEval.js), evaluated here with no kernel call, so
// it can run every frame of a drag.

import { ANALYSIS_TOLERANCES } from './alignSurface.js';
import { domain, normalCurvatureAt, surfaceDerivs, surfacePoint } from './splineEval.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = len(a); return l > 1e-15 ? mul(a, 1 / l) : [0, 0, 0]; };
const dist = (a, b) => len(sub(a, b));

/** Side `k` of `spline` (0: u = u0, 1: u = u1, 2: v = v0, 3: v = v1) as a map t in [0, 1] -> (u, v). */
export function sideParams(spline, k) {
    const [u0, u1, v0, v1] = domain(spline);
    return t => k < 2 ? [k ? u1 : u0, v0 + (v1 - v0) * t] : [u0 + (u1 - u0) * t, k === 3 ? v1 : v0];
}

const sample = (spline, k, n) => { const at = sideParams(spline, k); return Array.from({ length: n + 1 }, (_, i) => surfacePoint(spline, ...at(i / n))); };

/** The pair of sides of `a` and `b` that lie nearest each other: { ka, kb, gap } (mean distance). */
export function nearestSides(a, b) {
    let best = null;
    const bs = [0, 1, 2, 3].map(k => sample(b, k, 48));
    for (let ka = 0; ka < 4; ka++) {
        const pa = sample(a, ka, 8);
        for (let kb = 0; kb < 4; kb++) {
            const gap = pa.reduce((s, p) => s + Math.min(...bs[kb].map(q => dist(p, q))), 0) / pa.length;
            if (!best || gap < best.gap) best = { ka, kb, gap };
        }
    }
    return best;
}

/** The parameter t on side `k` of `spline` nearest `p`: dense samples, then a golden-section refine. */
export function nearestOnSide(spline, k, p, n = 96) {
    const at = sideParams(spline, k), d = t => dist(surfacePoint(spline, ...at(t)), p);
    let bt = 0, bd = Infinity;
    for (let i = 0; i <= n; i++) { const x = d(i / n); if (x < bd) { bd = x; bt = i / n; } }
    let lo = Math.max(0, bt - 1 / n), hi = Math.min(1, bt + 1 / n);
    const g = (Math.sqrt(5) - 1) / 2;
    for (let it = 0; it < 30; it++) {
        const x1 = hi - g * (hi - lo), x2 = lo + g * (hi - lo);
        if (d(x1) < d(x2)) hi = x2; else lo = x1;
    }
    return (lo + hi) / 2;
}

/**
 * How side `ka` of sheet `a` meets side `kb` of sheet `b` (both found by nearestSides when not
 * given), at `n` points along it. Returns { gap, angle, bend, at (the seam's middle), level ('G2',
 * 'G1', 'G0' or null: the highest whose tolerance all points meet), ok: { g0, g1, g2 } }.
 */
export function seamReadout(a, b, { ka = null, kb = null, n = 24, tol = ANALYSIS_TOLERANCES } = {}) {
    if (ka === null || kb === null) ({ ka, kb } = nearestSides(a, b));
    const atA = sideParams(a, ka), atB = sideParams(b, kb);
    let gap = 0, angle = 0, bend = 0, middle = null;
    for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const [ua, va] = atA(t), SA = surfaceDerivs(a, ua, va, 1);
        const p = SA[0][0], tb = nearestOnSide(b, kb, p), [ub, vb] = atB(tb);
        if (i === Math.floor(n / 2)) middle = p;
        const SB = surfaceDerivs(b, ub, vb, 1), q = SB[0][0];
        gap = Math.max(gap, dist(p, q));
        const na = unit(cross(SA[1][0], SA[0][1]));
        let nb = unit(cross(SB[1][0], SB[0][1]));
        const flip = dot(na, nb) < 0 ? -1 : 1;
        nb = mul(nb, flip);
        angle = Math.max(angle, Math.acos(Math.min(1, Math.max(-1, dot(na, nb)))) * 180 / Math.PI);
        // Across the seam: square to the side, in a's tangent plane.
        const along = ka < 2 ? SA[0][1] : SA[1][0];
        const across = unit(cross(na, along));
        const kA = normalCurvatureAt(a, ua, va, across).k;
        const kB = normalCurvatureAt(b, ub, vb, across).k * flip;
        const big = Math.max(Math.abs(kA), Math.abs(kB));
        bend = Math.max(bend, big < 1e-6 ? 0 : Math.abs(kA - kB) / big * 100);
    }
    const ok = { g0: gap <= tol.g0, g1: angle <= tol.g1, g2: bend <= tol.g2 };
    const level = !ok.g0 ? null : !ok.g1 ? 'G0' : !ok.g2 ? 'G1' : 'G2';
    return { gap, angle, bend, at: middle, ka, kb, level, ok };
}

/** The readout as one short line: "G1 · 0.000 mm · 0.02° · 12 %". */
export function readoutText(r) {
    return `${r.level ?? 'OPEN'} · ${r.gap < 0.001 ? '0.000' : r.gap.toFixed(3)} MM · ${r.angle.toFixed(2)}° · ${r.bend.toFixed(r.bend < 10 ? 1 : 0)} %`;
}
