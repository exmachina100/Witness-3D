// WRAP for print meshes (beyond Plasticity; the idea of Rhino 8's ShrinkWrap, our own method): one
// watertight, manifold mesh round the given meshes, however they overlap, touch or leave gaps.
// Distance from a voxel grid to the triangles (a narrow band), the outside found by flooding in
// from the grid's border through voxels farther than the offset, then a surface net at that
// offset: a vertex per crossing cell, a quad per crossing edge. Gaps narrower than about twice
// the offset plus a voxel are closed over.

import { closestOnTriangle } from './remesh.js';

const MAX_CELLS = 2.2e6;

/**
 * `meshes`: [{ positions: [x, y, z, ...], indices: [...] }]. Options: `voxel` (mm, 0 = automatic,
 * about 1/120 of the size), `offset` (mm the wrap stands off the surface; at least half a voxel).
 * Returns { positions, indices, voxel, offset, cells }.
 */
export function shrinkWrap(meshes, { voxel = 0, offset = 0, maxCells = MAX_CELLS } = {}) {
  const tris = [];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes) {
    const P = m.positions, I = m.indices;
    const at = i => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
    for (let t = 0; t + 2 < I.length; t += 3) {
      const tri = [at(I[t]), at(I[t + 1]), at(I[t + 2])];
      tris.push(tri);
      for (const p of tri) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], p[d]); hi[d] = Math.max(hi[d], p[d]); }
    }
  }
  if (!tris.length) throw new Error('nothing to wrap');
  const size = Math.max(...hi.map((v, d) => v - lo[d]));
  let h = voxel > 0 ? voxel : size / 120;
  const off = Math.max(offset, 0.5 * h);
  // Room round the model for the offset and the flood.
  const pad = off + 2 * h;
  let dims = hi.map((v, d) => Math.ceil((v - lo[d] + 2 * pad) / h) + 1);
  while (dims[0] * dims[1] * dims[2] > maxCells) { h *= 1.2; dims = hi.map((v, d) => Math.ceil((v - lo[d] + 2 * pad) / h) + 1); }
  const [nx, ny, nz] = dims, N = nx * ny * nz, o = lo.map(v => v - pad);
  const idx = (i, j, k) => i + nx * (j + ny * k);
  const pos = (i, j, k) => [o[0] + i * h, o[1] + j * h, o[2] + k * h];
  // Distance to the nearest triangle, within a band of off + 2h; beyond it, the band edge.
  const band = off + 2 * h, dist = new Float32Array(N).fill(band);
  for (const [a, b, c] of tris) {
    const i0 = [0, 1, 2].map(d => Math.max(0, Math.floor((Math.min(a[d], b[d], c[d]) - band - o[d]) / h)));
    const i1 = [0, 1, 2].map(d => Math.min(dims[d] - 1, Math.ceil((Math.max(a[d], b[d], c[d]) + band - o[d]) / h)));
    for (let k = i0[2]; k <= i1[2]; k++) for (let j = i0[1]; j <= i1[1]; j++) for (let i = i0[0]; i <= i1[0]; i++) {
      const n = idx(i, j, k);
      const p = pos(i, j, k), q = closestOnTriangle(p, a, b, c);
      const dd = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (dd < dist[n]) dist[n] = dd;
    }
  }
  // Flood the outside from the border through voxels at least the offset away.
  const outside = new Uint8Array(N), stack = [];
  const push = (i, j, k) => { const n = idx(i, j, k); if (!outside[n] && dist[n] > off) { outside[n] = 1; stack.push(n); } };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { push(0, j, k); push(nx - 1, j, k); }
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { push(i, 0, k); push(i, ny - 1, k); }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { push(i, j, 0); push(i, j, nz - 1); }
  while (stack.length) {
    const n = stack.pop(), i = n % nx, j = Math.floor(n / nx) % ny, k = Math.floor(n / (nx * ny));
    if (i > 0) push(i - 1, j, k); if (i < nx - 1) push(i + 1, j, k);
    if (j > 0) push(i, j - 1, k); if (j < ny - 1) push(i, j + 1, k);
    if (k > 0) push(i, j, k - 1); if (k < nz - 1) push(i, j, k + 1);
  }
  // Field: positive outside (distance past the offset), negative everywhere the flood didn't reach.
  const f = new Float32Array(N);
  for (let n = 0; n < N; n++) f[n] = outside[n] ? dist[n] - off : -Math.max(h * 0.5, off - dist[n]);
  // Surface net: one vertex per cell whose corners change sign, at the mean of its edge crossings.
  const cellIdx = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const vert = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1), positions = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = corners.map(([a, b, c]) => f[idx(i + a, j + b, k + c)]);
    if (v.every(x => x > 0) || v.every(x => x <= 0)) continue;
    let s = [0, 0, 0], cnt = 0;
    for (const [a, b] of edges) {
      if ((v[a] > 0) === (v[b] > 0)) continue;
      const t = v[a] / (v[a] - v[b]), A = corners[a], B = corners[b];
      for (let d = 0; d < 3; d++) s[d] += A[d] + t * (B[d] - A[d]);
      cnt++;
    }
    vert[cellIdx(i, j, k)] = positions.length / 3;
    positions.push(o[0] + (i + s[0] / cnt) * h, o[1] + (j + s[1] / cnt) * h, o[2] + (k + s[2] / cnt) * h);
  }
  // A quad round each grid edge that crosses, wound so its normal points outward (toward f > 0).
  const indices = [];
  const quad = (a, b, c, d, flip) => {
    if ([a, b, c, d].some(x => x < 0)) return;
    if (flip) indices.push(a, c, b, a, d, c); else indices.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = f[idx(i, j, k)] > 0, b = f[idx(i + 1, j, k)] > 0;
    if (a === b) continue;
    quad(vert[cellIdx(i, j - 1, k - 1)], vert[cellIdx(i, j, k - 1)], vert[cellIdx(i, j, k)], vert[cellIdx(i, j - 1, k)], a);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = f[idx(i, j, k)] > 0, b = f[idx(i, j + 1, k)] > 0;
    if (a === b) continue;
    quad(vert[cellIdx(i - 1, j, k - 1)], vert[cellIdx(i - 1, j, k)], vert[cellIdx(i, j, k)], vert[cellIdx(i, j, k - 1)], a);
  }
  for (let k = 0; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = f[idx(i, j, k)] > 0, b = f[idx(i, j, k + 1)] > 0;
    if (a === b) continue;
    quad(vert[cellIdx(i - 1, j - 1, k)], vert[cellIdx(i, j - 1, k)], vert[cellIdx(i, j, k)], vert[cellIdx(i - 1, j, k)], a);
  }
  return { positions, indices, voxel: h, offset: off, cells: N };
}
