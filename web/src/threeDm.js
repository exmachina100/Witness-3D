// Rhino .3dm files through rhino3dm (McNeel's openNURBS for JavaScript, MIT). Pure given the
// loaded `rhino` module: the app loads it on demand (loadRhino), tests pass one in.
//
// Import: curves as NURBS curves; breps whose faces are all untrimmed as joined B-spline sheets
// (rational surfaces such as spheres refitted as bicubic within a checked tolerance); trimmed breps
// as their saved render meshes (faceted) or, without one, their edges as curves; meshes as faceted
// bodies; point clouds as reference clouds. Export: bodies as meshes, curves as NURBS curves, point
// clouds. Rhino is z-up like the user's coordinates; the model is y-up.

const UNIT_MM = { 0: 1, 1: 0.001, 2: 1, 3: 10, 4: 1000, 5: 1e6, 6: 2.54e-5, 7: 0.0254, 8: 25.4, 9: 304.8, 10: 1609344, 13: 1e-6, 14: 100, 19: 914.4 };
const rhinoUnit = v => Number(v?.value ?? v);
/** Millimetres per unit of a Rhino UnitSystem value (unknown ones count as mm). */
export const unitScale = v => UNIT_MM[rhinoUnit(v)] ?? 1;

/** Load rhino3dm (about 10 MB of WebAssembly) the first time a .3dm is used. */
let loading = null;
export function loadRhino() {
  loading ??= import('rhino3dm').then(m => (m.default ?? m)());
  return loading;
}

const toModel = (p, s) => [p.X * s, p.Z * s, -p.Y * s];
// openNURBS control points are homogeneous (x w, y w, z w, w).
const euclid = c => { const w = c.Weight || 1; return { X: c.X / w, Y: c.Y / w, Z: c.Z / w }; };
const fromModel = ([x, y, z]) => ({ X: x, Y: -z, Z: y });

/** Full knot vector (as this app keeps them) from Rhino's, which leaves out the two end knots. */
const fullKnots = list => { const k = [...list]; return [k[0], ...k, k[k.length - 1]]; };

/** A NURBS curve as { degree, poles (model), weights, knots (full) }. */
export function curveData(n, s = 1) {
  const pts = [...n.points];
  return { degree: n.degree, poles: pts.map(p => toModel(euclid(p), s)), weights: pts.map(p => p.Weight ?? 1), knots: fullKnots(n.knots) };
}

/** A NURBS surface as { du, dv, uKnots, vKnots, poles[i][j] (model), weights[i][j], rational }. */
export function surfaceData(ns, s = 1) {
  const cu = ns.points.countU, cv = ns.points.countV, poles = [], weights = [];
  for (let i = 0; i < cu; i++) {
    poles.push([]); weights.push([]);
    for (let j = 0; j < cv; j++) { const c = ns.points.getControlPoint(i, j); poles[i].push(toModel(euclid(c), s)); weights[i].push(c.Weight ?? 1); }
  }
  return { du: ns.orderU - 1, dv: ns.orderV - 1, uKnots: fullKnots(ns.knotsU), vKnots: fullKnots(ns.knotsV), poles, weights, rational: !!ns.isRational && weights.flat().some(w => Math.abs(w - 1) > 1e-12) };
}

/** B-spline basis functions of degree p at t: { first, values } (NURBS Book A2.2). */
function basis(knots, p, t) {
  const n = knots.length - p - 2;
  let k = p;
  if (t >= knots[n + 1]) k = n; else while (k < n && !(t >= knots[k] && t < knots[k + 1])) k++;
  const N = [1], left = [], right = [];
  for (let j = 1; j <= p; j++) {
    left[j] = t - knots[k + 1 - j]; right[j] = knots[k + j] - t;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const den = right[r + 1] + left[j - r], temp = den ? N[r] / den : 0;
      N[r] = saved + right[r + 1] * temp;
      saved = left[j - r] * temp;
    }
    N[j] = saved;
  }
  return { first: k - p, values: N };
}

