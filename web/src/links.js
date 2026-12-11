// Live links (foundation F2-F4): results that remember what they were made from and are made again
// when those inputs change, in dependency order, until they are unlinked. Beyond Plasticity, whose
// only such links are the session-only bridge constraints (app/constraints.js, which stay as they
// are). Pure: what remaking a link means is up to the app (a recipe per kind).
//
// A link: { id, kind, out, ins, options }. `out` and each of `ins` name a body ({ body: id }, bodies
// keep their ids through edits) or a curve ({ curve: [ids...] }, a chain of ids newest last, as
// curves get a new id whenever they change; undo brings older ones back and the chain still finds
// them). An input can also say where on its body it is: `mark`, an edge's mark (edgeMark below),
// found again after edits by findEdge, because edge numbers change when a body is edited.

/** The newest id of a curve chain that `exists`, or null. */
export const headOf = (chain, exists) => { for (let i = chain.length - 1; i >= 0; i--) if (exists(chain[i])) return chain[i]; return null; };

/** A key for a body or curve reference, the curve by its head. */
export const keyOf = (ref, exists = () => true) => ref.body != null ? `b:${ref.body}` : `c:${headOf(ref.curve, exists)}`;

export class LinkGraph {
    constructor() { this.links = []; this.nextId = 1; }

    get count() { return this.links.length; }

    /** The keys that depend on `key`, directly or not (the outputs of links reading it, and theirs). */
    downstream(key, exists = () => true) {
        const out = new Set(), todo = [key];
        while (todo.length) {
            const k = todo.pop();
            for (const l of this.links) {
                if (!l.ins.some(r => keyOf(r, exists) === k)) continue;
                const o = keyOf(l.out, exists);
                if (!out.has(o)) { out.add(o); todo.push(o); }
            }
        }
        return out;
    }

    /**
     * Add a link; refused (throws) when it would make a loop: an input that already depends on the
     * output, or the output among its own inputs. A link with the same output replaces the old one
     * (one recipe makes one result). Returns the link.
     */
    add({ kind, out, ins, options = {} }, exists = () => true, beside = null) {
        const o = keyOf(out, exists), down = this.downstream(o, exists);
        for (const r of ins) {
            const k = keyOf(r, exists);
            if (k === o || down.has(k)) throw new Error('that link would go round in a loop: the result already feeds one of its inputs');
        }
        // `beside(l)`: an older link with the same output that stays (another edge of the same
        // sheet kept meeting another sheet: one sheet can hold several seams).
        this.links = this.links.filter(l => keyOf(l.out, exists) !== o || !!beside?.(l));
        const link = { id: this.nextId++, kind, out: clone(out), ins: ins.map(clone), options: clone(options) };
        this.links.push(link);
        return link;
    }

    drop(link) { this.links = this.links.filter(l => l !== link && l.id !== link?.id); }

    /** Drop the links whose output or inputs `gone` says are no longer there; returns those dropped. */
    prune(gone) {
        const dropped = this.links.filter(l => gone(l.out) || l.ins.some(gone));
        this.links = this.links.filter(l => !dropped.includes(l));
        return dropped;
    }

    /** Links made from (or making) `ref`. */
    touching(ref, exists = () => true) {
        const k = keyOf(ref, exists);
        return this.links.filter(l => keyOf(l.out, exists) === k || l.ins.some(r => keyOf(r, exists) === k));
    }

    /**
     * The nodes of `ref` (a body's node list): the links that make or hold it ('out'), oldest
     * first, then the links that read it ('in'). [{ link, role }].
     */
    nodesOf(ref, exists = () => true) {
        const k = keyOf(ref, exists);
        const out = this.links.filter(l => keyOf(l.out, exists) === k).map(link => ({ link, role: 'out' }));
        const ins = this.links.filter(l => keyOf(l.out, exists) !== k && l.ins.some(r => keyOf(r, exists) === k)).map(link => ({ link, role: 'in' }));
        return [...out, ...ins];
    }

    /** Curves `oldIds` were replaced by `newIds` (one for one): chains that end in an old id go on to the new. */
    curvesReplaced(oldIds, newIds) {
        if (oldIds.length !== newIds.length) return;
        const to = new Map(oldIds.map((id, i) => [id, newIds[i]]));
        for (const l of this.links) for (const r of [l.out, ...l.ins]) if (r.curve && to.has(r.curve.at(-1))) r.curve.push(to.get(r.curve.at(-1)));
    }

