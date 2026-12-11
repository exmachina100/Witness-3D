// REMESH for PolySplines (beyond Plasticity; the idea of Rhino's QuadRemesh, our own simple
// method): a scan or a messy triangle mesh is made into an even, quad-dominant cage that
// PolySplines can turn into a smooth surface. Steps: triangulate, isotropic remeshing to a target
// edge length (split long edges, collapse short ones, flip toward valence 6, relax along the
// surface and project back onto the original), then pair triangles into the squarest quads.
// Boundary vertices stay where they are (open edges keep their shape).

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const ekey = (a, b) => a < b ? `${a},${b}` : `${b},${a}`;

/** Triangles of a mesh with polygon faces (fans). */
export function triangulate({ vertices, faces }) {
  const tris = [];
  for (const f of faces) for (let i = 1; i + 1 < f.length; i++) tris.push([f[0], f[i], f[i + 1]]);
  return { vertices: vertices.map(v => [...v]), tris };
}

const area = (V, t) => len(cross(sub(V[t[1]], V[t[0]]), sub(V[t[2]], V[t[0]]))) / 2;
const normal = (V, t) => cross(sub(V[t[1]], V[t[0]]), sub(V[t[2]], V[t[0]]));

/** Edge → triangles using it, and the boundary vertices. */
function topology(tris) {
  const edges = new Map();
  tris.forEach((t, i) => { if (!t) return; for (let j = 0; j < 3; j++) { const k = ekey(t[j], t[(j + 1) % 3]); (edges.get(k) ?? edges.set(k, []).get(k)).push(i); } });
  const boundary = new Set();
  for (const [k, ts] of edges) if (ts.length !== 2) for (const v of k.split(',')) boundary.add(+v);
  return { edges, boundary };
}

/** Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestOnTriangle(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, mul(ab, d1 / (d1 - d3)));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, mul(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, mul(sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6))));
  const den = 1 / (va + vb + vc);
  return add(a, add(mul(ab, vb * den), mul(ac, vc * den)));
}

/** A grid over the original triangles for nearest-point projection. */
function projector({ vertices: V, tris }, cell) {
  const grid = new Map(), key = (i, j, k) => `${i},${j},${k}`, at = x => Math.floor(x / cell);
  tris.forEach((t, n) => {
    const ps = t.map(i => V[i]), lo = [0, 1, 2].map(d => at(Math.min(...ps.map(p => p[d])))), hi = [0, 1, 2].map(d => at(Math.max(...ps.map(p => p[d]))));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) (grid.get(key(i, j, k)) ?? grid.set(key(i, j, k), []).get(key(i, j, k))).push(n);
  });
  return p => {
    const c = p.map(at);
    let best = p, bd = Infinity;
    for (let r = 0; r <= 2 && bd === Infinity; r++) {
      for (let i = c[0] - r; i <= c[0] + r; i++) for (let j = c[1] - r; j <= c[1] + r; j++) for (let k = c[2] - r; k <= c[2] + r; k++) {
        for (const n of grid.get(key(i, j, k)) ?? []) {
          const t = tris[n], q = closestOnTriangle(p, V[t[0]], V[t[1]], V[t[2]]), d = len(sub(q, p));
          if (d < bd) { bd = d; best = q; }
        }
      }
    }
    return best;
  };
}

/** The edge length that gives about `faces` quads over the mesh's area. */
export function targetLength(mesh, faces) {
  const { vertices: V, tris } = triangulate(mesh);
  const A = tris.reduce((s, t) => s + area(V, t), 0);
  return Math.sqrt(A / Math.max(1, faces));
}

