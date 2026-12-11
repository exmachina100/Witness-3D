// `measure` for AI: distance, angle, area, volume, size and length of bodies, faces, edges and
// points, as one tool for the MCP server (attached and headless) and the Ask box. Pure geometry on
// the scene's body records ({ id, positions, indices, faceIds, facePlanes, edges, volume, faceRefs,
// edgeRefs }); the model is y up, answers are in the user's axes (x right, y back, z up), mm.
// Flat faces and straight edges give exact answers; curved ones are measured on the display mesh
// and say so (`exact: false`).

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = norm(a); return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 0]; };
const DEG = 180 / Math.PI;
const r3 = v => Math.round(v * 1000) / 1000;
const toUser = ([x, y, z]) => [x, 0 - z, y];
const fromUser = ([x, y, z]) => [x, z, 0 - y];
const U = p => toUser(p).map(r3);

export const MEASURE_SCHEMA = {
    type: 'object',
    properties: {
        what: { type: 'string', enum: ['distance', 'angle', 'area', 'volume', 'size', 'length'], description: 'distance: between two items (two parallel flat faces give the wall thickness). angle: between two flat faces or straight edges. area: of faces or whole bodies. volume: of bodies. size: the box round the items (or the whole model). length: of edges.' },
        items: {
            type: 'array',
            description: 'What to measure: { body } for a whole body, { body, face } or { body, face_ref }, { body, edge } or { body, edge_ref }, or { point: [x, y, z] }. distance and angle take two items.',
            items: { type: 'object', properties: { body: { type: 'integer' }, face: { type: 'integer' }, face_ref: { type: 'integer' }, edge: { type: 'integer' }, edge_ref: { type: 'integer' }, point: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } } },
        },
    },
    required: ['what'],
};
export const MEASURE_DESCRIPTION = 'Measure the model without changing it: distance, angle, area, volume, size or length. Millimetres and degrees; x right, y back, z up. Use it to answer a question about the model or to check a result.';

/** A selection item (Selection.js: { kind, body, n }) as a measure item. */
export function itemOf(sel) {
    if (sel.kind === 'solid') return { body: sel.body };
    if (sel.kind === 'face') return { body: sel.body, face: sel.n };
    if (sel.kind === 'edge') return { body: sel.body, edge: sel.n };
    return null;
}

/** One item resolved against the scene: { kind, body, n, points, tris?, segs?, plane?, line? } in model coordinates. */
function resolve(scene, it) {
    if (Array.isArray(it?.point)) {
        if (it.point.length !== 3 || it.point.some(v => typeof v !== 'number' || !Number.isFinite(v))) throw new Error('a point is three numbers');
        return { kind: 'point', points: [fromUser(it.point)] };
    }
    const b = scene.find(x => x.id === it?.body);
    if (!b) throw new Error(`there is no body ${it?.body}`);
    const P = i => [b.positions[3 * i], b.positions[3 * i + 1], b.positions[3 * i + 2]];
    let face = it.face, edge = it.edge;
    if (it.face_ref !== undefined) { face = b.faceRefs?.indexOf(it.face_ref) ?? -1; if (face < 0) throw new Error(`body ${b.id} has no face ref ${it.face_ref}`); }
    if (it.edge_ref !== undefined) { edge = b.edgeRefs?.indexOf(it.edge_ref) ?? -1; if (edge < 0) throw new Error(`body ${b.id} has no edge ref ${it.edge_ref}`); }
    if (edge !== undefined) {
        const e = b.edges[edge];
        if (!e) throw new Error(`body ${b.id} has no edge ${edge}`);
        const pts = [];
        for (let i = 0; i < e.length; i += 3) pts.push([e[i], e[i + 1], e[i + 2]]);
        const segs = pts.slice(1).map((p, i) => [pts[i], p]);
        const out = { kind: 'edge', body: b.id, n: edge, points: pts, segs };
        if (pts.length === 2) out.line = unit(sub(pts[1], pts[0]));
        return out;
    }
    const tris = [];
    const n = b.indices.length / 3;
    for (let t = 0; t < n; t++) if (face === undefined || b.faceIds[t] === face) tris.push([P(b.indices[3 * t]), P(b.indices[3 * t + 1]), P(b.indices[3 * t + 2])]);
    if (face !== undefined) {
        if (!Number.isInteger(face) || face < 0 || face >= b.facePlanes.length) throw new Error(`body ${b.id} has no face ${face}`);
        const out = { kind: 'face', body: b.id, n: face, tris, points: tris.flat() };
        if (b.facePlanes[face]) out.plane = { origin: b.facePlanes[face].origin, normal: unit(b.facePlanes[face].normal) };
        return out;
    }
    return { kind: 'body', body: b.id, tris, points: tris.flat(), volume: b.volume ?? 0, sheet: !!b.sheet, flat: b.facePlanes.every(Boolean) };
}

