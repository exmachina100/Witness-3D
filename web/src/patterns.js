// Pattern presets (beyond Plasticity): ready-made 2D patterns for the Pattern workspace. Each preset
// fills a flat region with cells from a handful of plain controls (size, gap, margin, angle, vary,
// seed), the way Grasshopper perforation scripts and PanelingTools do with a node graph. Pure: no
// kernel, no DOM. Cells come back as closed polygons in the region's own 2D coordinates (mm), plus
// circles as { c, r } so the kernel can make true circles.
//
//   generate(preset, region, params) -> { cells: [{ pts: [[x,y]...], circle?: { c, r } }], dropped }
//   region = { outer: [[x,y]...], holes: [[[x,y]...]...] }  (closed polygons, any winding)

const TAU = Math.PI * 2;

/** The presets, in gallery order. `use` lists the controls a preset reads besides the common ones. */
export const PRESETS = [
    { id: 'dots', name: 'DOTS', group: 'GRID', about: 'Round holes on a square grid' },
    { id: 'dots-stagger', name: 'STAGGERED DOTS', group: 'GRID', about: 'Round holes, every other row shifted (the classic perforated sheet)' },
    { id: 'squares', name: 'SQUARES', group: 'GRID', about: 'Square openings: a grille' },
    { id: 'bricks', name: 'BRICKS', group: 'GRID', about: 'Long rectangles, rows shifted like brickwork', use: ['aspect'] },
    { id: 'slots', name: 'SLOTS', group: 'GRID', about: 'Round-ended slots, rows shifted', use: ['aspect'] },
    { id: 'stripes', name: 'STRIPES', group: 'GRID', about: 'Bars across the whole face: louvres or ribs' },
    { id: 'hex', name: 'HONEYCOMB', group: 'CELLS', about: 'Hexagons packed edge to edge' },
    { id: 'diamonds', name: 'DIAMONDS', group: 'CELLS', about: 'Squares on their points' },
    { id: 'triangles', name: 'TRIANGLES', group: 'CELLS', about: 'Triangles, alternately up and down' },
    { id: 'voronoi', name: 'VORONOI', group: 'CELLS', about: 'Organic cells around scattered points', use: ['seed', 'round'] },
    { id: 'scatter', name: 'SCATTER', group: 'ORGANIC', about: 'Round holes scattered evenly at random', use: ['seed'] },
    { id: 'rings', name: 'RINGS', group: 'RADIAL', about: 'Round holes on circles about the centre' },
    { id: 'sunflower', name: 'SUNFLOWER', group: 'RADIAL', about: 'Round holes on a sunflower spiral' },
    { id: 'waves', name: 'WAVES', group: 'ORGANIC', about: 'Wavy bands across the face', use: ['aspect'] },
];
export const presetOf = id => PRESETS.find(p => p.id === id) ?? null;

/** Default controls; every preset reads size, gap, margin, angle, vary and varyRadius. */
export const DEFAULTS = { size: 6, gap: 3, margin: 3, angle: 0, vary: 0, varyAt: [0, 0], varyRadius: 40, aspect: 3, seed: 1, round: 0.3 };
export const LIMITS = { size: [0.2, 500], gap: [0.1, 500], margin: [0, 500], angle: [-180, 180], vary: [-0.9, 0.9], varyRadius: [1, 5000], aspect: [1.2, 20], seed: [1, 9999], round: [0, 0.9] };
/** The most cells one pattern may make (the kernel cuts each one). */
export const MAX_CELLS = 1500;

export function cleanParams(p = {}) {
    const out = { ...DEFAULTS };
    for (const k of Object.keys(LIMITS)) {
        const v = Number(p[k]);
        if (Number.isFinite(v)) out[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v));
    }
    out.seed = Math.round(out.seed);
    if (Array.isArray(p.varyAt) && p.varyAt.length === 2 && p.varyAt.every(Number.isFinite)) out.varyAt = [p.varyAt[0], p.varyAt[1]];
    return out;
}

