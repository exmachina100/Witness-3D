// Live editing's fast preview (foundation F1): a body whose B-spline faces are drawn straight from
// their control points while they are dragged, with no kernel call per frame. The kernel still
// makes the exact result once the drag ends (or the pointer rests), so this is only ever shown in
// between. Shared by both builds: the kernel is only asked, once per body, for each face's spline
// (edgeFaces, which both builds answer).
//
// Only faces drawn over their whole parameter range can be drawn this way: a trimmed face would be
// drawn past its trim. A face counts as untrimmed when the spline's own area matches the area of
// the face's triangles in the shown body within 1 %. Rational faces (no weights reported) are left
// to the kernel too.

import { readEdgeFaces } from './alignSurface.js';
import { boundaries, meshArea, movedSpline, tessellate } from './splineEval.js';

/**
 * Each face of `body` (a shown body: { id, positions, indices, faceIds, edges }) that can be drawn
 * from its points: Map face -> spline. Asks `backend.edgeFaces` along edges until every face is met.
 */
export async function loadFaceSplines(backend, body) {
    const want = new Set(body.faceIds ?? []), out = new Map(), seen = new Set();
    for (let n = 0; n < (body.edges?.length ?? 0) && seen.size < want.size; n++) {
        let faces;
        try { faces = readEdgeFaces(await backend.edgeFaces({ body: body.id, edge: n, points: [] }), 0); } catch { continue; }
        for (const f of faces) {
            if (seen.has(f.face)) continue;
            seen.add(f.face);
            if (f.spline && !f.spline.rational && untrimmed(f.spline, body, f.face)) out.set(f.face, f.spline);
        }
    }
    return out;
}

/** Whether `spline` covers face `face` of `body` exactly as shown (no trim cuts it down). */
export function untrimmed(spline, body, face) {
    const shown = meshArea(body.positions, body.indices, body.faceIds, face);
    const t = tessellate(spline, { nu: 24, nv: 24 });
    const own = meshArea(t.positions, t.indices);
    return shown > 0 && Math.abs(own - shown) <= 0.01 * Math.max(own, shown);
}

/** Whether point `q` lies within `tol` of the polyline `flat`. */
const near = (flat, q, tol) => {
    for (let i = 3; i < flat.length; i += 3) {
        const a = [flat[i - 3], flat[i - 2], flat[i - 1]], ab = [flat[i] - a[0], flat[i + 1] - a[1], flat[i + 2] - a[2]];
        const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * ab[0] + (q[1] - a[1]) * ab[1] + (q[2] - a[2]) * ab[2]) / l2)) : 0;
        if (Math.hypot(q[0] - a[0] - t * ab[0], q[1] - a[1] - t * ab[1], q[2] - a[2] - t * ab[2]) <= tol) return true;
    }
    return false;
};

/**
 * `body` drawn with `moves` ([[face, pole, [dx, dy, dz]]]) applied to the faces in `splines`, or
 * null when a move touches a face that cannot be drawn this way. Faces not moved keep their shown
 * triangles; the moved faces' own edges are replaced by their sides. Returns a body like the
 * kernel's ({ id, positions, indices, faceIds, edges }) and the moved splines by face.
 */
export function fastBody(body, splines, moves) {
    const byFace = new Map();
    for (const [face, n, by] of moves) {
        if (!splines.has(face)) return null;
        (byFace.get(face) ?? byFace.set(face, []).get(face)).push([n, by]);
    }
    const positions = [], indices = [], faceIds = [], edges = [], moved = new Map();
    // The faces that stay: their triangles as shown.
    const remap = new Map();
    for (let t = 0; t < body.indices.length / 3; t++) {
        if (byFace.has(body.faceIds[t])) continue;
        for (let k = 0; k < 3; k++) {
            const i = body.indices[3 * t + k];
            if (!remap.has(i)) { remap.set(i, positions.length / 3); positions.push(body.positions[3 * i], body.positions[3 * i + 1], body.positions[3 * i + 2]); }
            indices.push(remap.get(i));
        }
        faceIds.push(body.faceIds[t]);
    }
    // The moved faces, from their points.
    const size = Math.max(1e-6, ...[0, 1, 2].map(a => { let lo = Infinity, hi = -Infinity; for (let i = a; i < body.positions.length; i += 3) { lo = Math.min(lo, body.positions[i]); hi = Math.max(hi, body.positions[i]); } return hi - lo; }));
    const oldSides = [];
    for (const [face, list] of byFace) {
        const s = movedSpline(splines.get(face), list);
        moved.set(face, s);
        const t = tessellate(s), base = positions.length / 3;
        positions.push(...t.positions);
        for (const i of t.indices) indices.push(base + i);
        for (let k = 0; k < t.indices.length / 3; k++) faceIds.push(face);
        edges.push(...boundaries(s));
        oldSides.push(...boundaries(splines.get(face), 64));
    }
    // Edges of the faces that stay, less those that ran along a moved face.
    const tol = size * 1e-4 + 1e-6;
    for (const e of body.edges ?? []) {
        const m = Math.floor(e.length / 6) * 3;
        if (oldSides.some(side => near(side, e.slice(m, m + 3), tol * 50))) continue;
        edges.push(e);
    }
    return { body: { id: body.id, positions, indices, faceIds, edges, fast: true }, moved };
}
