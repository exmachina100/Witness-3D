// Print Check (beyond Plasticity; plan item 1, after Serpentine3D's printcheck idea): what a slicer
// cares about, checked on the meshes about to be exported. Pure: meshes in, a report out.
//
// Meshes are { name, positions, indices } in the viewport's coordinates (millimetres, y up), as
// backend.meshBodies gives them. The report lists, per mesh and in total:
//   watertight   every edge shared by exactly two triangles (after welding coincident corners)
//   manifold     no edge shared by more than two
//   overhang     the share of surface area facing down past the overhang angle (measured from
//                vertical, so 45° flags faces leaning out further than 45°), leaving out faces lying
//                on the build plate (the lowest point)
//   thinnest     the shortest inward distance from a face to the other side of the solid, sampled
//                over the faces, with the triangles that fall under the minimum wall
//   size         the bounding box in the user's axes (x, y back, z up)

import { weld } from './meshExport.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(a[0], a[1], a[2]);

/** Distance along unit `d` from `o` to triangle (a, b, c), or Infinity (Möller–Trumbore). */
function rayTri(o, d, a, b, c) {
    const e1 = sub(b, a), e2 = sub(c, a), p = cross(d, e2), det = dot(e1, p);
    if (Math.abs(det) < 1e-12) return Infinity;
    const inv = 1 / det, s = sub(o, a), u = dot(s, p) * inv;
    if (u < 0 || u > 1) return Infinity;
    const q = cross(s, e1), v = dot(d, q) * inv;
    if (v < 0 || u + v > 1) return Infinity;
    const t = dot(e2, q) * inv;
    return t > 1e-6 ? t : Infinity;
}

/** The report for one mesh. */
function checkMesh(mesh, { minWall, overhang, samples, plate }) {
    const w = weld(mesh, 1e-4), P = w.positions, I = w.indices, T = I.length / 3;
    const pt = i => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
    const edges = new Map();
    for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) {
        const a = I[3 * t + k], b = I[3 * t + (k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    let open = 0, nonManifold = 0;
    for (const n of edges.values()) { if (n === 1) open++; else if (n > 2) nonManifold++; }
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); }
    const tris = [], cosOver = Math.cos((90 - overhang) * Math.PI / 180);
    let area = 0, overArea = 0, degenerate = 0;
    const overTris = [];
    for (let t = 0; t < T; t++) {
        const a = pt(I[3 * t]), b = pt(I[3 * t + 1]), c = pt(I[3 * t + 2]), n = cross(sub(b, a), sub(c, a)), A = len(n) / 2;
        if (A < 1e-10) { degenerate++; continue; }
        const u = n.map(v => v / (2 * A)), mid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
        tris.push({ t, a, b, c, n: u, mid, A });
        area += A;
        // Down is -y (the model's up is y). On the plate: every corner at the lowest height of them all.
        const onPlate = Math.max(a[1], b[1], c[1]) - plate < 1e-3;
        if (-u[1] > cosOver && !onPlate) { overArea += A; overTris.push(t); }
    }
    // Thinnest wall: from sampled faces (largest first, then spread), straight in along the normal to
    // the nearest other face. Only meaningful on a closed mesh.
    let thinnest = Infinity;
    const thinTris = [];
    if (!open && tris.length) {
        const order = [...tris].sort((x, y) => y.A - x.A);
        const step = Math.max(1, Math.floor(order.length / samples));
        const picked = order.filter((_, i) => i % step === 0).slice(0, samples);
        for (const f of picked) {
            const d = f.n.map(v => -v);
            let best = Infinity;
            for (const g of tris) if (g !== f && dot(g.n, f.n) < 0.5) best = Math.min(best, rayTri(f.mid, d, g.a, g.b, g.c));
            if (best < thinnest) thinnest = best;
            if (best < minWall) thinTris.push(f.t);
        }
    }
    return {
        name: mesh.name, triangles: T, watertight: open === 0, openEdges: open, manifold: nonManifold === 0, nonManifoldEdges: nonManifold, degenerate,
        overhang: area ? overArea / area : 0, overTris, thinnest: Number.isFinite(thinnest) ? thinnest : null, thinTris,
        // User axes: x, y back (model -z), z up (model y).
        size: [hi[0] - lo[0], hi[2] - lo[2], hi[1] - lo[1]], positions: w.positions, indices: w.indices,
    };
}

/**
 * Print Check over `meshes`. Options: minWall (mm, 1), overhang (degrees from vertical, 45),
 * samples (faces tried for wall thickness per mesh, 400). Returns { meshes: [...], ok, lines }
 * where `lines` are [status, label, value] rows for the dialog (status 'ok' | 'warn' | 'bad').
 */
export function printCheck(meshes, { minWall = 1, overhang = 45, samples = 400 } = {}) {
    let plate = Infinity;
    for (const m of meshes) for (let i = 1; i < m.positions.length; i += 3) plate = Math.min(plate, m.positions[i]);
    const each = meshes.map(m => checkMesh(m, { minWall, overhang, samples, plate }));
    const tight = each.filter(m => m.watertight).length, manifold = each.every(m => m.manifold);
    const area = each.reduce((s, m) => s + 1, 0);
    const over = each.length ? Math.max(...each.map(m => m.overhang)) : 0;
    const walls = each.map(m => m.thinnest).filter(v => v != null), thin = walls.length ? Math.min(...walls) : null;
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const m of each) for (let i = 0; i < m.positions.length; i += 3) {
        const p = [m.positions[i], -m.positions[i + 2], m.positions[i + 1]];
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    }
    const size = each.length ? hi.map((v, k) => v - lo[k]) : [0, 0, 0];
    const f = v => (Math.round(v * 10) / 10).toString();
    const lines = [
        [tight === each.length ? 'ok' : 'bad', 'WATERTIGHT', `${tight} / ${area}`],
        [manifold ? 'ok' : 'bad', 'MANIFOLD', manifold ? 'YES' : `${each.reduce((s, m) => s + m.nonManifoldEdges, 0)} EDGES`],
        [over > 0.2 ? 'bad' : over > 0.02 ? 'warn' : 'ok', `OVERHANG > ${overhang}°`, `${Math.round(over * 100)} %`],
        [thin == null ? 'warn' : thin < minWall ? 'bad' : 'ok', 'THINNEST WALL', thin == null ? 'NOT CLOSED' : `${thin.toFixed(2)} MM`],
        ['ok', 'SIZE', `${f(size[0])} × ${f(size[1])} × ${f(size[2])} MM`],
    ];
    return { meshes: each, ok: lines.every(l => l[0] === 'ok'), lines };
}
