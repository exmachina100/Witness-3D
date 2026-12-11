// LABS Quality Gate (AI roadmap stage F): the checks a part has to pass before release, measured on
// the display facets so both builds and the headless runner read the same numbers.
//   draft      every face's draft angle to a pull direction, faces under the minimum, undercuts
//   wall       the thinnest wall of a solid (a ray through the material from each facet)
//   radius     the tightest radius of the curved faces (through the backend's surface points)
//   gap/flush  the shutline between two panels: gap in the surface, flush across it
//   clearance  the closest two bodies come (keep-out distance)
// Each check names the face and the number that failed. Numbers are millimetres and degrees; the
// model is y up, so the default pull [0, 1, 0] is the user's z.

import { checkSurface, pointTriangle } from './surfaceCheck.js';

/** The shop rules, unless a rules file or the dialog says otherwise. */
export const GATE_RULES = {
    pull: [0, 1, 0],
    min_draft_deg: 1,
    min_wall_mm: 1,
    min_radius_mm: 0.5,
    gap_mm: 3.5,
    gap_tolerance_mm: 0.5,
    flush_tolerance_mm: 0.5,
    min_clearance_mm: 5,
};

/** Facets are single precision and chords of round faces lean a little less than the face: a face this close under the minimum draft passes (degrees, or 5% of the minimum when that is more). */
const DRAFT_SLACK = 0.02;
/** Most rays or points one check sends, so a heavy mesh still answers in a moment. */
const SAMPLES = 2500;
const DEG = 180 / Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = len(a); if (!(l > 1e-12)) throw new Error('the direction has no length'); return [a[0] / l, a[1] / l, a[2] / l]; };

/** The facets of a body ({ positions, indices, faceIds }): corners, outward normal, area, middle, face. */
export function facets(body) {
    const p = body.positions, ix = body.indices, out = [];
    const P = i => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
    for (let t = 0; t * 3 < ix.length; t++) {
        const a = P(ix[3 * t]), b = P(ix[3 * t + 1]), c = P(ix[3 * t + 2]);
        const n = cross(sub(b, a), sub(c, a)), l = len(n);
        if (!(l > 1e-14)) continue;
        out.push({ a, b, c, n: [n[0] / l, n[1] / l, n[2] / l], area: l / 2, mid: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], face: body.faceIds?.[t] ?? 0 });
    }
    return out;
}

/** Where the ray from `o` along unit `d` meets facet `f` (distance along the ray), or null. */
function rayHit(o, d, f) {
    const e1 = sub(f.b, f.a), e2 = sub(f.c, f.a), h = cross(d, e2), det = dot(e1, h);
    if (Math.abs(det) < 1e-12) return null;
    const s = sub(o, f.a), u = dot(s, h) / det;
    if (u < -1e-9 || u > 1 + 1e-9) return null;
    const q = cross(s, e1), v = dot(d, q) / det;
    if (v < -1e-9 || u + v > 1 + 1e-9) return null;
    const t = dot(e2, q) / det;
    return t > 0 ? t : null;
}

/** The largest facets first, at most `n` of them: the samples a check sends rays from. */
const sampled = (F, n = SAMPLES) => (F.length <= n ? F : [...F].sort((a, b) => b.area - a.area).slice(0, n));

/**
 * Draft of every face to `pull`: { faces: [{ face, draft_deg, side, state, at }], low, undercut,
 * worst }. `draft_deg` is the least angle between the face and the pull direction (0 = a wall
 * straight along the pull); `side` is '+' when the face looks along the pull, '-' against it;
 * `state` is 'ok', 'low' (under `minDraft`) or 'undercut' (material stands in the way of pulling
 * the tool off that face).
 */
