// Array On Face (beyond Plasticity; Rhino's ArrayOnSrf, made simpler) with an ATTRACTOR: copies of
// the selected solids stood on a face in a U x V grid of its surface parameters, each turned so its
// up (the user's z, model +y) follows the face normal and its x the face's u direction. With an
// attractor point the copies shrink (or grow) by their distance to it, eased with a smoothstep.
// Pure: the face frames come from faceUvn (both builds), the motions go to the arrays' 'motions' spec.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = len(a); return l > 1e-15 ? mul(a, 1 / l) : [0, 0, 0]; };

/** The grid's (s, t) face parameters, 0..1, `margin` (0..0.45) kept clear at each side. */
export function gridParams(nu, nv, margin = 0) {
    if (!Number.isInteger(nu) || !Number.isInteger(nv) || nu < 1 || nv < 1) throw new Error('the U and V counts are whole numbers, 1 or more');
    if (nu * nv > 1000) throw new Error('that array makes more than 1000 bodies');
    const m = Math.min(0.45, Math.max(0, margin));
    const at = (i, n) => n === 1 ? 0.5 : m + (1 - 2 * m) * i / (n - 1);
    const out = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) out.push([at(i, nu), at(j, nv)]);
    return out;
}

/** The rotation taking the columns of the identity to `X`, `Y`, `Z` (orthonormal), as axis and angle. */
export function basisAxisAngle(X, Y, Z) {
    // R = [X Y Z] as columns.
    const r = [[X[0], Y[0], Z[0]], [X[1], Y[1], Z[1]], [X[2], Y[2], Z[2]]];
    const tr = r[0][0] + r[1][1] + r[2][2];
    const angle = Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2)));
    if (angle < 1e-9) return { axis: [0, 1, 0], angle: 0 };
    if (Math.PI - angle < 1e-6) {
        // A half turn: the axis is the column of R + I with the largest length.
        const cols = [0, 1, 2].map(k => [r[0][k] + (k === 0), r[1][k] + (k === 1), r[2][k] + (k === 2)]);
        return { axis: unit(cols.reduce((a, b) => len(b) > len(a) ? b : a)), angle };
    }
    const axis = unit([r[2][1] - r[1][2], r[0][2] - r[2][0], r[1][0] - r[0][1]]);
    return { axis, angle };
}

/** The attractor's scale at distance `d`: `near` at the point, 1 at `radius` and beyond (smoothstep). */
export function attractorScale(d, radius, near) {
    if (!(radius > 0)) return 1;
    const f = Math.min(1, Math.max(0, d / radius)), s = f * f * (3 - 2 * f);
    return near + (1 - near) * s;
}

/**
 * The copies' motions (scale, turn about `anchor`, then move) for `frames` [{ p, n, u }] on the
 * face. `anchor` is the point of the source that lands on the face (its bottom centre). `align`
 * turns copies to the face; `offset` lifts them along the normal (mm); `attractor` { at, radius,
 * near } scales them by their distance to `at`.
 */
export function faceArrayMotions(frames, anchor, { align = true, offset = 0, attractor = null } = {}) {
    return frames.map(({ p, n, u }) => {
        const N = unit(n);
        let axis = [0, 1, 0], angle = 0;
        if (align) {
            // x follows the face's u, made square to the normal; a u along the normal falls back to a side.
            let X = sub(u, mul(N, dot(u, N)));
            if (len(X) < 1e-9) X = Math.abs(N[0]) < 0.9 ? cross([1, 0, 0], N) : cross([0, 0, 1], N);
            X = unit(X);
            const Z = unit(cross(X, N));
            ({ axis, angle } = basisAxisAngle(X, N, Z));
        }
        const scale = attractor ? attractorScale(len(sub(p, attractor.at)), attractor.radius, attractor.near) : 1;
        const to = add(p, mul(align ? N : [0, 1, 0], offset));
        return { offset: sub(to, anchor), pivot: anchor, axis, angle, scale };
    });
}

/** Frames from faceUvn's mapped points: each grid point at n = 0, n = 1 and a step along s. */
export function framesFromMapped(params, mapped, ds = 1e-3) {
    return params.map(([s], k) => {
        const p = mapped[3 * k], up = mapped[3 * k + 1], along = mapped[3 * k + 2];
        const dir = s + ds <= 1 ? 1 : -1;
        return { p, n: unit(sub(up, p)), u: mul(unit(sub(along, p)), dir) };
    });
}

/** The points to map for `framesFromMapped`: for each (s, t) three (s, t, n) points. */
export function framePoints(params, ds = 1e-3) {
    return params.flatMap(([s, t]) => [[s, t, 0], [s, t, 1], [s + ds <= 1 ? s + ds : s - ds, t, 0]]);
}
