// Export Mesh's Simplify Radial Surfaces (Plasticity: "Simplify radius geometry to improve edge
// flow"): a cylinder's or cone's facets are laid again as strips running along its straight
// rulings, from one rim to the other, so every edge across the face points along the axis. Only
// the face's own rim points are kept (its rulings are straight, so nothing between is needed), and
// the rims are joined in order of angle, so two rims cut at the same angles give clean quads.
// Pure: the desktop's w3d_refacet does the same in C++.

/**
 * @param {number[]} uv the face's facet points in its surface parameters, [u0, v0, u1, v1, ...],
 *   u round the axis and v along it
 * @param {number[]} tris its triangles, three point numbers each
 * @returns {number[] | null} the new triangles (same winding as before), or null when the face is
 *   not one band from rim to rim (a hole in it, or rims that turn back), so it keeps its facets
 */
export function rulingStrips(uv, tris) {
    const n = uv.length / 2;
    if (!n || tris.length < 3) return null;
    const u = i => uv[2 * i], v = i => uv[2 * i + 1];
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i < n; i++) { u0 = Math.min(u0, u(i)); u1 = Math.max(u1, u(i)); v0 = Math.min(v0, v(i)); v1 = Math.max(v1, v(i)); }
    const ut = 1e-7 * Math.max(1, u1 - u0), vt = 1e-7 * Math.max(1, v1 - v0);
    // The rim: edges used by one triangle only, kept in their triangle's direction.
    const uses = new Map();
    for (let t = 0; t < tris.length; t += 3) for (let k = 0; k < 3; k++) {
        const a = tris[t + k], b = tris[t + (k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`;
        const e = uses.get(key);
        if (e) e.count++; else uses.set(key, { a, b, count: 1 });
    }
    const next = new Map();
    for (const e of uses.values()) if (e.count === 1) {
        if (next.has(e.a)) return null;
        next.set(e.a, e.b);
    }
    if (next.size < 4) return null;
    // One loop round the whole rim, or the face has holes.
    const start = next.keys().next().value, loop = [start];
    for (let p = next.get(start); p !== start; p = next.get(p)) {
        if (p === undefined || loop.length > next.size) return null;
        loop.push(p);
    }
    if (loop.length !== next.size) return null;
    // The straight sides (rulings, or the seam of a closed one): runs of rim edges at one u.
    const L = loop.length, ruled = loop.map((p, i) => { const q = loop[(i + 1) % L]; return Math.abs(u(p) - u(q)) <= ut && Math.abs(v(p) - v(q)) > vt; });
    const runs = [];
    for (let i = 0; i < L; i++) if (ruled[i] && !ruled[(i + L - 1) % L]) {
        let j = i;
        while (ruled[j % L] && j - i < L) j++;
        runs.push([i, j % L]);
    }
    if (runs.length !== 2) return null;
    // The two rims: the loop between one straight side's end and the other's start.
    const chain = (from, to) => { const out = []; for (let i = from; ; i = (i + 1) % L) { out.push(loop[i]); if (i === to) break; } return out; };
    let a = chain(runs[0][1], runs[1][0]), b = chain(runs[1][1], runs[0][0]);
    const rising = r => r.every((p, i) => !i || u(p) > u(r[i - 1]) + ut);
    if (u(a[a.length - 1]) < u(a[0])) a = a.reverse();
    if (u(b[b.length - 1]) < u(b[0])) b = b.reverse();
    if (!rising(a) || !rising(b) || a.length < 2 || b.length < 2) return null;
    // Zip the rims together in order of u: equal steps make quads (two triangles each).
    const out = [];
    let i = 0, j = 0;
    while (i < a.length - 1 || j < b.length - 1) {
        if (j === b.length - 1 || (i < a.length - 1 && u(a[i + 1]) <= u(b[j + 1]) + ut)) { out.push(a[i], a[i + 1], b[j]); i++; }
        else { out.push(a[i], b[j + 1], b[j]); j++; }
    }
    // Wound as the face's own triangles were.
    const area = (list) => { let s = 0; for (let t = 0; t < list.length; t += 3) { const [p, q, r] = [list[t], list[t + 1], list[t + 2]]; s += (u(q) - u(p)) * (v(r) - v(p)) - (u(r) - u(p)) * (v(q) - v(p)); } return s; };
    if (Math.sign(area(out)) !== Math.sign(area(tris))) for (let t = 0; t < out.length; t += 3) [out[t + 1], out[t + 2]] = [out[t + 2], out[t + 1]];
    return out;
}

/** The points no triangle uses taken out, the triangles renumbered to match. */
export function dropUnused(positions, indices) {
    const map = new Int32Array(positions.length / 3).fill(-1), pos = [];
    const ix = indices.map(k => {
        if (map[k] < 0) { map[k] = pos.length / 3; pos.push(positions[3 * k], positions[3 * k + 1], positions[3 * k + 2]); }
        return map[k];
    });
    return { positions: pos, indices: ix };
}