// --- small geometry ---------------------------------------------------------------------------
function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const rot = ([x, y], a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
export function bounds(poly) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
export function inside(poly, [x, y]) {
    let on = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) on = !on;
    }
    return on;
}
function segDist([px, py], [ax, ay], [bx, by]) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function edgeDist(poly, p) {
    let d = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segDist(p, poly[j], poly[i]));
    return d;
}
/** Whether every point of the cell is inside the region, at least `margin` from its outline and holes. */
export function fits(region, pts, margin) {
    for (const p of pts) {
        if (!inside(region.outer, p) || edgeDist(region.outer, p) < margin) return false;
        for (const h of region.holes ?? []) if (inside(h, p) || edgeDist(h, p) < margin) return false;
    }
    // A hole wholly inside the cell (none of the cell's points in it) is caught by its own points.
    for (const h of region.holes ?? []) if (h.length && inside(pts, h[0])) return false;
    return true;
}
const ngon = (c, r, n, turn = 0) => Array.from({ length: n }, (_, i) => [c[0] + r * Math.cos(turn + i * TAU / n), c[1] + r * Math.sin(turn + i * TAU / n)]);
const circlePts = (c, r) => ngon(c, r, Math.max(16, Math.min(48, Math.round(r * 4))));
const rect = (c, w, h) => [[c[0] - w / 2, c[1] - h / 2], [c[0] + w / 2, c[1] - h / 2], [c[0] + w / 2, c[1] + h / 2], [c[0] - w / 2, c[1] + h / 2]];
function slot(c, len, wide) {
    const r = wide / 2, half = Math.max(0, len / 2 - r), pts = [], n = 8;
    for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + i * Math.PI / n; pts.push([c[0] + half + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
    for (let i = 0; i <= n; i++) { const a = Math.PI / 2 + i * Math.PI / n; pts.push([c[0] - half + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
    return pts;
}
/** A convex polygon cut by the half-plane nearer `a` than `b`. */
function clipNearer(poly, a, b) {
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, nx = b[0] - a[0], ny = b[1] - a[1];
    const side = p => (p[0] - mx) * nx + (p[1] - my) * ny;
    const out = [];
    for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
        if (sp <= 0) out.push(p);
        if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    return out;
}
function centroid(poly) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
        a += f; cx += (poly[j][0] + poly[i][0]) * f; cy += (poly[j][1] + poly[i][1]) * f;
    }
    return Math.abs(a) < 1e-12 ? poly[0] : [cx / (3 * a), cy / (3 * a)];
}
/** The polygon moved in by `d` towards its centroid's side (convex cells), corners rounded by `round`. */
function insetConvex(poly, d, round = 0) {
    const c = centroid(poly), n = poly.length, lines = [];
    for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n];
        let nx = -(b[1] - a[1]), ny = b[0] - a[0];
        const l = Math.hypot(nx, ny);
        if (l < 1e-9) continue;
        nx /= l; ny /= l;
        if ((c[0] - a[0]) * nx + (c[1] - a[1]) * ny < 0) { nx = -nx; ny = -ny; }
        lines.push({ p: [a[0] + nx * d, a[1] + ny * d], n: [nx, ny] });
    }
    let out = ngon(c, 1e5, 4);
    for (const ln of lines) {
        const side = p => (p[0] - ln.p[0]) * ln.n[0] + (p[1] - ln.p[1]) * ln.n[1], next = [];
        for (let i = 0; i < out.length; i++) {
            const p = out[i], q = out[(i + 1) % out.length], sp = side(p), sq = side(q);
            if (sp >= 0) next.push(p);
            if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) { const t = sp / (sp - sq); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
        }
        out = next;
        if (out.length < 3) return [];
    }
    if (round <= 0) return out;
    // Corner cutting (Chaikin), twice: soft corners without leaving the cell.
    for (let k = 0; k < 2; k++) {
        const next = [], t = 0.25 * Math.min(1, round * 2);
        for (let i = 0; i < out.length; i++) {
            const p = out[i], q = out[(i + 1) % out.length];
            next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], [p[0] + (q[0] - p[0]) * (1 - t), p[1] + (q[1] - p[1]) * (1 - t)]);
        }
        out = next;
    }
    return out;
}

// --- the presets --------------------------------------------------------------------------------
/** Lattice points covering a box of half-size R about the origin: step dx, dy, odd rows shifted. */
function lattice(R, dx, dy, shift = 0) {
    const out = [], ny = Math.ceil(R / dy) + 1, nx = Math.ceil(R / dx) + 1;
    for (let j = -ny; j <= ny; j++) for (let i = -nx; i <= nx; i++) out.push({ c: [i * dx + (j & 1 ? shift : 0), j * dy], i, j });
    return out;
}

/**
 * The preset's cells over `region`. Cells that would cross the outline, a hole or the margin are
 * left out (counted in `dropped`), so every cell is whole.
 */
