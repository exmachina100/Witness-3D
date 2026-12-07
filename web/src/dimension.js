// Plasticity's Dimension (=): the sizes a selection has, and the edit that gives each a new value.
// A curve's circle or arc has a diameter and a rectangle two sides; a round face a diameter; two
// flat faces of one body the distance between them; a ball its diameter and a block its three
// sides. Each edit is an existing operation (Offset Face, a scale about a centre, a curve
// replaced), so both builds share this file; the faces' surfaces come from the backend
// (faceSurfaces.js in the browser, w3d_face_surfaces on the desktop).
import { circleThrough } from './curves.js';

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (p, d, t) => p.map((v, i) => v + d[i] * t);

/** A closed four-point polyline with square corners: [corner, along first side, along second]. */
function rectangle(c) {
    if (c.kind !== 'polyline' || !c.closed || c.points.length !== 4) return null;
    const p = c.points, side = (i, j) => [p[j][0] - p[i][0], p[j][1] - p[i][1]];
    for (let i = 0; i < 4; i++) {
        const a = side(i, (i + 1) % 4), b = side((i + 1) % 4, (i + 2) % 4);
        if (Math.abs(a[0] * b[0] + a[1] * b[1]) > 1e-6 * Math.hypot(...a) * Math.hypot(...b)) return null;
    }
    return { corner: p[0], u: side(0, 1), v: side(0, 3) };
}

/** A curve's sizes. Each edit returns { op: 'curve', curve } with the curve's new shape. */
export function curveDimensions(c) {
    if (c.kind === 'circle') {
        return [{ label: 'DIAMETER', value: 2 * c.radius, edit: d => ({ op: 'curve', curve: { ...c, radius: d / 2 } }) }];
    }
    if (c.kind === 'arc') {
        const g = circleThrough(c.start, c.mid, c.end);
        if (!g) return [];
        const k = q => d => g.center.map((m, i) => m + (q[i] - m) * d / (2 * g.radius));
        return [{ label: 'DIAMETER', value: 2 * g.radius, edit: d => ({ op: 'curve', curve: { ...c, start: k(c.start)(d), mid: k(c.mid)(d), end: k(c.end)(d) } }) }];
    }
    const r = rectangle(c);
    if (!r) return [];
    const lu = Math.hypot(...r.u), lv = Math.hypot(...r.v);
    const rect = (w, l) => {
        const u = r.u.map(x => x / lu * w), v = r.v.map(x => x / lv * l), o = r.corner;
        return { op: 'curve', curve: { ...c, points: [o, [o[0] + u[0], o[1] + u[1]], [o[0] + u[0] + v[0], o[1] + u[1] + v[1]], [o[0] + v[0], o[1] + v[1]]] } };
    };
    return [
        { label: 'WIDTH', value: lu, edit: w => rect(w, lv) },
        { label: 'LENGTH', value: lv, edit: l => rect(lu, l) },
    ];
}

/**
 * Selected faces of one body: one round face's diameter (Offset Face moves it; out for a boss,
 * in for a hole), or two flat parallel faces' distance (the second moves). Edits return
 * { op: 'offset', body, faces, distance }. `a` and `b` are where to draw the dimension.
 */
export function faceDimensions(body, faces, surfaces) {
    const s = faces.map(n => surfaces[n]);
    if (faces.length === 1 && (s[0]?.kind === 'cylinder' || s[0]?.kind === 'sphere')) {
        const f = s[0], sign = f.outward ? 1 : -1;
        return [{ label: 'DIAMETER', value: 2 * f.radius, edit: d => ({ op: 'offset', body, faces, distance: sign * (d / 2 - f.radius) }) }];
    }
    // Several round faces (Plasticity 2026.2: select several holes, Tab, type): one DIAMETER that
    // sets them all equal. Faces of the same size and side move together in one Offset Face;
    // sizes that differ each take their own ({ op: 'offsets', list }).
    if (faces.length > 1 && s.every(f => f?.kind === 'cylinder' || f?.kind === 'sphere')) {
        const groups = new Map();
        faces.forEach((n, i) => {
            const f = s[i], key = `${f.radius.toFixed(6)}:${f.outward ? 1 : 0}`;
            if (!groups.has(key)) groups.set(key, { radius: f.radius, sign: f.outward ? 1 : -1, faces: [] });
            groups.get(key).faces.push(n);
        });
        const list = [...groups.values()];
        const edit = d => {
            const all = list.map(g => ({ op: 'offset', body, faces: g.faces, distance: g.sign * (d / 2 - g.radius) })).filter(e => Math.abs(e.distance) > 1e-12);
            return all.length === 1 ? all[0] : { op: 'offsets', list: all };
        };
        return [{ label: 'DIAMETER', value: 2 * s[0].radius, faces: faces.length, edit }];
    }
    if (faces.length === 2 && s.every(f => f?.kind === 'plane')) {
        const [f1, f2] = s;
        if (Math.abs(Math.abs(dot(f1.normal, f2.normal)) - 1) > 1e-6) return [];
        const gap = dot(sub(f2.origin, f1.origin), f1.normal), d = Math.abs(gap);
        if (d < 1e-9) return [];
        // The second face moves away from the first as the distance grows.
        const sign = Math.sign(dot(sub(f2.origin, f1.origin), f2.normal)) || 1;
        return [{ label: 'DISTANCE', value: d, a: f1.origin, b: along(f1.origin, f1.normal, gap), edit: v => ({ op: 'offset', body, faces: [faces[1]], distance: sign * (v - d) }) }];
    }
    return [];
}

