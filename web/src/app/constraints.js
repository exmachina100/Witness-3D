// Plasticity's Constraint System (Create Constraints): a bridge made with the option on stays
// joined to the curves it bridges. When either of them is edited, the bridge is made again from
// them with the same ends, continuities and tensions, in the same undo step. As in Plasticity the
// constraints last for the session only. Splitting a curve it hangs on lets the constraint go.
// Moving the bridge's own control points keeps it (Plasticity's constraint gestures, see
// bridgeGesture): each point can only slide along the line that keeps its end's continuity, which
// sets that end's tensions; its end points stay on the curves. Any other edit of it lets it go.
//
// Curves get new ids whenever they change, so each reference is a chain of ids, newest last; the
// newest one still present is the curve (undo brings older ones back, and the chain still finds them).
//
// A Square sheet made with the option on, from curves only, rests on those curves the same way:
// when one is edited the sheet is fitted again to the curves as they now are, with the options it
// was made with, in the sheet's place (sheets, below).
//
// An Align Surface made with the option on keeps its sheet meeting the reference sheet: when the
// reference body is edited, the side is aligned to it again with the same options (surfaces, below).
// Bodies keep their ids through edits, so these hold body ids and where the two edges lie.

export class Constraints {
    constructor() { this.list = []; this.sheets = []; this.surfaces = []; }

    /** How many constraints there are, of every kind. */
    get count() { return this.list.length + this.sheets.length + this.surfaces.length; }

    /** A Square sheet `sheet` (a body id) resting on `curves` (in the order fitted), made with `options`. */
    addSheet(sheet, curves, options) {
        this.sheets.push({ kind: 'square', sheet, ins: curves.map(c => [c]), options });
    }

    /** Before curves `ids` are replaced: the sheets resting on any of them, with their curves' current ids. */
    sheetsOn(ids, exists) {
        return this.sheets.map(k => ({ k, heads: k.ins.map(c => Constraints.head(c, exists)) }))
            .filter(r => r.heads.every(h => h !== null) && r.heads.some(h => ids.includes(h)));
    }

    /**
     * After curves `ids` became `newIds`: the sheets found by {@link sheetsOn} follow them, and are
     * returned as { k, curves } (their curves' new ids) to be fitted again. When the counts differ
     * (a curve split or joined) the sheets let their curves go and stay as they are.
     */
    moveSheets(hits, ids, newIds) {
        if (ids.length !== newIds.length) {
            this.sheets = this.sheets.filter(k => !hits.some(r => r.k === k));
            return [];
        }
        return hits.map(({ k, heads }) => {
            k.ins.forEach((chain, j) => { const i = ids.indexOf(heads[j]); if (i >= 0) chain.push(newIds[i]); });
            return { k, curves: k.ins.map(c => c.at(-1)) };
        });
    }

    /** A sheet no longer there (deleted, or replaced by hand) lets its curves go. */
    dropSheet(k) { this.sheets = this.sheets.filter(x => x !== k); }

    /**
     * Align Surface: body `target`'s edge near `tMark` kept meeting body `reference`'s edge near
     * `rMark` (edge midpoints), with the options it was made with.
     */
    addSurface(target, reference, tMark, rMark, options) {
        this.surfaces = this.surfaces.filter(k => k.target !== target);   // a sheet side follows one reference
        this.surfaces.push({ kind: 'align-surface', target, reference, tMark, rMark, options });
    }

    /**
     * After body `id` was edited by hand: the aligned sheets that follow it, to align again. A
     * constrained sheet edited itself lets its constraint go.
     */
    bodyEdited(id) {
        this.surfaces = this.surfaces.filter(k => k.target !== id);
        return this.surfaces.filter(k => k.reference === id);
    }

    /** An aligned sheet that can no longer follow (a body gone, an align that fails) lets it go. */
    dropSurface(k) { this.surfaces = this.surfaces.filter(x => x !== k); }

    /** A bridge `out` between curves `a` (end `ea`) and `b` (end `eb`), with the options it was made with. */
    addBridge(out, a, ea, b, eb, options) {
        this.list.push({ kind: 'bridge', out: [out], ins: [[a], [b]], ea, eb, options });
    }

    /** Align: curve `out`'s end `endT` kept meeting curve `ref` at its end `endR`, with the options. */
    addAlign(out, endT, ref, endR, options) {
        this.list.push({ kind: 'align', out: [out], ins: [[ref]], endT, endR, options });
    }

    /** The newest id of a chain that `exists`, or null. */
    static head(chain, exists) {
        for (let i = chain.length - 1; i >= 0; i--) if (exists(chain[i])) return chain[i];
        return null;
    }

    /** The live constraints: those whose curves all exist, with their current ids. */
    live(exists) {
        return this.list.map(k => ({ k, ins: k.ins.map(c => Constraints.head(c, exists)), out: Constraints.head(k.out, exists) }))
            .filter(r => r.out !== null && r.ins.every(i => i !== null));
    }