/** Isotropic remeshing of triangles to edge length L. */
export function remeshTriangles(mesh, L, { iterations = 6 } = {}) {
  const orig = triangulate(mesh);
  const V = orig.vertices.map(v => [...v]);
  let tris = orig.tris.map(t => [...t]);
  const project = projector(orig, L * 1.5);
  const hi = (4 / 3) * L, lo = (4 / 5) * L;
  for (let it = 0; it < iterations; it++) {
    // 1. Split long edges (several passes).
    for (let pass = 0; pass < 4; pass++) {
      const { edges } = topology(tris);
      const touched = new Set();
      let any = false;
      for (const [k, ts] of [...edges].sort((x, y) => { const [a1, b1] = x[0].split(',').map(Number), [a2, b2] = y[0].split(',').map(Number); return len(sub(V[a2], V[b2])) - len(sub(V[a1], V[b1])); })) {
        const [a, b] = k.split(',').map(Number);
        if (len(sub(V[a], V[b])) <= hi || ts.some(t => touched.has(t) || !tris[t])) continue;
        const m = V.push(mul(add(V[a], V[b]), 0.5)) - 1;
        for (const ti of ts) {
          const t = tris[ti], i = t.findIndex((v, j) => (v === a && t[(j + 1) % 3] === b) || (v === b && t[(j + 1) % 3] === a));
          const p = t[i], q = t[(i + 1) % 3], r = t[(i + 2) % 3];
          tris[ti] = [p, m, r];
          tris.push([m, q, r]);
          touched.add(ti); touched.add(tris.length - 1);
        }
        any = true;
      }
      if (!any) break;
    }
    // 2. Collapse short interior edges (a few passes: each pass leaves the neighbours of a collapse alone).
    for (let pass = 0; pass < 3; pass++) {
      const { edges, boundary } = topology(tris);
      const ring = new Map();
      tris.forEach((t, i) => t && t.forEach(v => (ring.get(v) ?? ring.set(v, []).get(v)).push(i)));
      const dead = new Set(), moved = new Set();
      // Boundary vertices: their two boundary neighbours, and whether they are corners (kept).
      const bn = new Map();
      for (const [k, ts] of edges) if (ts.length === 1) { const [a, b] = k.split(',').map(Number); (bn.get(a) ?? bn.set(a, []).get(a)).push(b); (bn.get(b) ?? bn.set(b, []).get(b)).push(a); }
      const corner = v => { const n = bn.get(v); if (!n || n.length !== 2) return true; const u = sub(V[n[0]], V[v]), w = sub(V[n[1]], V[v]); return dot(u, w) / ((len(u) * len(w)) || 1) > -Math.cos(Math.PI / 6); };
      for (const [k, kts] of edges) {
        let [a, b] = k.split(',').map(Number);
        if (moved.has(a) || moved.has(b)) continue;
        if (len(sub(V[a], V[b])) >= lo) continue;
        let mid;
        if (boundary.has(a) || boundary.has(b)) {
          // Along the boundary only: the edge itself open, the kept end a corner if either is one.
          if (kts.length !== 1 || !boundary.has(a) || !boundary.has(b)) continue;
          if (corner(a) && corner(b)) continue;
          if (corner(b)) [a, b] = [b, a];
          mid = V[a];
        } else mid = mul(add(V[a], V[b]), 0.5);
        const around = [...new Set([...(ring.get(a) ?? []), ...(ring.get(b) ?? [])])].filter(t => !dead.has(t));
        const after = around.map(ti => tris[ti].map(v => v === b ? a : v));
        // No long edges made, no folded triangles.
        let ok = true;
        after.forEach((t, n) => {
          if (!ok || new Set(t).size < 3) return;
          const P = t.map(v => v === a ? mid : V[v]);
          for (let j = 0; j < 3; j++) if (len(sub(P[j], P[(j + 1) % 3])) > hi) ok = false;
          const before = normal(V, tris[around[n]]), now = cross(sub(P[1], P[0]), sub(P[2], P[0]));
          if (dot(before, now) <= 0) ok = false;
        });
        if (!ok) continue;
        // Collapsing must not join two vertices that already share more than the two triangles' corners.
        const na = new Set(around.flatMap(ti => tris[ti]).filter(v => v !== a && v !== b));
        const shared = [...na].filter(v => (ring.get(a) ?? []).some(t => !dead.has(t) && tris[t].includes(v)) && (ring.get(b) ?? []).some(t => !dead.has(t) && tris[t].includes(v)));
        if (shared.length !== (kts.length === 1 ? 1 : 2)) continue;
        V[a] = mid;
        around.forEach((ti, n) => { if (new Set(after[n]).size < 3) { dead.add(ti); tris[ti] = null; } else tris[ti] = after[n]; });
        for (const ti of ring.get(b) ?? []) if (!dead.has(ti)) (ring.get(a) ?? ring.set(a, []).get(a)).push(ti);
        moved.add(a); moved.add(b);
        for (const v of na) moved.add(v);
      }
      tris = tris.filter(Boolean);
    }
    // 3. Flip edges toward valence 6 (4 on the boundary).
    {
      const { edges, boundary } = topology(tris);
      const val = new Map();
      for (const k of edges.keys()) for (const v of k.split(',')) val.set(+v, (val.get(+v) ?? 0) + 1);
      const want = v => boundary.has(v) ? 4 : 6, dev = (v, d = 0) => Math.abs((val.get(v) ?? 0) + d - want(v));
      const done = new Set();
      for (const [k, ts] of edges) {
        if (ts.length !== 2 || ts.some(t => done.has(t))) continue;
        const [a, b] = k.split(',').map(Number), t1 = tris[ts[0]], t2 = tris[ts[1]];
        const c = t1.find(v => v !== a && v !== b), d = t2.find(v => v !== a && v !== b);
        if (c === d || edges.has(ekey(c, d))) continue;
        const before = dev(a) + dev(b) + dev(c) + dev(d), after = dev(a, -1) + dev(b, -1) + dev(c, 1) + dev(d, 1);
        if (after >= before) continue;
        // Keep t1's winding: t1 has a→b or b→a.
        const i = t1.indexOf(a), forward = t1[(i + 1) % 3] === b;
        const n1 = forward ? [c, a, d] : [c, d, a], n2 = forward ? [c, d, b] : [c, b, d];
        const n0 = normal(V, t1);
        if (dot(normal(V, n1), n0) <= 0 || dot(normal(V, n2), n0) <= 0) continue;
        tris[ts[0]] = n1; tris[ts[1]] = n2;
        val.set(a, val.get(a) - 1); val.set(b, val.get(b) - 1); val.set(c, val.get(c) + 1); val.set(d, val.get(d) + 1);
        done.add(ts[0]); done.add(ts[1]);
      }
    }
    // 4. Tangential relaxation, then back onto the original surface.
    {
      const { boundary } = topology(tris);
      const nb = new Map(), vn = new Map();
      for (const t of tris) {
        const n = normal(V, t);
        for (let j = 0; j < 3; j++) {
          const v = t[j];
          (nb.get(v) ?? nb.set(v, new Set()).get(v)).add(t[(j + 1) % 3]).add(t[(j + 2) % 3]);
          vn.set(v, add(vn.get(v) ?? [0, 0, 0], n));
        }
      }
      const next = new Map();
      for (const [v, ns] of nb) {
        if (boundary.has(v)) continue;
        let c = [0, 0, 0];
        for (const w of ns) c = add(c, V[w]);
        c = mul(c, 1 / ns.size);
        const n = vn.get(v), l = len(n) || 1, u = mul(n, 1 / l), d = sub(c, V[v]);
        next.set(v, project(add(V[v], mul(sub(d, mul(u, dot(d, u))), 0.5))));
      }
      for (const [v, p] of next) V[v] = p;
    }
  }
  // Compact.
  const used = [...new Set(tris.flat())], at = new Map(used.map((v, i) => [v, i]));
  return { vertices: used.map(v => V[v]), tris: tris.map(t => t.map(v => at.get(v))) };
}