/** A point of a (rational) surface from surfaceData at (u, v). */
export function surfacePoint(S, u, v) {
  const bu = basis(S.uKnots, S.du, u), bv = basis(S.vKnots, S.dv, v), out = [0, 0, 0];
  let w = 0;
  bu.values.forEach((a, i) => bv.values.forEach((b, j) => {
    const ii = bu.first + i, jj = bv.first + j, ww = a * b * S.weights[ii][jj], P = S.poles[ii][jj];
    out[0] += ww * P[0]; out[1] += ww * P[1]; out[2] += ww * P[2]; w += ww;
  }));
  return out.map(c => c / w);
}

/** Solve A x = B (B with several columns) by Gaussian elimination with partial pivoting. */
function solve(A, B) {
  const n = A.length, M = A.map((r, i) => [...r, ...B[i]]), m = B[0].length;
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) if (r !== c && M[r][c]) { const f = M[r][c] / M[c][c]; for (let k = c; k < n + m; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r.slice(n).map(x => x / M[i][i]));
}

/** Cubic interpolation knots and the basis matrix for parameters `ts` (averaging, NURBS Book 9.8). */
function interpSetup(ts, p = 3) {
  const n = ts.length;
  const knots = [...Array(p + 1).fill(ts[0])];
  for (let j = 1; j < n - p; j++) { let s = 0; for (let i = j; i < j + p; i++) s += ts[i]; knots.push(s / p); }
  knots.push(...Array(p + 1).fill(ts[n - 1]));
  const A = ts.map(t => { const row = Array(n).fill(0), b = basis(knots, p, t); b.values.forEach((v, i) => { row[b.first + i] = v; }); return row; });
  return { knots, A };
}

/**
 * A rational surface as a bicubic B-spline through a grid of its points (tensor-product
 * interpolation), and the largest distance from the original at the cells' middles.
 */