const name = r => (r.kind === 'point' ? 'point' : r.kind === 'body' ? `body ${r.body}` : `${r.kind} ${r.n} of body ${r.body}`);
const triArea = ([a, b, c]) => norm(cross(sub(b, a), sub(c, a))) / 2;

function closestOnSeg(p, [a, b]) {
    const d = sub(b, a), l = dot(d, d), t = l > 1e-18 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l)) : 0;
    return add(a, mul(d, t));
}
/** The point of triangle [a, b, c] nearest `p` (Ericson, Real-Time Collision Detection 5.1.5). */
function closestOnTri(p, [a, b, c]) {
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
    const k = 1 / (va + vb + vc);
    return add(a, add(mul(ab, vb * k), mul(ac, vc * k)));
}
/** The nearest pair between the points of `A` and the geometry of `B`: { d, from, to }. */
function nearest(A, B) {
    const prims = B.tris ?? B.segs ?? B.points.map(p => [p]);
    const close = B.tris ? closestOnTri : B.segs ? closestOnSeg : (p, [q]) => q;
    // Keep the work bounded on fine meshes: every k-th point is enough to find the near region.
    const step = Math.max(1, Math.ceil(A.points.length * prims.length / 2e6));
    let best = { d: Infinity, from: null, to: null };
    for (let i = 0; i < A.points.length; i += step) {
        const p = A.points[i];
        for (const prim of prims) { const q = close(p, prim), d = norm(sub(p, q)); if (d < best.d) best = { d, from: p, to: q }; }
    }
    return best;
}

function distance(a, b) {
    const parallel = (n1, n2) => Math.abs(Math.abs(dot(n1, n2)) - 1) < 1e-6;
    // Two parallel flat faces: the distance between their planes (a wall's thickness).
    if (a.plane && b.plane && parallel(a.plane.normal, b.plane.normal)) {
        const d = Math.abs(dot(sub(b.plane.origin, a.plane.origin), a.plane.normal));
        return { distance_mm: r3(d), between: 'parallel planes', exact: true };
    }
    const ab = nearest(a, b), ba = nearest(b, a);
    const best = ab.d <= ba.d ? ab : { d: ba.d, from: ba.to, to: ba.from };
    const curved = x => (x.kind === 'face' && !x.plane) || (x.kind === 'body' && !x.flat) || (x.kind === 'edge' && !x.line);
    return { distance_mm: r3(best.d), from: U(best.from), to: U(best.to), between: 'nearest points', exact: !(curved(a) || curved(b)) };
}

function angle(a, b) {
    const dir = x => {
        if (x.plane) return { v: x.plane.normal, plane: true };
        if (x.line) return { v: x.line, plane: false };
        throw new Error(`${name(x)} is not flat or straight; an angle needs flat faces or straight edges`);
    };
    const da = dir(a), db = dir(b);
    const raw = Math.acos(Math.max(-1, Math.min(1, dot(da.v, db.v)))) * DEG;
    const acute = Math.min(raw, 180 - raw);
    // A line against a plane: the angle to the plane, not to its normal.
    if (da.plane !== db.plane) return { angle_deg: r3(90 - acute), between: 'edge and face', exact: true };
    if (da.plane) return { angle_deg: r3(acute), between_normals_deg: r3(raw), between: 'planes', exact: true };
    return { angle_deg: r3(acute), between: 'lines', exact: true };
}

