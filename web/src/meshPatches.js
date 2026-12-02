// Plasticity's PolySplines (2026.1): a mesh turned into an untrimmed spline surface, one bicubic
// patch per quad, joined into a sheet (a solid when the mesh is closed). Pure maths, shared by
// both builds: the patches go to the kernel as spline sheets (splineSheet.js / w3d_spline_sheet).
//
// The patches are Catmull-Clark's limit surface where the mesh is regular (every vertex has four
// quads round it), so they meet with curvature continuity there, and its bicubic approximation
// round other vertices (Loop and Schaefer's: corners at the limit positions, edge points shared by
// the two quads on the edge), so they always meet without gaps. A mesh with triangles or n-gons is
// subdivided once first, which leaves only quads. Open edges follow the cubic B-spline of the
// boundary, or pass through its vertices with Interpolate Boundary Exactly.

/** The largest mesh taken, in faces after any subdivision: each is a face of the result. */
export const MAX_PATCHES = 4000;

/** An OBJ file's vertices and faces: { vertices: [[x, y, z]], faces: [[i, ...]] } (0-based). */
export function parseObj(text) {
    const vertices = [], faces = [];
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (line.startsWith('v ')) {
            const [x, y, z] = line.slice(2).trim().split(/\s+/).map(Number);
            if (![x, y, z].every(Number.isFinite)) throw new Error('the OBJ file has a vertex that is not three numbers');
            vertices.push([x, y, z]);
        } else if (line.startsWith('f ')) {
            const face = line.slice(2).trim().split(/\s+/).map(t => {
                const i = parseInt(t.split('/')[0], 10);
                return i < 0 ? vertices.length + i : i - 1;
            });
            if (face.some(i => !(i >= 0 && i < vertices.length))) throw new Error('the OBJ file has a face with a missing vertex');
            faces.push(face);
        }
    }
    if (!faces.length) throw new Error('the OBJ file has no faces');
    return weld({ vertices, faces });
}

/** Vertices at the same place made one (OBJ writers often split them by normals or UVs), unused
 *  ones dropped, repeated corners and faces of under three corners left out. */
