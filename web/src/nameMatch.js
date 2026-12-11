// Stable names (AI roadmap stage E): when a body is rebuilt and the kernel gives no history of
// which face came from which, the faces and edges that are still the same geometry keep their
// names. A face is the same when its area and middle have not moved; a flat face that was trimmed
// or grown (a fillet beside it, a hole through it) is the same when it lies in the same plane, the
// nearest one first. A straight edge that was shortened is the same when it still lies on the old
// one. Anything else gets a new name: a wrong name is worse than a new one.
//
// Pure on fingerprints, so both builds can use it:
//   face  { area, at: [x, y, z], plane: { normal, d } | null }
//   edge  { length, at: [x, y, z], a: [x, y, z], b: [x, y, z] }   (a, b the ends)

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];

/** A length the size of the fingerprints, for tolerances. */
function scaleOf(list) {
    let s = 1;
    for (const f of list) for (const v of f.at) s = Math.max(s, Math.abs(v));
    return s;
}

/** Pairs [old, new] taken greedily, the closest first, each old and new used once. */
function closest(cands) {
    cands.sort((x, y) => x[2] - y[2]);
    const usedOld = new Set(), usedNew = new Set(), out = [];
    for (const [a, b] of cands) {
        if (usedOld.has(a) || usedNew.has(b)) continue;
        usedOld.add(a); usedNew.add(b);
        out.push([a, b]);
    }
    return out;
}

/**
 * Which old face each new face is: an array as long as `now`, the old face's number or -1.
 * `taken` marks new faces already named (true) and `spent` the old faces whose names are in use.
 */
export function matchFaces(old, now, { taken = [], spent = [] } = {}) {
    const tol = 1e-6 * scaleOf([...old, ...now]), out = new Array(now.length).fill(-1);
    const freeOld = a => !spent[a], freeNew = b => !taken[b] && out[b] < 0;
    const used = new Set();
    // The same face: area and middle unchanged.
    const same = [];
    old.forEach((f, a) => { if (freeOld(a)) now.forEach((g, b) => { if (freeNew(b) && Math.abs(f.area - g.area) <= 1e-6 * Math.max(1, f.area) && dist(f.at, g.at) <= tol) same.push([a, b, dist(f.at, g.at)]); }); });
    for (const [a, b] of closest(same)) { out[b] = a; used.add(a); }
    // A flat face trimmed or grown: the same plane, looking the same way.
    const flat = [];
    old.forEach((f, a) => {
        if (!f.plane || used.has(a) || !freeOld(a)) return;
        now.forEach((g, b) => {
            if (!g.plane || !freeNew(b)) return;
            if (dot(f.plane.normal, g.plane.normal) > 1 - 1e-9 && Math.abs(f.plane.d - g.plane.d) <= tol) flat.push([a, b, dist(f.at, g.at)]);
        });
    });
    for (const [a, b] of closest(flat)) out[b] = a;
    return out;
}

/** Which old edge each new edge is: the old edge's number or -1. */
export function matchEdges(old, now, { taken = [], spent = [] } = {}) {
    const tol = 1e-6 * scaleOf([...old, ...now]), out = new Array(now.length).fill(-1);
    const freeOld = a => !spent[a], freeNew = b => !taken[b] && out[b] < 0;
    const used = new Set();
    const ends = (e, g) => Math.min(Math.max(dist(e.a, g.a), dist(e.b, g.b)), Math.max(dist(e.a, g.b), dist(e.b, g.a)));
    const same = [];
    old.forEach((e, a) => { if (freeOld(a)) now.forEach((g, b) => { if (freeNew(b) && Math.abs(e.length - g.length) <= 1e-6 * Math.max(1, e.length) && dist(e.at, g.at) <= tol && ends(e, g) <= tol) same.push([a, b, dist(e.at, g.at)]); }); });
    for (const [a, b] of closest(same)) { out[b] = a; used.add(a); }
    // A straight edge shortened (or lengthened): still on the old one's line and overlapping it.
    const straight = e => Math.abs(e.length - dist(e.a, e.b)) <= 1e-6 * Math.max(1, e.length) && e.length > tol;
    const offLine = (p, e) => { const l = dist(e.a, e.b), u = [(e.b[0] - e.a[0]) / l, (e.b[1] - e.a[1]) / l, (e.b[2] - e.a[2]) / l], v = [p[0] - e.a[0], p[1] - e.a[1], p[2] - e.a[2]], t = dot(v, u); return [Math.hypot(v[0] - u[0] * t, v[1] - u[1] * t, v[2] - u[2] * t), t]; };
    const lines = [];
    old.forEach((e, a) => {
        if (used.has(a) || !freeOld(a) || !straight(e)) return;
        now.forEach((g, b) => {
            if (!freeNew(b) || !straight(g)) return;
            const [da, ta] = offLine(g.a, e), [db, tb] = offLine(g.b, e);
            if (da > tol || db > tol) return;
            const over = Math.min(e.length, Math.max(ta, tb)) - Math.max(0, Math.min(ta, tb));
            if (over > 0.01 * Math.min(e.length, g.length)) lines.push([a, b, 0 - over]);
        });
    });
    for (const [a, b] of closest(lines)) out[b] = a;
    return out;
}