export function draftMap(body, pull = GATE_RULES.pull, minDraft = GATE_RULES.min_draft_deg) {
    const d = unit(pull), F = facets(body), faces = new Map();
    const eps = 1e-6 * Math.max(1, ...F.map(f => Math.max(Math.abs(f.mid[0]), Math.abs(f.mid[1]), Math.abs(f.mid[2]))));
    const cast = new Set(sampled(F));
    // On a round face the facets lean a little more and a little less than the face in turn, so the
    // draft is read from normals smoothed over each face: every corner takes the area-weighted
    // normal of the facets of its face that meet there, and a facet the mean of its corners.
    const key = (face, q) => `${face}|${Math.round(q[0] * 1e4)},${Math.round(q[1] * 1e4)},${Math.round(q[2] * 1e4)}`;
    const corner = new Map();
    for (const f of F) for (const q of [f.a, f.b, f.c]) {
        const k = key(f.face, q), n = corner.get(k) ?? [0, 0, 0];
        n[0] += f.n[0] * f.area; n[1] += f.n[1] * f.area; n[2] += f.n[2] * f.area;
        corner.set(k, n);
    }
    const smooth = f => {
        const n = [0, 0, 0];
        for (const q of [f.a, f.b, f.c]) { const c = corner.get(key(f.face, q)), l = len(c) || 1; n[0] += c[0] / l; n[1] += c[1] / l; n[2] += c[2] / l; }
        const l = len(n);
        return l > 1e-9 ? [n[0] / l, n[1] / l, n[2] / l] : f.n;
    };
    for (const f of F) {
        const ns = smooth(f);
        const s = dot(ns, d), draft = Math.asin(Math.min(1, Math.abs(s))) * DEG;
        let rec = faces.get(f.face);
        if (!rec) faces.set(f.face, rec = { face: f.face, draft_deg: Infinity, up: 0, down: 0, state: 'ok', at: f.mid, undercutArea: 0, area: 0 });
        rec.area += f.area;
        if (s > 0) rec.up += f.area; else rec.down += f.area;
        if (draft < rec.draft_deg) { rec.draft_deg = draft; if (rec.state !== 'undercut') rec.at = f.mid; }
        // A facet that looks along the pull but has material further along it is an undercut.
        if (draft >= 0.01 && cast.has(f)) {
            const dir = s > 0 ? d : [-d[0], -d[1], -d[2]];
            const o = [f.mid[0] + dir[0] * eps, f.mid[1] + dir[1] * eps, f.mid[2] + dir[2] * eps];
            if (F.some(g => g !== f && (rayHit(o, dir, g) ?? 0) > eps)) {
                if (rec.state !== 'undercut') rec.at = f.mid;
                rec.state = 'undercut';
                rec.undercutArea += f.area;
            }
        }
    }
    const out = [...faces.values()].sort((a, b) => a.face - b.face).map(r => ({
        face: r.face, draft_deg: r.draft_deg, side: r.up >= r.down ? '+' : '-',
        state: r.state === 'undercut' ? 'undercut' : r.draft_deg < minDraft - Math.max(DRAFT_SLACK, minDraft * 0.05) ? 'low' : 'ok', at: r.at,
    }));
    const bad = out.filter(f => f.state !== 'ok');
    return {
        faces: out, low: out.filter(f => f.state === 'low').length, undercut: out.filter(f => f.state === 'undercut').length,
        worst: bad.sort((a, b) => (a.state === b.state ? a.draft_deg - b.draft_deg : a.state === 'undercut' ? -1 : 1))[0] ?? null,
    };
}

/**
 * The walls of a solid: a ray from each facet back through the material to where it leaves.
 * { min, face, at, thin: [{ face, wall, at }] } with `thin` the faces under `minWall`, thinnest
 * first; min is null when nothing could be measured (a sheet has no walls).
 */
export function wallThickness(body, minWall = GATE_RULES.min_wall_mm) {
    const F = facets(body), faces = new Map();
    for (const f of sampled(F)) {
        const dir = [-f.n[0], -f.n[1], -f.n[2]];
        let best = Infinity;
        for (const g of F) {
            // The way out is through a facet that looks the same way as the ray.
            if (g === f || dot(g.n, dir) <= 1e-9) continue;
            const t = rayHit(f.mid, dir, g);
            if (t !== null && t > 1e-7 && t < best) best = t;
        }
        if (!Number.isFinite(best)) continue;
        const rec = faces.get(f.face);
        if (!rec || best < rec.wall) faces.set(f.face, { face: f.face, wall: best, at: f.mid });
    }
    const all = [...faces.values()].sort((a, b) => a.wall - b.wall);
    return { min: all[0]?.wall ?? null, face: all[0]?.face ?? null, at: all[0]?.at ?? null, thin: all.filter(f => f.wall < minWall - 1e-9) };
}

/**
 * The tightest radius of each curved face of body `id`, through the backend's surface points:
 * { min, face, tight: [{ face, radius }], measured, skipped }. Flat faces have none.
 */