export function weld({ vertices, faces }, tol = 1e-6) {
    const out = [], index = new Map(), map = [];
    const key = p => p.map(x => Math.round(x / tol)).join(',');
    const used = new Set(faces.flat());
    vertices.forEach((p, i) => {
        if (!used.has(i)) return;
        const k = key(p);
        if (!index.has(k)) { index.set(k, out.length); out.push(p.slice()); }
        map[i] = index.get(k);
    });
    const fs = [];
    for (const f of faces) {
        const g = f.map(i => map[i]).filter((v, j, a) => v !== a[(j + 1) % a.length]);
        if (g.length >= 3) fs.push(g);
    }
    return { vertices: out, faces: fs };
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const sum = ps => ps.reduce(add, [0, 0, 0]);
const mean = ps => scale(sum(ps), 1 / ps.length);
const ekey = (a, b) => a < b ? `${a},${b}` : `${b},${a}`;

/** Edges with the faces on them, each vertex's edges and faces, and the open (boundary) edges. */
function topology({ vertices, faces }) {
    const edges = new Map(), vEdges = vertices.map(() => new Set()), vFaces = vertices.map(() => []);
    faces.forEach((f, fi) => f.forEach((v, j) => {
        const w = f[(j + 1) % f.length], k = ekey(v, w);
        if (!edges.has(k)) edges.set(k, { a: Math.min(v, w), b: Math.max(v, w), faces: [] });
        edges.get(k).faces.push(fi);
        vEdges[v].add(w); vEdges[w].add(v);
        vFaces[v].push(fi);
    }));
    for (const e of edges.values()) if (e.faces.length > 2) throw new Error('the mesh has an edge shared by more than two faces');
    const open = (v, w) => edges.get(ekey(v, w)).faces.length === 1;
    // Each vertex's neighbours along open edges: two on a plain boundary, none inside.
    const rim = vertices.map((_, v) => [...vEdges[v]].filter(w => open(v, w)));
    return { edges, vEdges, vFaces, open, rim };
}

/** One Catmull-Clark step: every face split into quads round its centre. With `exact`, points on
 *  open edges stay on the mesh's boundary polygon. */
export function catmullClark(mesh, { exact = false } = {}) {
    const { vertices, faces } = mesh, t = topology(mesh);
    const fp = faces.map(f => mean(f.map(i => vertices[i])));
    const out = [], ep = new Map();
    const push = p => out.push(p) - 1;
    for (const [k, e] of t.edges) {
        const mid = mean([vertices[e.a], vertices[e.b]]);
        ep.set(k, push(e.faces.length === 2 ? mean([vertices[e.a], vertices[e.b], fp[e.faces[0]], fp[e.faces[1]]]) : mid));
    }
    const vp = vertices.map((v, i) => {
        const rim = t.rim[i];
        if (rim.length) {
            if (rim.length !== 2 || exact || t.vFaces[i].length < 2) return push(v);
            return push(scale(add(add(vertices[rim[0]], vertices[rim[1]]), scale(v, 6)), 1 / 8));
        }
        const n = t.vEdges[i].size;
        const F = mean(t.vFaces[i].map(f => fp[f]));
        const R = mean([...t.vEdges[i]].map(w => mean([v, vertices[w]])));
        return push(scale(add(add(F, scale(R, 2)), scale(v, n - 3)), 1 / n));
    });
    const fi = fp.map(p => push(p));
    const quads = [];
    faces.forEach((f, k) => f.forEach((v, j) => {
        const next = f[(j + 1) % f.length], prev = f[(j + f.length - 1) % f.length];
        quads.push([vp[v], ep.get(ekey(v, next)), fi[k], ep.get(ekey(prev, v))]);
    }));
    return { vertices: out, faces: quads };
}

/**
 * Plasticity's PolySplines on `mesh` ({ vertices, faces }): one bicubic Bezier patch per quad,
 * as { degree, uKnots, vKnots, poles } (poles[i][j], i along the face's first edge). A mesh with
 * other faces than quads is subdivided once first. `exact` is Interpolate Boundary Exactly.
 */
export function polySplines(mesh, { exact = false } = {}) {
    if (!mesh.faces.length) throw new Error('the mesh has no faces');
    if (mesh.faces.some(f => f.length !== 4)) mesh = catmullClark(mesh, { exact });
    if (mesh.faces.length > MAX_PATCHES) throw new Error(`the mesh makes ${mesh.faces.length} patches; PolySplines takes up to ${MAX_PATCHES}`);
    const { vertices, faces } = mesh, t = topology(mesh);
    const isRim = v => t.rim[v].length > 0;
    // Loop and Schaefer's interior point of face `fi` at its corner `j`.
    const inner = new Map();
    const interior = (fi, j) => {
        const k = `${fi}:${j}`;
        if (inner.has(k)) return inner.get(k);
        const f = faces[fi], v = f[j], a = f[(j + 1) % 4], c = f[(j + 2) % 4], b = f[(j + 3) % 4];
        const n = isRim(v) ? 2 * t.vFaces[v].length : t.vEdges[v].size;
        const p = scale(add(add(scale(vertices[v], n), scale(add(vertices[a], vertices[b]), 2)), vertices[c]), 1 / (n + 5));
        inner.set(k, p);
        return p;
    };
    const cornerOf = (fi, v) => faces[fi].indexOf(v);
    const corner = v => {
        const rim = t.rim[v];
        if (!rim.length) return mean(t.vFaces[v].map(fi => interior(fi, cornerOf(fi, v))));
        if (exact || rim.length !== 2 || t.vFaces[v].length < 2) return vertices[v];
        return scale(add(add(vertices[rim[0]], vertices[rim[1]]), scale(vertices[v], 4)), 1 / 6);
    };
    // The control point of edge v-w nearer v, as face `fi` sees it.
    const edgePoint = (fi, v, w) => {
        const e = t.edges.get(ekey(v, w));
        if (e.faces.length === 2) {
            const g = e.faces[0] === fi ? e.faces[1] : e.faces[0];
            return mean([interior(fi, cornerOf(fi, v)), interior(g, cornerOf(g, v))]);
        }
        const rim = t.rim[v], other = rim.length === 2 && t.vFaces[v].length >= 2 ? rim.find(x => x !== w) : undefined;
        if (exact && other !== undefined) return add(vertices[v], scale(add(vertices[w], scale(vertices[other], -1)), 1 / 6));
        return scale(add(scale(vertices[v], 2), vertices[w]), 1 / 3);
    };
    const knots = [0, 0, 0, 0, 1, 1, 1, 1];
    return faces.map((f, fi) => {
        const [v0, v1, v2, v3] = f;
        const P = [[], [], [], []];
        P[0][0] = corner(v0); P[3][0] = corner(v1); P[3][3] = corner(v2); P[0][3] = corner(v3);
        P[1][1] = interior(fi, 0); P[2][1] = interior(fi, 1); P[2][2] = interior(fi, 2); P[1][2] = interior(fi, 3);
        P[1][0] = edgePoint(fi, v0, v1); P[2][0] = edgePoint(fi, v1, v0);
        P[3][1] = edgePoint(fi, v1, v2); P[3][2] = edgePoint(fi, v2, v1);
        P[2][3] = edgePoint(fi, v2, v3); P[1][3] = edgePoint(fi, v3, v2);
        P[0][2] = edgePoint(fi, v3, v0); P[0][1] = edgePoint(fi, v0, v3);
        return { degree: [3, 3], uKnots: knots, vKnots: knots, poles: P };
    });
}

/** A box's cage as a quad mesh, for tests: corners at ±s. */
export function boxMesh(s = 10) {
    const vertices = [];
    for (const x of [-s, s]) for (const y of [-s, s]) for (const z of [-s, s]) vertices.push([x, y, z]);
    const id = (x, y, z) => x * 4 + y * 2 + z;
    const faces = [
        [id(0, 0, 0), id(0, 0, 1), id(0, 1, 1), id(0, 1, 0)], [id(1, 0, 0), id(1, 1, 0), id(1, 1, 1), id(1, 0, 1)],
        [id(0, 0, 0), id(1, 0, 0), id(1, 0, 1), id(0, 0, 1)], [id(0, 1, 0), id(0, 1, 1), id(1, 1, 1), id(1, 1, 0)],
        [id(0, 0, 0), id(0, 1, 0), id(1, 1, 0), id(1, 0, 0)], [id(0, 0, 1), id(1, 0, 1), id(1, 1, 1), id(0, 1, 1)],
    ];
    return { vertices, faces };
}