/** Pair neighbouring triangles into the squarest quads (greedy, best first); the rest stay triangles. */
export function pairQuads({ vertices: V, tris }) {
  const { edges } = topology(tris);
  const cands = [];
  for (const [k, ts] of edges) {
    if (ts.length !== 2) continue;
    const [a, b] = k.split(',').map(Number), t1 = tris[ts[0]], t2 = tris[ts[1]];
    const i = t1.indexOf(a), forward = t1[(i + 1) % 3] === b;
    const c = t1.find(v => v !== a && v !== b), d = t2.find(v => v !== a && v !== b);
    const quad = forward ? [a, d, b, c] : [b, d, a, c];
    // Quality: how far the corners are from 90 degrees, and how flat the pair is.
    let worst = 0;
    for (let j = 0; j < 4; j++) {
      const p = V[quad[j]], u = sub(V[quad[(j + 3) % 4]], p), w = sub(V[quad[(j + 1) % 4]], p);
      const cos = dot(u, w) / ((len(u) * len(w)) || 1);
      worst = Math.max(worst, Math.abs(cos));
    }
    const n1 = normal(V, t1), n2 = normal(V, t2), bend = 1 - dot(n1, n2) / ((len(n1) * len(n2)) || 1);
    if (worst < 0.8 && bend < 0.5) cands.push({ ts, quad, score: worst + bend });
  }
  cands.sort((x, y) => x.score - y.score);
  const used = new Set(), faces = [];
  for (const c of cands) if (!used.has(c.ts[0]) && !used.has(c.ts[1])) { used.add(c.ts[0]); used.add(c.ts[1]); faces.push(c.quad); }
  tris.forEach((t, i) => { if (!used.has(i)) faces.push([...t]); });
  return { vertices: V, faces };
}

