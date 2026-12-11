// Deform CAGE (beyond Plasticity; Rhino's CageEdit): a box of control points round the selected
// bodies; moving the points bends everything inside smoothly (a trivariate Bernstein lattice, the
// free-form deformation of Sederberg and Parry). The bodies are then refitted face by face
// (deformBody.js warpBodies), so they stay NURBS solids.

/** A cage `counts` [nx, ny, nz] points (2..6 each) over box { min, max } grown by `pad` (share). */
export function makeCage(box, counts = [3, 3, 3], pad = 0.03) {
    const size = box.max.map((v, k) => v - box.min[k]);
    const big = Math.max(...size) || 1, grow = big * pad;
    // A flat side gets some depth (a tenth of the largest side) so the cage can bend across it.
    const out = k => size[k] > 1e-9 * big ? grow : Math.max(grow, big * 0.05);
    const min = box.min.map((v, k) => v - out(k)), max = box.max.map((v, k) => v + out(k));
    const n = counts.map(c => Math.min(6, Math.max(2, Math.round(c))));
    const points = [];
    for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++)
        points.push([0, 1, 2].map(a => min[a] + (max[a] - min[a]) * [i, j, k][a] / (n[a] - 1)));
    return { min, max, counts: n, points };
}

/** The cage's point index for lattice place (i, j, k). */
export const cageIndex = (cage, i, j, k) => (i * cage.counts[1] + j) * cage.counts[2] + k;

const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
const bernstein = (n, t) => Array.from({ length: n + 1 }, (_, i) => choose(n, i) * t ** i * (1 - t) ** (n - i));

/** The warp of `cage`: a point inside goes where the moved lattice takes it; outside, it is clamped to the box's map and moved with the nearest side. */
export function cageWarp(cage) {
    const { min, max, counts, points } = cage;
    const span = max.map((v, k) => v - min[k]);
    return p => {
        const t = p.map((v, k) => (v - min[k]) / span[k]);
        const c = t.map(x => Math.min(1, Math.max(0, x)));
        const B = [0, 1, 2].map(a => bernstein(counts[a] - 1, c[a]));
        const out = [0, 0, 0];
        for (let i = 0; i < counts[0]; i++) for (let j = 0; j < counts[1]; j++) {
            const w = B[0][i] * B[1][j];
            if (!w) continue;
            for (let k = 0; k < counts[2]; k++) {
                const q = points[cageIndex(cage, i, j, k)], ww = w * B[2][k];
                out[0] += ww * q[0]; out[1] += ww * q[1]; out[2] += ww * q[2];
            }
        }
        // Past the box (only from the pad being too thin): carry on with the side's own offset.
        for (let a = 0; a < 3; a++) if (t[a] !== c[a]) out[a] += (t[a] - c[a]) * span[a];
        return out;
    };
}

/** Whether the cage's points still sit where makeCage put them. */
export function cageMoved(cage) {
    const fresh = makeCage({ min: cage.min, max: cage.max }, cage.counts, 0);
    return cage.points.some((p, i) => Math.hypot(...p.map((v, k) => v - fresh.points[i][k])) > 1e-9);
}

/** The cage's lattice lines as point pairs (for drawing). */
export function cageLines(cage) {
    const [nx, ny, nz] = cage.counts, P = cage.points, out = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
        const q = P[cageIndex(cage, i, j, k)];
        if (i + 1 < nx) out.push(q, P[cageIndex(cage, i + 1, j, k)]);
        if (j + 1 < ny) out.push(q, P[cageIndex(cage, i, j + 1, k)]);
        if (k + 1 < nz) out.push(q, P[cageIndex(cage, i, j, k + 1)]);
    }
    return out;
}

/** A plain copy of `cage`, fit to send to the backend or keep. */
export const cageData = cage => ({ min: [...cage.min], max: [...cage.max], counts: [...cage.counts], points: cage.points.map(p => [...p]) });

/** Whether `c` is a well-formed cage (from a request). */
export const okCage = c => c && [c.min, c.max, c.counts].every(v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))
    && c.counts.every(n => Number.isInteger(n) && n >= 2 && n <= 6) && c.max.every((v, k) => v > c.min[k])
    && Array.isArray(c.points) && c.points.length === c.counts[0] * c.counts[1] * c.counts[2] && c.points.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