export const domain = S => [[S.uKnots[S.du], S.uKnots[S.uKnots.length - S.du - 1]], [S.vKnots[S.dv], S.vKnots[S.vKnots.length - S.dv - 1]]];
export function refitRational(S, { grid = null, u = null, v = null } = {}) {
  const cu = S.poles.length, cv = S.poles[0].length;
  const m = grid ?? Math.min(41, Math.max(9, 4 * cu)), n = grid ?? Math.min(41, Math.max(9, 4 * cv));
  const [U0, V0] = domain(S), [u0, u1] = u ?? U0, [v0, v1] = v ?? V0;
  const us = Array.from({ length: m }, (_, a) => u0 + (u1 - u0) * a / (m - 1)), vs = Array.from({ length: n }, (_, b) => v0 + (v1 - v0) * b / (n - 1));
  const Q = us.map(u => vs.map(v => surfacePoint(S, u, v)));
  const U = interpSetup(us), V = interpSetup(vs);
  // Rows first (along v for each u), then columns.
  const R = Q.map(row => solve(V.A, row));
  const poles = Array.from({ length: m }, () => Array(n));
  for (let j = 0; j < n; j++) { const col = solve(U.A, R.map(r => r[j])); for (let i = 0; i < m; i++) poles[i][j] = col[i]; }
  const fit = { du: 3, dv: 3, uKnots: U.knots, vKnots: V.knots, poles, weights: poles.map(r => r.map(() => 1)) };
  let dev = 0;
  for (let a = 0; a < m - 1; a++) for (let b = 0; b < n - 1; b++) {
    const u = (us[a] + us[a + 1]) / 2, v = (vs[b] + vs[b + 1]) / 2;
    const p = surfacePoint(S, u, v), q = surfacePoint(fit, u, v);
    dev = Math.max(dev, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  }
  return { fit, deviation: dev };
}

/** Whether the surface closes on itself across u and across v (first and last pole rows meet). */
export function closedDirections(S) {
  const P = S.poles, near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-7 * (1 + Math.hypot(...a));
  const cu = P[0].every((p, j) => near(p, P.at(-1)[j])) && !P[0].every(p => near(p, P[0][0]));
  const cv = P.every(row => near(row[0], row.at(-1))) && !P.map(r => r[0]).every(p => near(p, P[0][0]));
  return [cu, cv];
}

/** Surface data as the flat numbers of the kernels' spline sheet. */
export const sheetNumbers = S => [S.du, S.dv, S.poles.length, S.poles[0].length, S.uKnots.length, S.vKnots.length, ...S.uKnots, ...S.vKnots, ...S.poles.flat(2)];

const kindOf = g => g?.constructor?.name ?? '';

/** A Rhino mesh as { vertices (model), faces }. */
function meshData(g, s) {
  const vertices = [], faces = [];
  for (let i = 0; i < g.vertices.count; i++) vertices.push(toModel(g.vertices.get(i), s));
  for (let i = 0; i < g.faces.count; i++) { const f = g.faces.get(i); faces.push(f.C === f.D ? [f.A, f.B, f.C] : [f.A, f.B, f.C, f.D]); }
  return { vertices, faces };
}
const joinMeshes = list => {
  const out = { vertices: [], faces: [] };
  for (const m of list) { const o = out.vertices.length; out.vertices.push(...m.vertices); out.faces.push(...m.faces.map(f => f.map(i => i + o))); }
  return out;
};

/**
 * Read a .3dm file. Returns { unit, scale, bodies: [{ name, layer, sheets: [numbers...] } |
 * { name, layer, mesh }], curves: [{ name, layer, nurbs }], clouds: [{ name, positions (user),
 * colors }], notes: [text] }.
 */
export function readThreeDm(rhino, bytes, { tolerance = 0.01 } = {}) {
  const doc = rhino.File3dm.fromByteArray(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  if (!doc) throw new Error('that is not a Rhino .3dm file this reader understands');
  const s = unitScale(doc.settings.modelUnitSystem);
  const layers = [];
  for (let i = 0; i < doc.layers.count; i++) { const l = doc.layers.get(i); layers.push(l.fullPath || l.name || ''); }
  const out = { scale: s, bodies: [], curves: [], clouds: [], notes: [] };
  const skipped = new Map(), note = k => skipped.set(k, (skipped.get(k) ?? 0) + 1);
  let refitted = 0, worst = 0, trimmedMeshed = 0, trimmedEdges = 0;
  const curveOf = c => { const n = c.toNurbsCurve?.(); return n ? curveData(n, s) : null; };
  for (const o of doc.objects) {
    const a = o.attributes, name = a?.name || '', layer = layers[a?.layerIndex] ?? '';
    let g = o.geometry, k = kindOf(g);
    if (k === 'Extrusion') { g = g.toBrep(true); k = 'Brep'; }
    if (/Surface$/.test(k) && g.toNurbsSurface) { g = rhino.Brep.createFromSurface(g); k = 'Brep'; }
    if (/Curve$/.test(k)) { const c = curveOf(g); if (c) out.curves.push({ name, layer, nurbs: c }); else note(k); continue; }
    if (k === 'Mesh') { out.bodies.push({ name, layer, mesh: meshData(g, s) }); continue; }
    if (k === 'PointCloud') {
      const pts = g.getPoints(), cols = g.getColors?.() ?? [];
      const positions = new Float32Array(pts.length * 3), colors = cols.length === pts.length ? new Uint8Array(pts.length * 3) : null;
      pts.forEach((p, i) => { positions.set([p.X * s, p.Y * s, p.Z * s], i * 3); if (colors) colors.set([cols[i].r, cols[i].g, cols[i].b], i * 3); });
      out.clouds.push({ name: name || 'Point cloud', positions, colors, total: pts.length });
      continue;
    }
    if (k === 'Point') { const p = g.location; out.clouds.push({ name: name || 'Point', positions: new Float32Array([p.X * s, p.Y * s, p.Z * s]), colors: null, total: 1 }); continue; }
    if (k !== 'Brep') { note(k || 'object'); continue; }
    const faces = [...g.faces];
    // A face is untrimmed when the brep has one face that is its surface, or each face's own trim
    // follows its surface's edges; openNURBS says so per face with isSurface.
    if (faces.length && faces.every(f => f.isSurface)) {
      const sheets = faces.flatMap(f => {
        const S = surfaceData(f.toNurbsSurface(), s);
        // A surface closed round on itself (a sphere, cylinder or torus) meets itself along a seam;
        // the kernels mesh such a lone face badly, so it comes in halves that Join sews back up.
        const [cu, cv] = closedDirections(S), [U, V] = domain(S);
        const halves = (d, closed) => closed ? [[d[0], (d[0] + d[1]) / 2], [(d[0] + d[1]) / 2, d[1]]] : [null];
        if (!S.rational && !cu && !cv) return [sheetNumbers(S)];
        const out = [];
        for (const u of halves(U, cu)) for (const v of halves(V, cv)) {
          // Denser grids until the refit is within tolerance (or the grid is 81 points a side).
          let r = refitRational(S, { u, v });
          for (let g = 17; r.deviation > tolerance && g <= 81; g = g * 2 - 1) { const t = refitRational(S, { grid: g, u, v }); if (t.deviation < r.deviation) r = t; }
          out.push(sheetNumbers(r.fit)); worst = Math.max(worst, r.deviation);
        }
        refitted++;
        return out;
      });
      out.bodies.push({ name, layer, sheets });
      continue;
    }
    const meshes = faces.map(f => f.getMesh(rhino.MeshType.Any)).filter(Boolean);
    if (meshes.length === faces.length) { out.bodies.push({ name, layer, mesh: joinMeshes(meshes.map(m => meshData(m, s))) }); trimmedMeshed++; continue; }
    for (const e of g.edges ?? []) { const c = curveOf(e); if (c) out.curves.push({ name: name ? `${name} edge` : 'Edge', layer, nurbs: c }); }
    trimmedEdges++;
  }
  if (refitted) out.notes.push(`${refitted} rational or closed surface${refitted > 1 ? 's' : ''} refitted (within ${worst.toFixed(4)} mm)`);
  if (trimmedMeshed) out.notes.push(`${trimmedMeshed} trimmed polysurface${trimmedMeshed > 1 ? 's' : ''} as faceted meshes`);
  if (trimmedEdges) out.notes.push(`${trimmedEdges} trimmed polysurface${trimmedEdges > 1 ? 's' : ''} without a render mesh: edges only`);
  for (const [k, n] of skipped) out.notes.push(`${n} ${k} skipped`);
  if (worst > tolerance) out.notes.push(`refit above ${tolerance} mm`);
  return out;
}

/**
 * Write a .3dm (millimetres): meshes [{ name, vertices (model), faces }], curves [{ name, degree,
 * poles (model), weights, knots (full) }], clouds [{ name, positions (user z-up), colors }].
 */
export function writeThreeDm(rhino, { meshes = [], curves = [], clouds = [] } = {}) {
  const doc = new rhino.File3dm();
  doc.settings.modelUnitSystem = rhino.UnitSystem.Millimeters;
  const attrs = name => { const a = new rhino.ObjectAttributes(); if (name) a.name = name; return a; };
  for (const m of meshes) {
    const g = new rhino.Mesh();
    for (const v of m.vertices) { const p = fromModel(v); g.vertices.add(p.X, p.Y, p.Z); }
    for (const f of m.faces) {
      if (f.length === 3) g.faces.addFace(f[0], f[1], f[2]);
      else if (f.length === 4) g.faces.addFace(f[0], f[1], f[2], f[3]);
      else for (let i = 1; i + 1 < f.length; i++) g.faces.addFace(f[0], f[i], f[i + 1]);
    }
    g.normals?.computeNormals?.();
    doc.objects.add(g, attrs(m.name));
  }
  for (const c of curves) {
    const rational = c.weights.some(w => Math.abs(w - 1) > 1e-12);
    const n = new rhino.NurbsCurve(3, rational, c.degree + 1, c.poles.length);
    c.poles.forEach((p, i) => { const q = fromModel(p); if (rational) n.points.setPoint(i, q, c.weights[i]); else n.points.setPoint(i, q); });
    c.knots.slice(1, -1).forEach((k, i) => n.knots.set(i, k));
    doc.objects.add(n, attrs(c.name));
  }
  for (const pc of clouds) {
    const g = new rhino.PointCloud(), P = pc.positions, C = pc.colors;
    for (let i = 0; i < P.length; i += 3) {
      const p = { X: P[i], Y: P[i + 1], Z: P[i + 2] };
      if (C) g.add(p, { r: C[i], g: C[i + 1], b: C[i + 2], a: 255 }); else g.add(p);
    }
    doc.objects.add(g, attrs(pc.name));
  }
  return doc.toByteArray();
}