    /**
     * The links to make again after the objects `changed` (keys, see keyOf) were edited: those
     * reading any of them, then those reading their results, each once, inputs before outputs.
     * Links whose output was itself edited by hand are left out (the hand edit wins), unless they
     * hold part of it (selfFollow).
     */
    due(changed, exists = () => true) {
        const dirty = new Set(changed), picked = [];
        let grew = true;
        while (grew) {
            grew = false;
            for (const l of this.links) {
                if (picked.includes(l)) continue;
                const self = changed.includes(keyOf(l.out, exists));
                // A link that holds part of its own result (selfFollow: an edge kept meeting another)
                // is made again when the rest of that result is edited by hand.
                if (self && l.selfFollow) { picked.push(l); grew = true; continue; }
                if (self) continue;
                if (l.ins.some(r => dirty.has(keyOf(r, exists)))) { picked.push(l); dirty.add(keyOf(l.out, exists)); grew = true; }
            }
        }
        // Inputs before outputs: a link comes after every picked link whose output it reads.
        const order = [], placed = new Set();
        const place = l => {
            if (placed.has(l)) return;
            placed.add(l);
            for (const r of l.ins) for (const m of picked) if (m !== l && keyOf(m.out, exists) === keyOf(r, exists)) place(m);
            order.push(l);
        };
        picked.forEach(place);
        return order;
    }

    toJSON() { return { links: this.links.map(clone), nextId: this.nextId }; }

    static from(json) {
        const g = new LinkGraph();
        if (!json || !Array.isArray(json.links)) return g;
        g.links = json.links.filter(okLink).map(clone);
        g.nextId = Math.max(Number.isInteger(json.nextId) ? json.nextId : 1, ...g.links.map(l => l.id + 1));
        return g;
    }
}

const clone = v => JSON.parse(JSON.stringify(v));
const okRef = r => r && typeof r === 'object' && (Number.isInteger(r.body) || (Array.isArray(r.curve) && r.curve.length && r.curve.every(Number.isInteger)));
/** Whether `l` is a well-formed link (as read back from a file). */
export const okLink = l => l && Number.isInteger(l.id) && typeof l.kind === 'string' && okRef(l.out) && Array.isArray(l.ins) && l.ins.length > 0 && l.ins.every(okRef) && (l.options == null || typeof l.options === 'object');

// --- stable edge references (F3) ---------------------------------------------

const P = (flat, i) => [flat[3 * i], flat[3 * i + 1], flat[3 * i + 2]];
const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** What finds an edge again: its two ends, the point halfway along it and its length (flat polyline in). */
export function edgeMark(flat) {
    const n = flat.length / 3;
    if (n < 2) return null;
    const lens = [0];
    for (let i = 1; i < n; i++) lens.push(lens[i - 1] + d3(P(flat, i - 1), P(flat, i)));
    const L = lens[n - 1], half = L / 2;
    let k = 1;
    while (k < n - 1 && lens[k] < half) k++;
    const t = (half - lens[k - 1]) / ((lens[k] - lens[k - 1]) || 1), a = P(flat, k - 1), b = P(flat, k);
    return { a: P(flat, 0), b: P(flat, n - 1), mid: a.map((v, j) => v + (b[j] - v) * t), length: L };
}

/**
 * The edge of `edges` (flat polylines) that best matches `mark`: its middle, ends (either way round)
 * and length, scored relative to the mark's length. -1 when none is within `tol` (a share of the
 * length; the default allows the edge to move by up to its own length, as a dragged edge may).
 */
export function findEdge(edges, mark, tol = 1) {
    if (!mark) return -1;
    let best = -1, bs = Infinity;
    const L = Math.max(mark.length, 1e-9);
    edges.forEach((e, n) => {
        const m = edgeMark(e);
        if (!m) return;
        const ends = Math.min(d3(m.a, mark.a) + d3(m.b, mark.b), d3(m.a, mark.b) + d3(m.b, mark.a)) / 2;
        const score = (d3(m.mid, mark.mid) + ends + Math.abs(m.length - mark.length)) / L;
        if (score < bs) { bs = score; best = n; }
    });
    return bs <= tol ? best : -1;
}

/**
 * What finds a face of a shown body again: its area-weighted centre and its area, from the body's
 * triangles (positions, indices, faceIds as the viewport has them).
 */
export function faceMark(body, face) {
    let area = 0;
    const c = [0, 0, 0];
    for (let t = 0; t < body.faceIds.length; t++) {
        if (body.faceIds[t] !== face) continue;
        const [a, b, d] = [0, 1, 2].map(k => P(body.positions, body.indices[3 * t + k]));
        const u = b.map((v, j) => v - a[j]), w = d.map((v, j) => v - a[j]);
        const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const s = Math.hypot(...x) / 2;
        area += s;
        for (let j = 0; j < 3; j++) c[j] += s * (a[j] + b[j] + d[j]) / 3;
    }
    if (!area) return null;
    return { at: c.map(v => v / area), area };
}

/** The face of `body` that `mark` (faceMark) means now: the nearest centre, size alike; -1 if none. */
export function findFace(body, mark) {
    if (!mark || !body?.faceIds) return -1;
    const faces = [...new Set(body.faceIds)];
    let best = -1, bd = Infinity;
    const L = Math.sqrt(mark.area) || 1;
    for (const f of faces) {
        const m = faceMark(body, f);
        if (!m) continue;
        const score = d3(m.at, mark.at) / L + Math.abs(Math.sqrt(m.area) - L) / L;
        if (score < bd) { bd = score; best = f; }
    }
    return bd < 1 ? best : -1;
}
