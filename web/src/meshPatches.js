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
export function catmullClark(mesh, { exact = false, round = false } = {}) {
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
            if (rim.length !== 2 || exact || (t.vFaces[i].length < 2 && !round)) return push(v);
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
 * `round` is Rounded Corners: a corner of an open mesh (a boundary vertex on one face) is rounded off
 * as the rest of the boundary is, instead of staying a sharp corner at the vertex (inferred from
 * the manual's one line; `exact` keeps the boundary on the vertices, so it wins).
 */
export function polySplines(mesh, { exact = false, merge = false, round = false } = {}) {
    if (!mesh.faces.length) throw new Error('the mesh has no faces');
    if (mesh.faces.some(f => f.length !== 4)) mesh = catmullClark(mesh, { exact, round });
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
        if (exact || rim.length !== 2 || (t.vFaces[v].length < 2 && !round)) return vertices[v];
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
    const patches = faces.map((f, fi) => {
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
    return merge ? mergePatches(mesh, t, patches) : patches;
}

/** Merge Patches: quads laid out as a grid, with every vertex inside the grid regular (four quads
 *  round it, not on the boundary), become one B-spline surface; its inner knots are taken out as
 *  far as the shape allows (to curvature continuity where the mesh is regular), so its control
 *  points are a clean grid. Grids are grown greedily from each quad not yet used. */
function mergePatches(mesh, t, patches) {
    const { faces } = mesh, used = new Set(), out = [];
    // The quad across edge k (from f[k] to f[k + 1]) of face fi, and that edge's index in it.
    const across = (fi, k) => {
        const f = faces[fi], v = f[k % 4], w = f[(k + 1) % 4];
        const e = t.edges.get(ekey(v, w));
        if (e.faces.length !== 2) return null;
        const g = e.faces[0] === fi ? e.faces[1] : e.faces[0];
        const j = faces[g].findIndex((x, i) => x === w && faces[g][(i + 1) % 4] === v);
        return j < 0 || g === fi ? null : { g, j };
    };
    // A cell is a quad and its turn ρ: corner ρ at the grid's (0, 0) side, edge ρ along +u.
    const step = ({ f, r }, dir) => {
        const n = across(f, r + dir);
        if (!n) return null;
        return { f: n.g, r: [(n.j + 2) % 4, (n.j + 1) % 4, n.j, (n.j + 3) % 4][dir] };
    };
    const corner = ({ f, r }, k) => faces[f][(r + k) % 4];
    const regular = v => !t.rim[v].length && t.vEdges[v].size === 4 && t.vFaces[v].length === 4;
    for (let seed = 0; seed < faces.length; seed++) {
        if (used.has(seed)) continue;
        let grid = [[{ f: seed, r: 0 }]];
        // Rows are v, columns u. Try to add a column or row on each side until none fits.
        const fits = g => {
            const seen = new Set();
            for (const row of g) for (const c of row) { if (!c || used.has(c.f) || seen.has(c.f)) return false; seen.add(c.f); }
            const h = g.length, w = g[0].length;
            for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) {
                if (j + 1 < w) { const n = step(g[i][j], 1); if (!n || n.f !== g[i][j + 1].f || n.r !== g[i][j + 1].r) return false; }
                if (i + 1 < h) { const n = step(g[i][j], 2); if (!n || n.f !== g[i + 1][j].f || n.r !== g[i + 1][j].r) return false; }
                if (i + 1 < h && j + 1 < w && !regular(corner(g[i][j], 2))) return false;
            }
            return true;
        };
        for (let grew = true; grew;) {
            grew = false;
            const tries = [
                () => grid.map(row => [...row, step(row[row.length - 1], 1)]),
                () => [...grid, grid[grid.length - 1].map(c => step(c, 2))],
                () => grid.map(row => [step(row[0], 3), ...row]),
                () => [grid[0].map(c => step(c, 0)), ...grid],
            ];
            for (const next of tries) {
                const g = next();
                if (g.every(row => row.every(Boolean)) && fits(g)) { grid = g; grew = true; }
            }
        }
        for (const row of grid) for (const c of row) used.add(c.f);
        out.push(grid.length * grid[0].length === 1 && grid[0][0].r === 0 ? patches[seed] : gridSurface(grid, patches));
    }
    return out;
}

/** Poles of a Bezier patch seen from its corner ρ (u along that corner's edge). */
function turned(P, r) {
    let Q = P;
    for (let k = 0; k < r; k++) Q = [0, 1, 2, 3].map(a => [0, 1, 2, 3].map(b => Q[3 - b][a]));
    return Q;
}

/** One B-spline surface through a grid of cells' Bezier patches, inner knots removed where they
 *  can be within 0.0001 mm. */
function gridSurface(grid, patches) {
    const h = grid.length, w = grid[0].length;
    const poles = Array.from({ length: 3 * w + 1 }, () => []);
    grid.forEach((row, i) => row.forEach((c, j) => {
        const P = turned(patches[c.f].poles, c.r);
        for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) poles[3 * j + a][3 * i + b] = P[a][b];
    }));
    let s = { degree: [3, 3], uKnots: clamp(w), vKnots: clamp(h), poles };
    s = removeKnots(s, 'u');
    s = removeKnots(s, 'v');
    return s;
}

/** Knots 0 0 0 0 1 1 1 2 2 2 ... n n n n: Bezier pieces joined. */
function clamp(n) {
    const k = [0];
    for (let i = 0; i <= n; i++) k.push(i, i, i);
    k.push(n);
    return k;
}

const TOL = 1e-4;

/** Each inner knot along `dir` taken out as often as every row of poles allows within TOL (The
 *  NURBS Book's knot removal, one at a time). */
function removeKnots(s, dir) {
    let U = dir === 'u' ? s.uKnots.slice() : s.vKnots.slice();
    // Rows: curves along dir. For u, curve k is poles[*][k].
    let rows = dir === 'u' ? s.poles[0].map((_, k) => s.poles.map(col => col[k])) : s.poles.map(col => col.slice());
    const p = 3, inner = [...new Set(U)].slice(1, -1);
    for (const u of inner) {
        for (let times = 0; times < 2; times++) {
            const r = U.lastIndexOf(u);
            const mult = U.filter(x => x === u).length;
            const next = rows.map(P => removeOnce(U, p, P, r, mult));
            if (next.some(n => !n)) break;
            rows = next;
            U = [...U.slice(0, r), ...U.slice(r + 1)];
        }
    }
    const poles = dir === 'u' ? rows[0].map((_, i) => rows.map(P => P[i])) : rows;
    return dir === 'u' ? { ...s, uKnots: U, poles } : { ...s, vKnots: U, poles };
}

const lerp3 = (a, b, x) => [a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x, a[2] + (b[2] - a[2]) * x];

/** Poles of the curve (knots U, degree p, poles P) with knot U[r] (multiplicity s) taken out once,
 *  or null when the curve would move by more than TOL. */
function removeOnce(U, p, P, r, s) {
    const u = U[r], n = P.length - 1, ord = p + 1, first = r - p, last = r - s, off = first - 1;
    const temp = [];
    temp[0] = P[off];
    temp[last + 1 - off] = P[last + 1];
    let i = first, j = last, ii = 1, jj = last - off;
    while (j - i > 0) {
        const ai = (u - U[i]) / (U[i + ord] - U[i]), aj = (u - U[j]) / (U[j + ord] - U[j]);
        temp[ii] = scale(add(P[i], scale(temp[ii - 1], -(1 - ai))), 1 / ai);
        temp[jj] = scale(add(P[j], scale(temp[jj + 1], -aj)), 1 / (1 - aj));
        i++; ii++; j--; jj--;
    }
    let ok;
    if (j - i < 0) ok = Math.hypot(...add(temp[ii - 1], scale(temp[jj + 1], -1))) <= TOL;
    else {
        const ai = (u - U[i]) / (U[i + ord] - U[i]);
        ok = Math.hypot(...add(P[i], scale(lerp3(temp[ii - 1], temp[ii + 1], ai), -1))) <= TOL;
    }
    if (!ok) return null;
    const Q = P.slice();
    i = first; j = last;
    while (j - i > 0) { Q[i] = temp[i - off]; Q[j] = temp[j - off]; i++; j--; }
    const fout = (2 * r - s - p) >> 1;
    Q.splice(fout, 1);
    return Q;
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