    /**
     * Before curves `ids` are replaced by `list`: the constrained curves to remake with them.
     * `curveById` reads a curve; `rebuild(ins, k, out)` makes the constrained curve from its input
     * curves (and its current self) or throws. Returns { ids, list } to append to the replacement
     * and `done(newIds)` to call with the ids the whole replacement got.
     */
    plan(ids, list, curveById, rebuild, reshape = null) {
        const exists = id => !!curveById(id);
        const same = ids.length === list.length;
        const next = new Map(same ? ids.map((id, i) => [id, { ...list[i], id }]) : []);
        const extra = { ids: [], list: [] }, remade = [], swaps = new Map(), kept = [];
        const live = this.live(exists), heads = new Map(live.map(r => [r.k, r]));
        for (const r of live) {
            if (ids.includes(r.out)) {
                // Its points moved by hand: kept to the lines its continuity allows, or let go.
                const i = ids.indexOf(r.out);
                let fixed = null;
                if (same && reshape) { try { fixed = reshape(r, r.ins.map(j => next.get(j) ?? curveById(j)), list[i]); } catch { fixed = null; } }
                if (!fixed) { this.list = this.list.filter(k => k !== r.k); continue; }
                swaps.set(i, fixed.curve);
                r.k.options = fixed.options;
                kept.push({ k: r.k, i });
                continue;
            }
        }
        // Constrained curves on the edited ones are remade, then those on the remade ones, and so
        // on down a chain (a bridge between bridges), each once, in the order their inputs are ready.
        if (same) {
            const held = new Set(kept.map(x => x.k));
            const todo = live.filter(r => !held.has(r.k) && !ids.includes(r.out));
            // Every constrained curve the edit reaches, however far down.
            const due = new Set(ids), hit = new Set();
            for (let grew = true; grew;) {
                grew = false;
                for (const r of todo) if (!hit.has(r) && r.ins.some(i => due.has(i))) { hit.add(r); due.add(r.out); grew = true; }
            }
            const changed = new Set(ids);
            for (let grew = true; grew;) {
                grew = false;
                for (const r of hit) {
                    if (remade.some(x => x.k === r.k)) continue;
                    // Its inputs first: any it reads that is still to be remade.
                    if (r.ins.some(i => due.has(i) && !changed.has(i))) continue;
                    let made;
                    try { made = rebuild(r.ins.map(i => next.get(i) ?? curveById(i)), r.k, curveById(r.out)); } catch { continue; }
                    extra.ids.push(r.out);
                    extra.list.push(made);
                    remade.push({ k: r.k, at: ids.length + extra.ids.length - 1 });
                    next.set(r.out, { ...made, id: r.out });
                    changed.add(r.out);
                    grew = true;
                }
            }
        }
        const done = newIds => {
            if (!same) return;
            // Inputs that were edited or remade (a chain's upstream curve) take their new ids.
            const old = [...ids, ...extra.ids];
            for (const k of this.list) k.ins.forEach((chain, j) => {
                const i = old.indexOf(heads.get(k)?.ins[j]);
                if (i >= 0) chain.push(newIds[i]);
            });
            for (const { k, at } of remade) k.out.push(newIds[at]);
            for (const { k, i } of kept) k.out.push(newIds[i]);
        };
        return { ...extra, swaps, done };
    }

    clear() { this.list = []; this.sheets = []; this.surfaces = []; }
}

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0);
/** A plane curve's control points in model space (its poles are in its plane's coordinates). */
function worldPoles(c) {
    const n = c.normal ?? [0, 0, 1], l = Math.hypot(...n), N = n.map(v => v / l);
    const x = c.x ?? [1, 0, 0], xd = dot(x, N), X0 = x.map((v, i) => v - N[i] * xd), xl = Math.hypot(...X0), X = X0.map(v => v / xl);
    const Y = [N[1] * X[2] - N[2] * X[1], N[2] * X[0] - N[0] * X[2], N[0] * X[1] - N[1] * X[0]], O = c.origin ?? [0, 0, 0];
    return c.poles.map(p => O.map((o, i) => o + X[i] * p[0] + Y[i] * p[1] + N[i] * (p[2] ?? 0)));
}

/**
 * Plasticity's constraint gestures on a constrained bridge: `made` is the bridge as its constraint
 * makes it, `edited` the same bridge with control points moved by hand. Each side of a bridge is
 * fixed by its end (bridgeSide): the end point sits on the curve, the next one on its tangent, the
 * next ones on the lines its curvature allows. So a moved point counts only for how far it went
 * along its end's tangent: the 2nd point sets the G1 tension, the 3rd the G2 tension, the 4th
 * (degree 7) the G3 tension; end points and G0 sides do not move. Returns the bridge's options with
 * the new tensions, or null when `edited` is not the same kind of curve (a rebuild, say).
 */
export function bridgeGesture(made, edited, options = {}) {
    if (made?.kind !== 'nurbs' || edited?.kind !== 'nurbs' || made.poles.length !== edited.poles.length) return null;
    const P = worldPoles(made), E = worldPoles(edited), n = P.length - 1, m = (n - 1) / 2;
    const size = Math.max(1e-9, ...P.map(p => Math.hypot(...sub(p, P[0]))));
    const moved = P.map((p, i) => Math.hypot(...sub(E[i], p)) > 1e-7 * size);
    const pair = v => Array.isArray(v) ? [...v] : [v, v];
    const t1 = pair(options.tension ?? 1), t2 = pair(options.tension2 ?? 1), t3 = pair(options.tension3 ?? 1);
    const continuity = options.continuity ?? ['G1', 'G1'], least = 0.05;
    for (const s of [0, 1]) {
        if (continuity[s] === 'G0') continue;
        const at = i => s === 0 ? i : n - i;
        const p0 = P[at(0)], d = sub(P[at(1)], p0), l = Math.hypot(...d);
        if (l < 1e-12) continue;
        const T = d.map(v => v / l), L1 = l * n, along = i => dot(sub(E[at(i)], P[at(i)]), T);
        if (moved[at(1)]) t1[s] = Math.max(least, t1[s] * dot(sub(E[at(1)], p0), T) / l);
        else if (moved[at(2)]) t2[s] = Math.max(least, t2[s] + along(2) * n * (n - 1) / L1);
        else if (m >= 3 && moved[at(3)]) t3[s] = Math.max(least, t3[s] + along(3) * n * (n - 1) * (n - 2) / L1);
    }
    return { ...options, tension: t1, tension2: t2, tension3: t3 };
}