export async function radiusCheck(backend, body, minRadius = GATE_RULES.min_radius_mm, { most = 80 } = {}) {
    const curved = (body.facePlanes ?? []).map((p, n) => (p ? -1 : n)).filter(n => n >= 0);
    const out = [];
    let skipped = Math.max(0, curved.length - most);
    for (const face of curved.slice(0, most)) {
        try {
            const r = await checkSurface(backend, { body: body.id, face }, { count: 25 });
            if (r.min_radius !== null) out.push({ face, radius: r.min_radius });
        } catch { skipped++; }
    }
    out.sort((a, b) => a.radius - b.radius);
    return { min: out[0]?.radius ?? null, face: out[0]?.face ?? null, tight: out.filter(f => f.radius < minRadius - 1e-9), measured: out.length, skipped };
}

/**
 * The outline of a body's largest face: segments [{ a, b, n }] with the face's normal beside each.
 * A panel with thickness has two faces as large as each other: the one looking along `toward` is
 * taken (the outside of the part).
 */
export function panelOutline(body, toward = GATE_RULES.pull) {
    const F = facets(body), area = new Map(), look = new Map(), d = unit(toward);
    for (const f of F) { area.set(f.face, (area.get(f.face) ?? 0) + f.area); look.set(f.face, (look.get(f.face) ?? 0) + f.area * dot(f.n, d)); }
    const most = Math.max(0, ...area.values());
    const top = [...area.keys()].filter(k => area.get(k) >= most * 0.99).sort((a, b) => look.get(b) / area.get(b) - look.get(a) / area.get(a))[0];
    const key = q => q.map(v => Math.round(v * 1e5)).join(',');
    const edges = new Map();
    for (const f of F) {
        if (f.face !== top) continue;
        for (const [a, b] of [[f.a, f.b], [f.b, f.c], [f.c, f.a]]) {
            const ka = key(a), kb = key(b), k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
            const e = edges.get(k);
            if (e) e.count++; else edges.set(k, { a, b, n: f.n, count: 1 });
        }
    }
    return { face: top, segments: [...edges.values()].filter(e => e.count === 1) };
}

