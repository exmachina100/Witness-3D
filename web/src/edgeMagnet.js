// The magnet (foundation F5): while an edge is dragged, the open edge of another sheet it comes
// near catches it. Pure: edges are flat [x, y, z, ...] polylines.
//
// The points can be in model space or, as the app uses it, projected to the screen (pixels, z 0):
// then catching works by how close the edges look, whatever their depth.
//
// An edge is caught when it lies within the capture distance of a candidate (mean distance both
// ways, nearEdges.js) and the two are about as long (their ends within 30 % of the length of
// each other); once caught it stays caught until it is pulled past 1.5 times the capture distance,
// so it holds like a magnet rather than flickering at the edge of the zone. Beyond parity
// (Plasticity snaps points, not one edge onto another while dragging).

import { edgeGap } from './nearEdges.js';
import { edgeMark } from './links.js';

const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function box(flat) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < flat.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], flat[i + k]); hi[k] = Math.max(hi[k], flat[i + k]); }
    return { lo, hi };
}
const boxGap = (a, b) => Math.hypot(...[0, 1, 2].map(k => Math.max(0, a.lo[k] - b.hi[k], b.lo[k] - a.hi[k])));

/** How the ends of `a` and `b` meet: the mean end distance, the better way round, and whether b runs back. */
export function endsMeet(a, b) {
    const ma = edgeMark(a), mb = edgeMark(b);
    if (!ma || !mb) return { ends: Infinity, back: false };
    const same = (d3(ma.a, mb.a) + d3(ma.b, mb.b)) / 2, back = (d3(ma.a, mb.b) + d3(ma.b, mb.a)) / 2;
    return { ends: Math.min(same, back), back: back < same, length: Math.max(ma.length, mb.length) };
}

export class EdgeMagnet {
    /** `edges`: the candidates, [{ body, n, points }] (open edges of the other sheets). */
    constructor(edges, { capture = 1, release = 1.5 } = {}) {
        this.setEdges(edges);
        this.capture = capture;
        this.releaseAt = release;
        this.held = null;
    }

    /**
     * Replace the candidates (the same edges, seen anew: projected to the screen after the view
     * moved, say). A held edge stays held by its body and number.
     */
    setEdges(edges) {
        this.edges = edges.filter(e => e.points?.length >= 6).map(e => ({ ...e, box: box(e.points) }));
        if (this.held) {
            const e = this.edges.find(x => x.body === this.held.edge.body && x.n === this.held.edge.n);
            this.held = e ? { ...this.held, edge: e } : null;
        }
    }

    /** The nearest candidate to `points` within `reach`: { edge, gap, back, ends } or null. */
    nearest(points, reach) {
        const b = box(points);
        let best = null;
        for (const e of this.edges) {
            if (boxGap(b, e.box) > reach) continue;
            const gap = edgeGap(points, e.points);
            if (gap > reach || (best && gap >= best.gap)) continue;
            const m = endsMeet(points, e.points);
            if (m.ends > 0.3 * m.length) continue;
            best = { edge: e, gap, back: m.back, ends: m.ends };
        }
        return best;
    }

    /**
     * The dragged edge is now `points`, and `capture` is the catch distance (mm, from the pointer's
     * pixels at that depth). Returns { held, near, changed }: the edge it holds (or null), the
     * nearest candidate within three times the distance (for a faint glow), and whether the hold
     * changed with this call.
     */
    update(points, capture = this.capture) {
        const was = this.held;
        if (this.held) {
            const gap = edgeGap(points, this.held.edge.points);
            if (gap > capture * this.releaseAt) this.held = null;
            else this.held = { ...this.held, gap };
        }
        if (!this.held) {
            const n = this.nearest(points, capture);
            if (n) this.held = n;
        }
        const near = this.held ?? this.nearest(points, capture * 3);
        const id = h => h ? `${h.edge.body}:${h.edge.n}` : null;
        const changed = id(was) !== id(this.held);
        return { held: this.held, near, changed };
    }

    drop() { this.held = null; }
}