/**
 * Measure. `scene` is the bodies; `args` is { what, items }; with no items `selection` (measure
 * items, see itemOf) is used. Throws with a reason the AI can read.
 */
export function measure(scene, args = {}, { selection = [] } = {}) {
    const what = args.what;
    let items = Array.isArray(args.items) && args.items.length ? args.items : selection;
    if (!MEASURE_SCHEMA.properties.what.enum.includes(what)) throw new Error(`what must be one of ${MEASURE_SCHEMA.properties.what.enum.join(', ')}`);
    if (!items.length && (what === 'size' || what === 'volume' || what === 'area')) items = scene.map(b => ({ body: b.id }));
    const rs = items.map(it => resolve(scene, it));
    if (what === 'distance' || what === 'angle') {
        if (rs.length !== 2) throw new Error(`${what} needs two items; ${rs.length} given`);
        return { what, of: rs.map(name), ...(what === 'distance' ? distance(rs[0], rs[1]) : angle(rs[0], rs[1])) };
    }
    if (!rs.length) throw new Error('the model is empty and nothing is selected');
    if (what === 'size') {
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const r of rs) for (const p of r.points) toUser(p).forEach((c, k) => { lo[k] = Math.min(lo[k], c); hi[k] = Math.max(hi[k], c); });
        return { what, of: rs.map(name), min: lo.map(r3), max: hi.map(r3), size_mm: hi.map((h, k) => r3(h - lo[k])) };
    }
    if (what === 'volume') {
        const bad = rs.find(r => r.kind !== 'body');
        if (bad) throw new Error(`volume is of whole bodies; ${name(bad)} is not one`);
        const each = rs.map(r => ({ body: r.body, volume_mm3: r3(r.volume), ...(r.sheet && { sheet: true }) }));
        return { what, volume_mm3: r3(rs.reduce((s, r) => s + r.volume, 0)), each };
    }
    if (what === 'area') {
        const bad = rs.find(r => !r.tris);
        if (bad) throw new Error(`area is of faces or bodies; ${name(bad)} has none`);
        const each = rs.map(r => ({ of: name(r), area_mm2: r3(r.tris.reduce((s, t) => s + triArea(t), 0)), exact: r.kind === 'face' ? !!r.plane : r.flat }));
        return { what, area_mm2: r3(each.reduce((s, e) => s + e.area_mm2, 0)), each, exact: each.every(e => e.exact) };
    }
    // length
    const bad = rs.find(r => r.kind !== 'edge');
    if (bad) throw new Error(`length is of edges; ${name(bad)} is not one`);
    const each = rs.map(r => ({ of: name(r), length_mm: r3(r.segs.reduce((s, [p, q]) => s + norm(sub(q, p)), 0)), exact: !!r.line }));
    return { what, length_mm: r3(each.reduce((s, e) => s + e.length_mm, 0)), each, exact: each.every(e => e.exact) };
}

/** A measure result as one short line for the Ask box. */
export function measureLine(r) {
    const approx = r.exact === false ? ' (from the display mesh)' : '';
    if (r.what === 'distance') return `Distance ${r.distance_mm} mm, ${r.of.join(' to ')}${approx}`;
    if (r.what === 'angle') return `Angle ${r.angle_deg} deg, ${r.of.join(' to ')}`;
    if (r.what === 'area') return `Area ${r.area_mm2} mm²${approx}`;
    if (r.what === 'volume') return `Volume ${r.volume_mm3} mm³`;
    if (r.what === 'length') return `Length ${r.length_mm} mm${approx}`;
    return `Size ${r.size_mm.join(' × ')} mm`;
}
