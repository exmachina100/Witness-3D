// Live cascade (S6): while a sheet's control points are dragged, the sheets linked to it by a
// seam link (Drag Edge's Edge Match, Edge Align) are solved against it as it would be, so they
// follow in the preview rather than only after the drag is kept. The solvers (alignSurface.js,
// seamSolver.js) read the reference sheet through two backend calls, edgeCurvature and edgeFaces;
// cascadeBackend answers those for the dragged sheet from its moved spline (splineEval.js) and
// passes every other call to the real backend.

import { FRAME } from './alignSurface.js';
import { sideParams } from './seamReadout.js';
import { surfaceDerivs, surfacePoint } from './splineEval.js';

const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const P = (flat, i) => [flat[3 * i], flat[3 * i + 1], flat[3 * i + 2]];

/** Which side of `spline` (sideParams order) edge polyline `flat` runs along: { k, reversed, gap }. */
export function edgeSide(spline, flat) {
    const n = flat.length / 3, first = P(flat, 0), last = P(flat, n - 1), mid = P(flat, Math.floor(n / 2));
    let best = null;
    for (let k = 0; k < 4; k++) {
        const at = sideParams(spline, k), a = surfacePoint(spline, ...at(0)), b = surfacePoint(spline, ...at(1)), m = surfacePoint(spline, ...at(0.5));
        const fw = d3(a, first) + d3(b, last), bw = d3(a, last) + d3(b, first);
        const gap = d3(m, mid) + Math.min(fw, bw);
        if (!best || gap < best.gap) best = { k, reversed: bw < fw, gap };
    }
    return best;
}

/** The (u, v) on side `k` of `spline` nearest point `p` (sampled, then narrowed). */
function nearestOnSide(spline, k, p) {
    const at = sideParams(spline, k);
    let bt = 0, bd = Infinity;
    for (let i = 0; i <= 64; i++) { const d = d3(surfacePoint(spline, ...at(i / 64)), p); if (d < bd) { bd = d; bt = i / 64; } }
    let lo = Math.max(0, bt - 1 / 64), hi = Math.min(1, bt + 1 / 64);
    for (let i = 0; i < 60; i++) {
        const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
        if (d3(surfacePoint(spline, ...at(a)), p) < d3(surfacePoint(spline, ...at(b)), p)) hi = b; else lo = a;
    }
    return at((lo + hi) / 2);
}

/** A spline as readEdgeFaces spells it (has = 1 ... poles), flat. */
function splineNumbers({ du, dv, uk, vk, poles }) {
    return [du, dv, poles.length, poles[0].length, uk.length, vk.length, ...uk, ...vk, 0, ...poles.flat(2)];
}

/**
 * A backend that answers edgeCurvature and edgeFaces for body `body` from `spline` (its face
 * `face`, moved), with edge numbers mapped to sides by `sides` (edge -> edgeSide result) and
 * frames carrying the face's normal sign `sign`; everything else goes to `backend`.
 */
export function cascadeBackend(backend, body, { spline, face, sign = 1, sides }) {
    const sideFor = edge => { const s = sides.get(edge); if (!s) throw new Error('that edge is not a side of the dragged sheet'); return s; };
    return new Proxy(backend, {
        get(target, prop) {
            if (prop === 'edgeCurvature') return async req => {
                if (req.body !== body) return target.edgeCurvature(req);
                const { k, reversed } = sideFor(req.edge), at = sideParams(spline, k), n = Math.max(2, req.n ?? 200);
                return Array.from({ length: n }, (_, i) => { const t = i / (n - 1); return { at: surfacePoint(spline, ...at(reversed ? 1 - t : t)) }; });
            };
            if (prop === 'edgeFaces') return async req => {
                if (req.body !== body) return target.edgeFaces(req);
                const { k } = sideFor(req.edge), points = req.points ?? [];
                // The middle of the face (its parameter centre), as the kernel gives it.
                const [u0, u1, v0, v1] = [spline.uk[spline.du], spline.uk[spline.uk.length - 1 - spline.du], spline.vk[spline.dv], spline.vk[spline.vk.length - 1 - spline.dv]];
                const centre = surfacePoint(spline, (u0 + u1) / 2, (v0 + v1) / 2);
                const raw = [1, face, ...centre, 1, ...splineNumbers(spline)];
                for (const p of points) {
                    const [u, v] = nearestOnSide(spline, k, p), S = surfaceDerivs(spline, u, v, 2);
                    raw.push(...S[0][0], ...S[1][0], ...S[0][1], ...S[2][0], ...S[1][1], ...S[0][2], sign);
                }
                if (FRAME !== 19) throw new Error('the frame layout changed');
                return raw;
            };
            const v = target[prop];
            return typeof v === 'function' ? v.bind(target) : v;
        },
    });
}