export function generate(preset, region, params) {
    const p = cleanParams(params), b = bounds(region.outer), o = [b.cx, b.cy];
    const R = Math.hypot(b.w, b.h) / 2 + p.size + p.gap, a = p.angle * Math.PI / 180;
    const pitch = p.size + p.gap;
    if ((2 * R / pitch) ** 2 > MAX_CELLS * 6 && preset !== 'stripes' && preset !== 'waves') return { cells: [], dropped: 0, tooMany: true };
    // Size factor at a point: vary > 0 grows away from the point, < 0 shrinks away from it.
    const at = [p.varyAt[0], p.varyAt[1]];
    const scale = c => {
        if (!p.vary) return 1;
        const t = Math.min(1, Math.hypot(c[0] - at[0], c[1] - at[1]) / p.varyRadius);
        return p.vary > 0 ? 1 - p.vary * (1 - t) : 1 + p.vary * t;
    };
    const place = q => { const r = rot(q, a); return [r[0] + o[0], r[1] + o[1]]; };
    const raw = [];   // { pts (local, before rotation), circle? }
    const s = p.size;
    const add = (c, make, round) => { const k = scale(place(c)); if (k * s < 0.05) return; raw.push(make(k, c, round)); };
    const circ = (k, c) => ({ circle: { c, r: k * s / 2 } });
    switch (preset) {
        case 'dots': for (const { c } of lattice(R, pitch, pitch)) add(c, circ); break;
        case 'dots-stagger': for (const { c } of lattice(R, pitch, pitch * Math.sqrt(3) / 2, pitch / 2)) add(c, circ); break;
        case 'squares': for (const { c } of lattice(R, pitch, pitch)) add(c, (k, c) => ({ pts: rect(c, k * s, k * s) })); break;
        case 'bricks': { const w = s * p.aspect; for (const { c } of lattice(R, w + p.gap, pitch, (w + p.gap) / 2)) add(c, (k, c) => ({ pts: rect(c, k * w, k * s) })); break; }
        case 'slots': { const w = s * p.aspect; for (const { c } of lattice(R, w + p.gap, pitch, (w + p.gap) / 2)) add(c, (k, c) => ({ pts: slot(c, k * w, k * s) })); break; }
        case 'stripes': for (let y = -Math.ceil(R / pitch) * pitch; y <= R; y += pitch) raw.push({ strip: [y - s / 2, y + s / 2] }); break;
        case 'hex': { const r = s / Math.sqrt(3), dx = s + p.gap; for (const { c } of lattice(R, dx, dx * Math.sqrt(3) / 2, dx / 2)) add(c, (k, c) => ({ pts: ngon(c, k * r, 6, Math.PI / 6) })); break; }
        case 'diamonds': { const d = s * Math.SQRT2 + p.gap * Math.SQRT2; for (const { c } of lattice(R, d, d / 2, d / 2)) add(c, (k, c) => ({ pts: ngon(c, k * s / Math.SQRT2, 4, 0) })); break; }
        case 'triangles': {
            // Side s triangles in rows; neighbours point up and down, a gap apart all round.
            const side = s + p.gap * Math.sqrt(3), h = side * Math.sqrt(3) / 2, r = s / Math.sqrt(3);
            const ny = Math.ceil(R / h) + 1, nx = Math.ceil(R / (side / 2)) + 1;
            for (let j = -ny; j <= ny; j++) for (let i = -nx; i <= nx; i++) {
                const up = ((i + j) & 1) === 0, c = [i * side / 2, j * h + (up ? -h / 6 : h / 6)];
                add(c, (k, c) => ({ pts: ngon(c, k * r, 3, up ? Math.PI / 2 : -Math.PI / 2) }));
            }
            break;
        }
        case 'rings': {
            raw.push(...(scale(place([0, 0])) * s >= 0.05 ? [circ(scale(place([0, 0])), [0, 0])] : []));
            for (let n = 1; n * pitch <= R; n++) {
                const rr = n * pitch, count = Math.max(6, Math.floor(TAU * rr / pitch));
                for (let i = 0; i < count; i++) add([rr * Math.cos(i * TAU / count), rr * Math.sin(i * TAU / count)], circ);
            }
            break;
        }
        case 'sunflower': {
            const golden = Math.PI * (3 - Math.sqrt(5)), k0 = pitch * 0.56;
            for (let n = 0; k0 * Math.sqrt(n) <= R && n < MAX_CELLS * 4; n++) { const rr = k0 * Math.sqrt(n); add([rr * Math.cos(n * golden), rr * Math.sin(n * golden)], circ); }
            break;
        }
        case 'scatter': {
            // Jittered staggered grid: even cover, no two closer than a gap.
            const rand = rng(p.seed), j = p.gap * 0.45;
            for (const { c } of lattice(R, pitch, pitch * Math.sqrt(3) / 2, pitch / 2)) add([c[0] + (rand() - 0.5) * 2 * j, c[1] + (rand() - 0.5) * 2 * j], (k, c) => circ(k * (0.7 + 0.3 * rand()), c));
            break;
        }
        case 'voronoi': {
            const rand = rng(p.seed), sites = [];
            for (const { c } of lattice(R, pitch, pitch * Math.sqrt(3) / 2, pitch / 2)) sites.push([c[0] + (rand() - 0.5) * pitch * 0.8, c[1] + (rand() - 0.5) * pitch * 0.8]);
            // Each site's cell: a big square cut by its neighbours' bisectors (near ones are enough).
            const cellR = pitch * 2.6, grid = new Map(), key = (x, y) => `${Math.floor(x / cellR)},${Math.floor(y / cellR)}`;
            sites.forEach((q, n) => { const k = key(q[0], q[1]); grid.set(k, [...(grid.get(k) ?? []), n]); });
            sites.forEach((q, n) => {
                let cell = rect(q, cellR * 2, cellR * 2);
                const gx = Math.floor(q[0] / cellR), gy = Math.floor(q[1] / cellR);
                for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const m of grid.get(`${gx + dx},${gy + dy}`) ?? []) {
                    if (m === n) continue;
                    if (Math.hypot(sites[m][0] - q[0], sites[m][1] - q[1]) > cellR) continue;
                    cell = clipNearer(cell, q, sites[m]);
                    if (cell.length < 3) return;
                }
                const k = scale(place(q)), inset = p.gap / 2 + (1 - k) * (s / 2);
                const pts = insetConvex(cell, inset, p.round);
                if (pts.length >= 3) raw.push({ pts });
            });
            break;
        }
        case 'waves': {
            const amp = s * 0.6, wave = s * p.aspect * 2, n = Math.max(24, Math.ceil(2 * R / (wave / 12)));
            for (let y = -Math.ceil(R / (pitch + amp)) * (pitch + amp); y <= R; y += pitch + amp) raw.push({ wave: { y, amp, wave, n, half: s / 2 } });
            break;
        }
        default: return { cells: [], dropped: 0, unknown: true };
    }
    // Bands (stripes, waves) are clipped to the region's box inside the margin, then tested whole.
    const cells = [];
    let dropped = 0;
    const keep = (pts, circle) => {
        if (pts.length < 3) return;
        if (!fits(region, pts, p.margin)) { dropped++; return; }
        cells.push(circle ? { pts, circle } : { pts });
    };
    for (const r of raw) {
        if (cells.length >= MAX_CELLS) return { cells, dropped, tooMany: true };
        if (r.circle) { const c = place(r.circle.c); keep(circlePts(c, r.circle.r), { c, r: r.circle.r }); }
        else if (r.pts) keep(r.pts.map(place));
        else {
            // A band: sample it, keep the runs that fit as separate bars.
            const N = r.wave ? r.wave.n : Math.max(2, Math.ceil(2 * R / Math.max(1, p.size)));
            const top = x => r.wave ? r.wave.y + r.wave.half + r.wave.amp * Math.sin(x * TAU / r.wave.wave) : r.strip[1];
            const bot = x => r.wave ? r.wave.y - r.wave.half + r.wave.amp * Math.sin(x * TAU / r.wave.wave) : r.strip[0];
            let run = [];
            const flush = () => { if (run.length >= 2) keep([...run.map(x => place([x, bot(x)])), ...run.slice().reverse().map(x => place([x, top(x)]))]); run = []; };
            for (let i = 0; i <= N; i++) {
                const x = -R + i * 2 * R / N;
                const ok = fits(region, [place([x, bot(x)]), place([x, top(x)]), place([x, (bot(x) + top(x)) / 2])], p.margin);
                if (ok) run.push(x); else { if (run.length === 1) dropped++; flush(); }
            }
            flush();
        }
    }
    return { cells, dropped };
}

/** A small preview of a preset as SVG path data, for its gallery tile (a w × h box, y down). */
export function thumbnail(preset, w = 64, h = 44) {
    const region = { outer: rect([0, 0], w, h), holes: [] };
    const params = { size: preset === 'stripes' || preset === 'waves' ? 4 : preset === 'voronoi' ? 9 : 7, gap: preset === 'voronoi' ? 2.5 : 3.5, margin: 2.5, aspect: preset === 'waves' ? 2 : 2.4, seed: 7 };
    return generate(preset, region, params).cells.map(c => 'M' + c.pts.map(q => `${(q[0] + w / 2).toFixed(1)} ${(h / 2 - q[1]).toFixed(1)}`).join('L') + 'Z').join('');
}
