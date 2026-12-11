// LABS Heal Slivers (AI roadmap stage D): find the faces of a body too narrow to be meant (slivers
// left by booleans, imports and trims) from its display facets, so both builds find the same ones.
// A face's width is taken as its area ÷ half its outline's length (2 × area / perimeter), which is the short side of a long rectangle and a little under the diameter of a round face.
// Healing them is Remove Face on the ones found (the neighbours grow over the gap).

/** Width below which a face counts as a sliver (mm), unless told otherwise. */
export const SLIVER_WIDTH = 0.1;

const key = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);

/**
 * Every face of a body ({ positions, indices, faceIds }) measured: [{ face, area, perimeter, width,
 * at }] in face order, `at` a point on the face (a facet's middle). Facet points are welded by
 * position first, since each face carries its own copies of the points on its edges.
 */
export function faceSizes(body) {
    const p = body.positions, ix = body.indices, ids = body.faceIds;
    const faces = new Map();
    const P = i => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
    for (let t = 0; t < ids.length; t++) {
        const f = ids[t];
        let rec = faces.get(f);
        if (!rec) faces.set(f, rec = { face: f, area: 0, edges: new Map(), at: null, best: -1 });
        const [a, b, c] = [ix[3 * t], ix[3 * t + 1], ix[3 * t + 2]];
        const A = P(a), B = P(b), C = P(c);
        const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
        const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
        rec.area += area;
        if (area > rec.best) { rec.best = area; rec.at = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3]; }
        // An edge used by one facet of the face is on the face's outline.
        for (const [i, j] of [[a, b], [b, c], [c, a]]) {
            const k = key(i, j), e = rec.edges.get(k);
            if (e) e.n++; else rec.edges.set(k, { n: 1, len: Math.hypot(p[3 * i] - p[3 * j], p[3 * i + 1] - p[3 * j + 1], p[3 * i + 2] - p[3 * j + 2]) });
        }
    }
    return [...faces.values()].sort((a, b) => a.face - b.face).map(r => {
        let perimeter = 0;
        for (const e of r.edges.values()) if (e.n === 1) perimeter += e.len;
        return { face: r.face, area: r.area, perimeter, width: perimeter > 1e-12 ? 2 * r.area / perimeter : 0, at: r.at };
    });
}

/** The faces of `body` narrower than `width` mm (and not the whole of it), narrowest first. */
export function findSlivers(body, width = SLIVER_WIDTH) {
    if (!(width > 0)) throw new Error('the sliver width must be above 0');
    const sizes = faceSizes(body);
    if (sizes.length < 2) return [];
    return sizes.filter(f => f.width < width).sort((a, b) => a.width - b.width);
}

/**
 * Heal the slivers of body `id` through the backend's Remove Face: all together when the kernel
 * can, else one by one. Returns { removed: [face...], failed: [{ face, reason }], scene } (scene
 * null when nothing went). Face numbers shift after each removal, so one-by-one healing finds the
 * slivers again each round.
 */
export async function healSlivers(backend, scene, id, width = SLIVER_WIDTH) {
    const bodyOf = list => list.find(b => b.id === id);
    let body = bodyOf(scene);
    if (!body) throw new Error('that body no longer exists');
    const first = findSlivers(body, width);
    if (!first.length) return { removed: [], failed: [], scene: null, steps: 0 };
    try {
        const r = await backend.commitRemoveFaces({ body: id, faces: first.map(f => f.face) });
        return { removed: first.map(f => f.face), failed: [], scene: r.scene, steps: 1 };
    } catch { /* one at a time below */ }
    const removed = [], failed = [], skip = [];
    let list = null, steps = 0;
    for (let round = 0; round < first.length; round++) {
        const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6;
        const next = findSlivers(body, width).find(f => !skip.some(q => near(q, f.at)));
        if (!next) break;
        try {
            const r = await backend.commitRemoveFaces({ body: id, faces: [next.face] });
            list = r.scene; steps++; removed.push(next.face);
            body = bodyOf(list);
            if (!body) break;
        } catch (e) { failed.push({ face: next.face, reason: String(e?.message ?? e) }); skip.push(next.at); }
    }
    return { removed, failed, scene: list, steps };
}
