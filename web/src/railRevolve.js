// Revolve RAIL (beyond Plasticity; Rhino's RailRevolve): a profile turned about an axis while its
// outer end follows a rail curve instead of a circle. Each turned copy of the profile is scaled out
// from the axis so the profile's rail point lands on the rail, and lifted along the axis by the
// same share. The result is one bicubic sheet through those copies (gridFit), so both builds make
// it with commitSplineSheet.

import { chordParams, fitGrid, resample } from './gridFit.js';

const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b) => a.map((v, i) => v + b[i]);
const mul = (a, s) => a.map(v => v * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => Math.hypot(...a);
const unit = a => { const l = norm(a); return l > 1e-12 ? mul(a, 1 / l) : a; };

/** Height along the axis and the radial vector out from it, of point `p` about axis { o, a }. */
function polar(p, { o, a }) {
    const d = sub(p, o), h = dot(d, a);
    return { h, r: sub(d, mul(a, h)) };
}

/**
 * The sheet's grid: `profile` and `rail` are model-space polylines ([x, y, z]); axis { o, a } its
 * origin and direction. `closed` when the rail closes on itself. Returns { Q, us, vs, railPoint }
 * where Q[i] is the profile copy at the i-th rail point.
 */
export function railRevolveGrid(profile, rail, axis, { rows = 0, cols = 0, closed = false } = {}) {
    const ax = { o: axis.o, a: unit(axis.a) };
    if (profile.length < 2 || rail.length < 2) throw new Error('Revolve Rail needs a profile curve and a rail curve');
    const nv = cols || Math.min(24, Math.max(6, profile.length));
    const prof = resample(profile, nv);
    // The profile's rail point: the end nearer the rail.
    const near = p => Math.min(...rail.map(q => norm(sub(p, q))));
    const tip = near(prof[0]) <= near(prof.at(-1)) ? prof[0] : prof.at(-1);
    const T = polar(tip, ax);
    const R0 = norm(T.r);
    if (R0 < 1e-9) throw new Error("the profile's end on the rail sits on the axis");
    const e1 = unit(T.r), e2 = unit([ax.a[1] * e1[2] - ax.a[2] * e1[1], ax.a[2] * e1[0] - ax.a[0] * e1[2], ax.a[0] * e1[1] - ax.a[1] * e1[0]]);
    // The profile in its own terms: height and signed distance out along e1 (its plane's radial).
    const P = prof.map(p => { const q = polar(p, ax); return { h: q.h, r: dot(q.r, e1), s: dot(q.r, e2) }; });
    // Rail points (a closed rail's last point is its first again), as rail angle runs.
    let nu = rows || Math.min(48, Math.max(8, rail.length));
    let railPts = resample(closed ? [...rail, rail[0]] : rail, nu);
    // Start the rail where the profile is: rotate a closed rail's points to begin nearest the tip.
    if (closed) {
        const k = railPts.slice(0, -1).reduce((b, q, i, a) => norm(sub(q, tip)) < norm(sub(a[b], tip)) ? i : b, 0);
        railPts = [...railPts.slice(k, -1), ...railPts.slice(0, k), railPts[k]];
    }
    const Q = railPts.map(q => {
        const Rq = polar(q, ax), R = norm(Rq.r);
        if (R < 1e-9) throw new Error('the rail crosses the axis');
        const d1 = unit(Rq.r), d2 = unit([ax.a[1] * d1[2] - ax.a[2] * d1[1], ax.a[2] * d1[0] - ax.a[0] * d1[2], ax.a[0] * d1[1] - ax.a[1] * d1[0]]);
        const k = R / R0, lift = Rq.h - T.h;
        return P.map(({ h, r, s }) => add(add(add(ax.o, mul(ax.a, h + lift * (r / R0))), mul(d1, r * k)), mul(d2, s * k)));
    });
    const us = chordParams(railPts), vs = chordParams(prof);
    return { Q, us, vs, railPoint: tip };
}

/** The Revolve Rail sheet (fitGrid shape) and its grid. */
export function railRevolve(profile, rail, axis, opts = {}) {
    const g = railRevolveGrid(profile, rail, axis, opts);
    return { sheet: fitGrid(g.Q, g.us, g.vs), ...g };
}