/**
 * A fillet's radius (Plasticity's Dimension on a fillet): `chain` is the fillet faces holding the
 * picked one (the kernel's fillet_faces), and its first round face gives the radius. The edit makes
 * the whole chain again at the new radius: { op: 'refillet', body, faces, radius }.
 */
export function filletDimensions(body, chain, surfaces) {
    const round = chain.map(n => surfaces[n]).find(f => f?.kind === 'cylinder') ?? chain.map(n => surfaces[n]).find(f => f?.kind === 'round');
    if (!round) return [];
    return [{ label: 'RADIUS', value: round.radius, edit: r => ({ op: 'refillet', body, faces: chain, radius: r }) }];
}

/**
 * A chamfer's distances (Plasticity's Dimension on a chamfer): flat face `face` cutting the corner
 * where two flat faces would meet. Set back the same distance on each, it shows DISTANCE as well as
 * DISTANCE 1 and 2, the setback on each side; a new DISTANCE 1 or 2 turns the chamfer face about
 * its edge on the other side (Move Face), so the other setback stays. `neighbours` is
 * [{ face, points }]: each face beside it and the edge they share as [[x, y, z], ...]. A new
 * distance moves the chamfer face in or out (Offset Face), the corner line staying where it is;
 * `chamfer` on the edit says where the corner is for builds whose Offset Face cannot carry the
 * faces beside a slanted face along (the browser's; see rechamfer in removeFace.js).
 */
