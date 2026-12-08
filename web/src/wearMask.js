/**
 * Edge wear and dirt without UVs (texturecraft's curvature/AO masks, rebuilt for CAD meshes).
 *
 * A CAD body's mesh is coarse on flat faces, so a per-vertex mask would smear wear across a whole
 * face. Instead every triangle corner carries, for each of the triangle's three sides, its
 * distance to that side when the side lies on a sharp convex edge (crease) or a sharp concave one
 * (cavity), and a large number otherwise. Drawn across the triangle these interpolate to the
 * fragment's distance in mm from the nearest crease side, the trick wireframe shaders use with
 * barycentric coordinates. Rounded edges (fillets) have no crease: their vertices carry the
 * surface's bend instead (1/mm, convex and concave apart), so a fillet of a radius about a third of
 * the wear width wears all over.
 *
 * The mesh comes out with its vertices unshared (three per triangle) in the same triangle order,
 * so face picking by triangle number still works; `index` is 0..n-1.
 */

/**
 * How far a fillet's bend reaches into the mask: a fillet of radius width × BEND_REACH counts as a
 * sharp edge, wider ones wear in patches, then not at all (App.js's shader uses the same number).
 */
export const BEND_REACH = 0.35;
/** Distance written for a side that is not on a crease: farther than any wear width. */
export const FAR = 1e5;
/** Normals across a side differing by more than this (degrees) make it a crease. */
export const CREASE_DEG = 12;

/**
 * @param {ArrayLike<number>} positions xyz per vertex
 * @param {ArrayLike<number>} indices three per triangle
 * @param {ArrayLike<number>} normals xyz per vertex (the smooth shading normals)
 * @returns {{position: Float32Array, normal: Float32Array, crease: Float32Array, cavity: Float32Array, bend: Float32Array, index: Uint32Array}}
 */
export function wearGeometry(positions, indices, normals) {
    const nTri = Math.floor(indices.length / 3), nV = positions.length / 3;
    const P = i => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];
    const N = i => [normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const len = a => Math.hypot(a[0], a[1], a[2]);

    // Weld by position: faces of a B-rep body share no vertices, their seams only meet in space.
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < nV; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], positions[3 * i + k]); hi[k] = Math.max(hi[k], positions[3 * i + k]); }
    const tol = Math.max(1e-6, len(sub(hi, lo)) * 1e-6);
    const weld = new Int32Array(nV), keys = new Map();
    for (let i = 0; i < nV; i++) {
        const k = `${Math.round(positions[3 * i] / tol)},${Math.round(positions[3 * i + 1] / tol)},${Math.round(positions[3 * i + 2] / tol)}`;
        if (!keys.has(k)) keys.set(k, keys.size);
        weld[i] = keys.get(k);
    }

    // Each side, by its welded ends: the triangles on it.
    const sides = new Map(), faceN = [];
    for (let t = 0; t < nTri; t++) {
        const [a, b, c] = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]];
        const n = cross(sub(P(b), P(a)), sub(P(c), P(a))), l = len(n) || 1;
        faceN.push([n[0] / l, n[1] / l, n[2] / l]);
        for (let s = 0; s < 3; s++) {
            const u = indices[3 * t + (s + 1) % 3], v = indices[3 * t + (s + 2) % 3];
            const key = weld[u] < weld[v] ? `${weld[u]}:${weld[v]}` : `${weld[v]}:${weld[u]}`;
            if (!sides.has(key)) sides.set(key, []);
            sides.get(key).push({ t, s, u, v });
        }
    }
    // Side s of triangle t (the one facing corner s): 1 convex crease, -1 concave, 0 smooth.
    const kind = new Int8Array(3 * nTri);
    const cosMax = Math.cos(CREASE_DEG * Math.PI / 180);
    for (const list of sides.values()) {
        if (list.length !== 2) continue;
        const [A, B] = list;
        // Same shading normals at both ends: one smooth surface across the side.
        const bu = weld[B.u] === weld[A.u] ? B.u : B.v, bv = bu === B.u ? B.v : B.u;
        if (Math.min(dot(N(A.u), N(bu)), dot(N(A.v), N(bv))) > cosMax) continue;
        // Convex when B's far corner lies behind A's plane.
        const far = indices[3 * B.t + B.s];
        const side = dot(sub(P(far), P(A.u)), faceN[A.t]);
        const k = Math.abs(side) < tol ? 0 : side < 0 ? 1 : -1;
        kind[3 * A.t + A.s] = k; kind[3 * B.t + B.s] = k;
    }

    // Bend at each vertex from its smooth neighbours (same face, shared vertex numbers):
    // (n_u - n_v)·(p_u - p_v) / |p_u - p_v|² is 1/r on a sphere or across a fillet of radius r.
    const vex = new Float32Array(nV), cav = new Float32Array(nV);
    for (let t = 0; t < nTri; t++) for (let s = 0; s < 3; s++) {
        const u = indices[3 * t + s], v = indices[3 * t + (s + 1) % 3];
        const d = sub(P(u), P(v)), dd = dot(d, d);
        if (!(dd > 0)) continue;
        const k = dot(sub(N(u), N(v)), d) / dd;
        for (const w of [u, v]) { if (k > vex[w]) vex[w] = k; if (-k > cav[w]) cav[w] = -k; }
    }

    const position = new Float32Array(9 * nTri), normal = new Float32Array(9 * nTri);
    const crease = new Float32Array(9 * nTri).fill(FAR), cavity = new Float32Array(9 * nTri).fill(FAR);
    const bendOut = new Float32Array(6 * nTri), index = new Uint32Array(3 * nTri);
    for (let t = 0; t < nTri; t++) {
        const ix = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]], p = ix.map(P);
        const area2 = len(cross(sub(p[1], p[0]), sub(p[2], p[0])));
        for (let j = 0; j < 3; j++) {
            const o = 3 * t + j, i = ix[j];
            index[o] = o;
            for (let k = 0; k < 3; k++) { position[3 * o + k] = positions[3 * i + k]; normal[3 * o + k] = normals[3 * i + k]; }
            bendOut[2 * o] = vex[i]; bendOut[2 * o + 1] = cav[i];
        }
        for (let s = 0; s < 3; s++) {
            const k = kind[3 * t + s];
            if (!k) continue;
            // Corner s is this far from side s; the side's own corners are on it.
            const h = area2 / (len(sub(p[(s + 1) % 3], p[(s + 2) % 3])) || 1);
            const out = k > 0 ? crease : cavity;
            for (let j = 0; j < 3; j++) out[3 * (3 * t + j) + s] = j === s ? h : 0;
        }
    }
    return { position, normal, crease, cavity, bend: bendOut, index };
}

/**
 * The wear mask the shader draws, for tests and exports: 0 clean, 1 fully worn, at `d` mm from
 * the nearest crease (or `bend` 1/mm), before the noise breaks it up.
 */
export function wearReach(d, bend, width) {
    if (!(width > 0)) return 0;
    return Math.max(0, Math.min(1, Math.max(1 - d / width, BEND_REACH * bend * width)));
}