/**
 * Split every face once into quads (Catmull-Clark's topology: a quad into 4, a triangle into 3),
 * new points on edge middles and face centres, put back onto the surface by `project`.
 */
export function splitToQuads({ vertices, faces }, project = p => p) {
  const V = vertices.map(v => [...v]), mids = new Map();
  const mid = (a, b) => { const k = ekey(a, b); if (!mids.has(k)) mids.set(k, V.push(project(mul(add(V[a], V[b]), 0.5))) - 1); return mids.get(k); };
  const out = [];
  for (const f of faces) {
    let c = [0, 0, 0];
    for (const v of f) c = add(c, V[v]);
    const ci = V.push(project(mul(c, 1 / f.length))) - 1;
    f.forEach((v, i) => out.push([v, mid(v, f[(i + 1) % f.length]), ci, mid(f[(i + f.length - 1) % f.length], v)]));
  }
  return { vertices: V, faces: out };
}

/**
 * REMESH: an all-quad cage of about `faces` faces from any mesh: an even quad-dominant mesh at
 * twice the edge length, then split once (so leftover triangles become quads too).
 * Returns { vertices, faces, quads, tris }.
 */
export function remesh(mesh, { faces = 400, iterations = 10 } = {}) {
  const coarse = Math.max(4, faces / 4) * 0.85;   // a triangle splits into 3 quads, a quad into 4
  const L = targetLength(mesh, coarse) / Math.sqrt(0.866);   // two equilateral triangles per quad
  const tri = remeshTriangles(mesh, L, { iterations });
  const project = projector(triangulate(mesh), L * 1.5);
  const out = splitToQuads(pairQuads(tri), project);
  return { ...out, quads: out.faces.length, tris: 0 };
}

/** An STL file (binary or ASCII) as a welded mesh { vertices, faces }; STL units taken as mm. */
export function parseStl(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const corners = [];
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const count = u8.length >= 84 ? dv.getUint32(80, true) : -1;
  if (count >= 0 && 84 + count * 50 === u8.length) {
    for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) {
      const at = 84 + t * 50 + 12 + k * 12;
      corners.push([dv.getFloat32(at, true), dv.getFloat32(at + 4, true), dv.getFloat32(at + 8, true)]);
    }
  } else {
    const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g, text = new TextDecoder().decode(u8);
    for (let m; (m = re.exec(text));) corners.push([+m[1], +m[2], +m[3]]);
  }
  if (corners.length < 3) throw new Error('no triangles found in that STL file');
  // STL is z-up like the user's coordinates; the model is y-up.
  const vertices = [], faces = [], index = new Map();
  const id = ([x, y, z]) => { const p = [x, z, -y], k = p.map(v => Math.round(v * 1e5)).join(','); if (!index.has(k)) index.set(k, vertices.push(p) - 1); return index.get(k); };
  for (let i = 0; i + 2 < corners.length; i += 3) {
    const f = [id(corners[i]), id(corners[i + 1]), id(corners[i + 2])];
    if (new Set(f).size === 3) faces.push(f);
  }
  return { vertices, faces };
}