export function chamferDimensions(body, face, surfaces, neighbours) {
    const f = surfaces[face];
    if (f?.kind !== 'plane') return [];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const len = a => Math.hypot(...a);
    // The straight edges shared with flat faces, longest first.
    const sides = neighbours.map(({ face: g, points }) => {
        const s = surfaces[g], a = points[0], b = points[points.length - 1], d = sub(b, a), l = len(d);
        if (s?.kind !== 'plane' || l < 1e-9) return null;
        const u = d.map(x => x / l);
        const straight = points.every(q => { const r = sub(q, a), t = dot(r, u); return len(sub(r, u.map(x => x * t))) < 1e-6 * Math.max(1, l); });
        return straight ? { s, a, u, l } : null;
    }).filter(Boolean).sort((x, y) => y.l - x.l);
    for (let i = 0; i < sides.length; i++) for (let j = i + 1; j < sides.length; j++) {
        const A = sides[i], B = sides[j];
        if (Math.abs(Math.abs(dot(A.u, B.u)) - 1) > 1e-6) continue;
        if ([A.s.normal, B.s.normal, f.normal].some(n => Math.abs(dot(n, A.u)) > 1e-6)) continue;
        const nn = dot(A.s.normal, B.s.normal);
        if (Math.abs(nn) > 1 - 1e-6) continue;
        // The corner line where the two faces' planes meet, as a point in the section across it.
        const w = cross(A.s.normal, B.s.normal);
        const hA = dot(A.s.normal, A.s.origin), hB = dot(B.s.normal, B.s.origin);
        const corner = cross(w, A.s.normal).map((x, k) => (hB * x - hA * cross(w, B.s.normal)[k]) / dot(w, w));
        const h = dot(sub(corner, f.origin), f.normal);
        if (!(h > 1e-9)) continue;
        // Setbacks: from the corner line to each shared edge, across the edge.
        const setback = S => { const r = sub(S.a, corner); return len(sub(r, S.u.map(x => x * dot(r, S.u)))); };
        // Side 1 and 2 by their faces' normals, so the numbering holds while the chamfer turns.
        const [P, Q] = [A, B].sort((x, y) => { const k = [0, 1, 2].find(i => Math.abs(x.s.normal[i] - y.s.normal[i]) > 1e-6); return k === undefined ? 0 : x.s.normal[k] - y.s.normal[k]; });
        const size = [setback(P), setback(Q)];
        // Across the corner to each side, and the run of the chamfer along it.
        const toward = S => { const r = sub(S.a, corner), t = sub(r, S.u.map(x => x * dot(r, S.u))); return t.map(x => x / len(t)); };
        const span = [A.a, A.a.map((x, k) => x + A.u[k] * A.l)].map(q => dot(sub(q, corner), A.u)).sort((x, y) => x - y);
        const across = [toward(P), toward(Q)], axis = A.u;
        const chamfer = { corner, axis, sides: across, span, size };
        const at = (i, d) => corner.map((c, k) => c + across[i][k] * d);
        // Side i set back `v`: the face turned about its edge on the other side.
        const turn = (i, v) => {
            const j = 1 - i, pivot = at(j, size[j]), v0 = sub(at(i, size[i]), pivot), v1 = sub(at(i, v), pivot);
            const angle = Math.atan2(dot(cross(v0, v1), axis), dot(v0, v1));
            const to = [...size]; to[i] = v;
            return { op: 'turn', body, faces: [face], offset: [0, 0, 0], pivot, axis, angle, chamfer: { ...chamfer, to } };
        };
        const each = [0, 1].map(i => ({ label: `DISTANCE ${i + 1}`, value: size[i], edit: v => turn(i, v) }));
        if (Math.abs(size[0] - size[1]) > 1e-6 * Math.max(1, size[0])) return each;
        const dA = size[0];
        return [{ label: 'DISTANCE', value: dA, edit: v => ({ op: 'offset', body, faces: [face], distance: h * (1 - v / dA), chamfer: { ...chamfer, to: [v, v] } }) }, ...each];
    }
    return [];
}

/**
 * A whole solid's sizes: a ball's diameter (scaled about its centre: { op: 'scale', body, pivot,
 * scale }), or a block's width, length and height along its sides, the side facing most along
 * +x, back (model −z) and up (model +y) moving.
 */
export function solidDimensions(body, surfaces) {
    if (surfaces.length === 1 && surfaces[0].kind === 'sphere' && surfaces[0].outward) {
        const f = surfaces[0];
        return [{ label: 'DIAMETER', value: 2 * f.radius, edit: d => ({ op: 'scale', body, pivot: f.centre, scale: d / (2 * f.radius) }) }];
    }
    if (surfaces.length !== 6 || !surfaces.every(f => f.kind === 'plane')) return [];
    const pairs = [], used = new Set();
    for (let i = 0; i < 6; i++) {
        if (used.has(i)) continue;
        const j = surfaces.findIndex((f, k) => k !== i && !used.has(k) && dot(f.normal, surfaces[i].normal) < -1 + 1e-6);
        if (j < 0) return [];
        used.add(i); used.add(j);
        pairs.push([i, j]);
    }
    const square = pairs.every(([a], m) => pairs.every(([b], n) => m === n || Math.abs(dot(surfaces[a].normal, surfaces[b].normal)) < 1e-6));
    if (!square) return [];
    const WORLD = [['WIDTH', [1, 0, 0]], ['LENGTH', [0, 0, -1]], ['HEIGHT', [0, 1, 0]]];
    const out = [];
    for (const [label, dir] of WORLD) {
        // The pair lying most along this direction, its face pointing that way the one that moves.
        const best = pairs.filter(p => !out.some(o => o.pair === p)).sort((p, q) => Math.abs(dot(surfaces[q[0]].normal, dir)) - Math.abs(dot(surfaces[p[0]].normal, dir)))[0];
        const [i, j] = dot(surfaces[best[0]].normal, dir) >= 0 ? best : [best[1], best[0]];
        const d = Math.abs(dot(sub(surfaces[i].origin, surfaces[j].origin), surfaces[i].normal));
        out.push({ label, value: d, pair: best, edit: v => ({ op: 'offset', body, faces: [i], distance: v - d }) });
    }
    return out.map(({ pair, ...rest }) => rest);
}