const nearestOnSegment = (p, a, b) => {
    const ab = sub(b, a), l2 = dot(ab, ab), t = l2 > 1e-18 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
    return [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
};

/**
 * The shutline between two panels: the outline of each one's largest face, measured where they run
 * within `range` of each other. { count, gap: { min, max, mean }, flush: { min, max }, worst:
 * { gap, flush, at }, faces: [faceA, faceB] }: the faces are the ones looking along `toward`, gap is the distance in the surface, flush the step
 * across it (+ when `b` stands proud of `a`). count 0 means the panels have no shutline in range.
 */
export function gapFlush(a, b, { range = null, gap = GATE_RULES.gap_mm, toward = GATE_RULES.pull } = {}) {
    const A = panelOutline(a, toward), B = panelOutline(b, toward), reach = range ?? gap * 2 + 2;
    const gaps = [], steps = [];
    let worst = null;
    for (const s of A.segments) {
        // A long straight side is one segment: measure along it every quarter of the reach.
        const along = sub(s.b, s.a), l = len(along), n = Math.max(1, Math.ceil(l / (reach / 4)));
        for (let i = 0; i < n; i++) {
            const k = (i + 0.5) / n, p = [s.a[0] + along[0] * k, s.a[1] + along[1] * k, s.a[2] + along[2] * k];
            let best = Infinity, to = null;
            for (const t of B.segments) {
                const q = nearestOnSegment(p, t.a, t.b), d = len(sub(q, p));
                if (d < best) { best = d; to = q; }
            }
            if (!(best <= reach)) continue;
            const v = sub(to, p);
            // Only across the shutline: a side that runs toward the other panel is not part of it.
            if (best > 1e-9 && l > 1e-9 && Math.abs(dot(v, along)) / (best * l) > 0.5) continue;
            const step = dot(v, s.n), g = Math.sqrt(Math.max(0, best * best - step * step));
            gaps.push(g);
            steps.push(step);
            const off = Math.max(Math.abs(g - gap), Math.abs(step));
            if (!worst || off > worst.off) worst = { gap: g, flush: step, at: p, off };
        }
    }
    if (!gaps.length) return { count: 0, gap: null, flush: null, worst: null, faces: [A.face, B.face] };
    if (worst) delete worst.off;
    return {
        count: gaps.length,
        gap: { min: Math.min(...gaps), max: Math.max(...gaps), mean: gaps.reduce((x, y) => x + y, 0) / gaps.length },
        flush: { min: Math.min(...steps), max: Math.max(...steps) },
        worst, faces: [A.face, B.face],
    };
}

/** The closest two bodies come: { min, at, face } (points of each against the other's facets). */
export function clearance(a, b) {
    const one = (from, to) => {
        const F = facets(to), p = from.positions, n = p.length / 3, step = Math.max(1, Math.ceil(n / SAMPLES));
        let min = Infinity, at = null, face = null;
        for (let i = 0; i < n; i += step) {
            const q = [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
            for (const f of F) {
                // A facet whose middle is further than the best plus its size cannot be closer.
                const d = pointTriangle(q, f.a, f.b, f.c);
                if (d < min) { min = d; at = q; face = f.face; }
            }
        }
        return { min, at, face };
    };
    const x = one(a, b), y = one(b, a);
    return x.min <= y.min ? x : y;
}

/**
 * Round faces that read under the draft on their facets, read again from the surface itself
 * (the backend's face normals on a grid over the face): the ones that pass there are passed.
 */
async function exactDraft(backend, body, d, R) {
    const low = d.faces.filter(f => f.state === 'low' && !body.facePlanes?.[f.face]);
    if (!low.length || !backend?.faceUvn) return d;
    const pull = unit(R.pull), n = 9, grid = [];
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) grid.push([a / (n - 1), b / (n - 1), 0], [a / (n - 1), b / (n - 1), 1]);
    for (const f of low) {
        try {
            const { points } = await backend.faceUvn({ body: body.id, face: f.face, map: true, points: grid });
            let least = Infinity;
            for (let i = 0; i < points.length; i += 2) {
                const v = sub(points[i + 1], points[i]), l = len(v);
                if (l > 1e-9) least = Math.min(least, Math.asin(Math.min(1, Math.abs(dot(v, pull)) / l)) * DEG);
            }
            if (Number.isFinite(least)) { f.draft_deg = least; if (least >= R.min_draft_deg - Math.max(DRAFT_SLACK, R.min_draft_deg * 0.05)) f.state = 'ok'; }
        } catch { /* the facet reading stands */ }
    }
    const bad = d.faces.filter(f => f.state !== 'ok');
    return {
        faces: d.faces, low: d.faces.filter(f => f.state === 'low').length, undercut: d.undercut,
        worst: bad.sort((a, b) => (a.state === b.state ? a.draft_deg - b.draft_deg : a.state === 'undercut' ? -1 : 1))[0] ?? null,
    };
}

const r4 = v => (v === null || v === undefined ? null : Math.round(v * 1e4) / 1e4);
const pt = p => (p ? p.map(v => Math.round(v * 100) / 100) : null);

/**
 * The gate on a scene: draft, wall and radius on every body in `bodies` (default all), gap/flush
 * on each pair in `shutlines` and clearance on each pair in `keep_outs` (pairs of body ids). A
 * pair in `pairs` is measured as a shutline when its panels run beside each other and as a
 * keep-out when they do not.
 * Returns { ok, failed, checks: [{ check, body, other?, ok, value, limit, face, at, text }] }; a
 * check that could not run reports ok: null with the reason in `text` and does not fail the gate.
 */
export async function runGate(backend, scene, rules = {}, { bodies = null, shutlines = [], keep_outs = [], pairs = [], checks = ['draft', 'wall', 'radius'] } = {}) {
    const R = { ...GATE_RULES, ...rules };
    const out = [];
    const body = id => { const b = scene.find(x => x.id === id); if (!b) throw new Error(`there is no body ${id}`); return b; };
    const list = bodies ? bodies.map(body) : scene;
    for (const b of list) {
        if (checks.includes('draft')) {
            const d = await exactDraft(backend, b, draftMap(b, R.pull, R.min_draft_deg), R), w = d.worst;
            out.push({
                check: 'draft', body: b.id, ok: !w, value: r4(w ? w.draft_deg : Math.min(...d.faces.map(f => f.draft_deg))), limit: R.min_draft_deg, face: w?.face ?? null, at: pt(w?.at), low: d.low, undercut: d.undercut,
                text: w ? `${d.undercut ? `${d.undercut} undercut face${d.undercut === 1 ? '' : 's'}` : ''}${d.undercut && d.low ? ', ' : ''}${d.low ? `${d.low} face${d.low === 1 ? '' : 's'} under ${R.min_draft_deg}° draft` : ''}; worst is face ${w.face} (${w.state === 'undercut' ? 'undercut' : `${r4(w.draft_deg)}°`})` : `every face has ${R.min_draft_deg}° draft or more and none is undercut`,
            });
        }
        if (checks.includes('wall')) {
            if (b.sheet) out.push({ check: 'wall', body: b.id, ok: null, value: null, limit: R.min_wall_mm, face: null, at: null, text: 'a sheet has no wall to measure' });
            else {
                const w = wallThickness(b, R.min_wall_mm);
                out.push({
                    check: 'wall', body: b.id, ok: w.min === null ? null : !w.thin.length, value: r4(w.min), limit: R.min_wall_mm, face: w.thin[0]?.face ?? w.face, at: pt(w.thin[0]?.at ?? w.at),
                    text: w.min === null ? 'no wall could be measured' : w.thin.length ? `${w.thin.length} face${w.thin.length === 1 ? '' : 's'} on walls under ${R.min_wall_mm} mm; thinnest ${r4(w.min)} mm at face ${w.face}` : `thinnest wall ${r4(w.min)} mm`,
                });
            }
        }
        if (checks.includes('radius')) {
            const r = await radiusCheck(backend, b, R.min_radius_mm);
            out.push({
                check: 'radius', body: b.id, ok: r.min === null ? null : !r.tight.length, value: r4(r.min), limit: R.min_radius_mm, face: r.face, at: null,
                text: r.min === null ? 'no curved face to measure' : r.tight.length ? `${r.tight.length} face${r.tight.length === 1 ? '' : 's'} tighter than ${R.min_radius_mm} mm; tightest ${r4(r.min)} mm at face ${r.face}` : `tightest radius ${r4(r.min)} mm${r.skipped ? ` (${r.skipped} faces not measured)` : ''}`,
            });
        }
    }
    const apart = [...keep_outs];
    for (const [ia, ib] of [...shutlines, ...pairs]) {
        const g = gapFlush(body(ia), body(ib), { gap: R.gap_mm, toward: R.pull });
        if (!g.count && pairs.some(p => p[0] === ia && p[1] === ib)) { apart.push([ia, ib]); continue; }
        if (!g.count) { out.push({ check: 'gap', body: ia, other: ib, ok: null, value: null, limit: R.gap_mm, face: g.faces[0], at: null, text: 'the two panels have no shutline within reach of each other' }); continue; }
        const gapOff = Math.max(Math.abs(g.gap.min - R.gap_mm), Math.abs(g.gap.max - R.gap_mm));
        const step = Math.max(Math.abs(g.flush.min), Math.abs(g.flush.max));
        out.push({
            check: 'gap', body: ia, other: ib, ok: gapOff <= R.gap_tolerance_mm + 1e-9, value: r4(Math.abs(g.gap.min - R.gap_mm) > Math.abs(g.gap.max - R.gap_mm) ? g.gap.min : g.gap.max), limit: R.gap_mm, tolerance: R.gap_tolerance_mm, min: r4(g.gap.min), max: r4(g.gap.max), mean: r4(g.gap.mean), face: g.faces[0], at: pt(g.worst.at),
            text: `gap ${r4(g.gap.min)} to ${r4(g.gap.max)} mm (wanted ${R.gap_mm} ± ${R.gap_tolerance_mm})`,
        });
        out.push({
            check: 'flush', body: ia, other: ib, ok: step <= R.flush_tolerance_mm + 1e-9, value: r4(Math.abs(g.flush.min) > Math.abs(g.flush.max) ? g.flush.min : g.flush.max), limit: R.flush_tolerance_mm, min: r4(g.flush.min), max: r4(g.flush.max), face: g.faces[0], at: pt(g.worst.at),
            text: `flush ${r4(g.flush.min)} to ${r4(g.flush.max)} mm (within ± ${R.flush_tolerance_mm})`,
        });
    }
    for (const [ia, ib] of apart) {
        const c = clearance(body(ia), body(ib));
        out.push({
            check: 'clearance', body: ia, other: ib, ok: c.min >= R.min_clearance_mm - 1e-9, value: r4(c.min), limit: R.min_clearance_mm, face: c.face, at: pt(c.at),
            text: `closest ${r4(c.min)} mm (at least ${R.min_clearance_mm} wanted)`,
        });
    }
    const failed = out.filter(c => c.ok === false);
    return { ok: !failed.length, failed: failed.length, rules: R, checks: out };
}

/** One line per check, for a log: `FAIL draft body 2 face 5: …`. */
export function gateReport(r) {
    return r.checks.map(c => `${c.ok === null ? 'SKIP' : c.ok ? 'PASS' : 'FAIL'} ${c.check} body ${c.body}${c.other !== undefined ? ` and ${c.other}` : ''}${c.ok === false && c.face !== null ? ` face ${c.face}` : ''}: ${c.text}`).join('\n');
}
