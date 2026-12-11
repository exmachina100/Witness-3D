// Where a picked edge or face is, kept beside its kernel ref (beyond Plasticity: the fallback that
// parametric CAD uses against "topological naming"). A ref number is only good while the kernel
// keeps tracking the edge; when a body is remade (a step redone, a file's starting bodies put back)
// the numbers are new, so the pick is found again by where it is: the nearest edge by its middle,
// ends and length, the nearest face by its centre and normal. Pure: works on the UI's body data
// (edges as flat polylines, the mesh with a face id per triangle).

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = v => Math.hypot(v[0], v[1], v[2]);
const dist = (a, b) => len(sub(a, b));
const r6 = v => v.map(x => Math.round(x * 1e6) / 1e6);

/** An edge's signature from its polyline [x,y,z, x,y,z, ...]: middle (by length), ends, length. */
export function edgeSig(poly) {
    if (!poly || poly.length < 6) return null;
    const pts = [];
    for (let i = 0; i + 2 < poly.length; i += 3) pts.push([poly[i], poly[i + 1], poly[i + 2]]);
    let total = 0;
    const seg = [];
    for (let i = 1; i < pts.length; i++) { const d = dist(pts[i], pts[i - 1]); seg.push(d); total += d; }
    let mid = pts[0], half = total / 2;
    for (let i = 0; i < seg.length; i++) {
        if (half <= seg[i] || i === seg.length - 1) {
            const t = seg[i] > 0 ? Math.min(1, half / seg[i]) : 0, a = pts[i], b = pts[i + 1];
            mid = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
            break;
        }
        half -= seg[i];
    }
    return { mid: r6(mid), a: r6(pts[0]), b: r6(pts[pts.length - 1]), len: Math.round(total * 1e6) / 1e6 };
}

/** A face's signature from the body's mesh: its area-weighted centre, mean normal and area. */
export function faceSig(body, face) {
    const P = body?.positions, I = body?.indices, F = body?.faceIds;
    if (!P || !I || !F) return null;
    let area = 0;
    const c = [0, 0, 0], n = [0, 0, 0];
    for (let t = 0; t < F.length; t++) {
        if (F[t] !== face) continue;
        const ia = 3 * I[3 * t], ib = 3 * I[3 * t + 1], ic = 3 * I[3 * t + 2];
        const a = [P[ia], P[ia + 1], P[ia + 2]], b = [P[ib], P[ib + 1], P[ib + 2]], d = [P[ic], P[ic + 1], P[ic + 2]];
        const u = sub(b, a), v = sub(d, a);
        const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const ar = len(x) / 2;
        if (!(ar > 0)) continue;
        area += ar;
        for (let k = 0; k < 3; k++) { c[k] += ar * (a[k] + b[k] + d[k]) / 3; n[k] += x[k] / 2; }
    }
    if (!(area > 0)) return null;
    const nl = len(n) || 1;
    return { c: r6(c.map(x => x / area)), n: r6(n.map(x => x / nl)), area: Math.round(area * 1e6) / 1e6 };
}

/** The body's size (its mesh box diagonal), for tolerances. */
export function bodySize(body) {
    const P = body?.positions;
    if (!P?.length) return 1;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); }
    return Math.max(1e-6, dist(lo, hi));
}

/**
 * The edge of `body` that is where `sig` was: its index, or -1 when none is close. Scored by the
 * middle and the ends (either way round); `tol` defaults to 1% of the body's size.
 */
export function matchEdge(body, sig, tol = 0.01 * bodySize(body)) {
    if (!sig || !body?.edges) return -1;
    let best = -1, bestScore = Infinity;
    body.edges.forEach((poly, n) => {
        const s = edgeSig(poly);
        if (!s) return;
        const ends = Math.min(dist(s.a, sig.a) + dist(s.b, sig.b), dist(s.a, sig.b) + dist(s.b, sig.a)) / 2;
        const score = dist(s.mid, sig.mid) + ends + Math.abs(s.len - sig.len);
        if (score < bestScore) { bestScore = score; best = n; }
    });
    return bestScore <= 3 * tol ? best : -1;
}

/** The face of `body` that is where `sig` was: its index, or -1 when none is close. */
export function matchFace(body, sig, tol = 0.01 * bodySize(body)) {
    if (!sig || !body?.faceIds) return -1;
    const nFaces = body.facePlanes?.length ?? (Math.max(-1, ...body.faceIds) + 1);
    let best = -1, bestScore = Infinity;
    for (let f = 0; f < nFaces; f++) {
        const s = faceSig(body, f);
        if (!s) continue;
        const turn = 1 - (s.n[0] * sig.n[0] + s.n[1] * sig.n[1] + s.n[2] * sig.n[2]);
        const score = dist(s.c, sig.c) + tol * 10 * turn + Math.abs(Math.sqrt(s.area) - Math.sqrt(sig.area));
        if (score < bestScore) { bestScore = score; best = f; }
    }
    return bestScore <= 3 * tol ? best : -1;
}
