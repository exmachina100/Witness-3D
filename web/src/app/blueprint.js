// Blueprint (beyond Plasticity, which has reference images only): one sheet with the views of an
// object (top, side, front, rear), a rectangle for each view, one scale for the sheet, and the views
// stood on their planes round the origin as reference images. The app finds the views and measures
// them; a person or an AI model sets one real length. Nothing here draws: App.js does that.
//
// Sheet coordinates are picture pixels, x to the right and y down. Model coordinates are the
// kernel's (y up): the user's x is model x, the user's z (up) is model y, the user's y (back) is
// model -z. The object's length lies along x, its width along the user's y, its height along z.

export const VIEWS = ['top', 'side', 'front', 'rear'];
export const EXTENTS = ['length', 'width', 'height'];

/** Which picture direction of a view shows which size of the object. */
const SHOWS = {
    top: { length: 'w', width: 'h' },
    side: { length: 'w', height: 'h' },
    front: { width: 'w', height: 'h' },
    rear: { width: 'w', height: 'h' },
};

/**
 * Each view's frame in model coordinates: `right` and `up` are where the picture's right and up
 * point, and `foot` says which point of the drawn object stands on the origin: its middle (top
 * view) or the middle of its lowest line (the standing views, so the ground is z = 0).
 * The front view is seen from the low x end, the rear view from the high x end.
 */
export const FRAMES = {
    top: { right: [1, 0, 0], up: [0, 0, -1], foot: 'middle' },
    side: { right: [1, 0, 0], up: [0, 1, 0], foot: 'bottom' },
    front: { right: [0, 0, 1], up: [0, 1, 0], foot: 'bottom' },
    rear: { right: [0, 0, -1], up: [0, 1, 0], foot: 'bottom' },
};

export function newBlueprint() {
    return { sheet: null, views: {}, scale: null, opacity: 0.6, locked: true, images: {} };
}

const isBox = b => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[2] > 0 && b[3] > 0;

/** What is wrong with a stored blueprint, so a file's bad entry is left out. */
export function checkBlueprint(bp) {
    const bad = [];
    if (!bp || typeof bp !== 'object') return ['blueprint'];
    if (bp.sheet !== null) {
        const s = bp.sheet;
        if (typeof s?.src !== 'string' || !/^data:image\/(png|jpeg);base64,/.test(s.src)) bad.push('sheet picture');
        if (!(s?.width > 0) || !(s?.height > 0)) bad.push('sheet size');
    }
    if (!bp.views || typeof bp.views !== 'object') bad.push('views');
    else for (const [k, v] of Object.entries(bp.views)) if (!VIEWS.includes(k) || !isBox(v?.rect) || !isBox(v?.ink)) bad.push(`view ${k}`);
    if (bp.scale !== null && !(bp.scale?.mmPerPx > 0 && Number.isFinite(bp.scale.mmPerPx))) bad.push('scale');
    if (!(bp.opacity >= 0 && bp.opacity <= 1)) bad.push('opacity');
    return bad;
}

/**
 * Where the drawing is: 1 for each pixel that is not the paper. The paper's brightness is the
 * median of the sheet's border; a clear pixel (alpha under half) is paper.
 */
export function inkMask(rgba, w, h, { threshold = 48 } = {}) {
    const lum = i => (rgba[i + 3] < 128 ? -1 : 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
    const border = [];
    const stepX = Math.max(1, Math.floor(w / 200)), stepY = Math.max(1, Math.floor(h / 200));
    for (let x = 0; x < w; x += stepX) { border.push(lum(4 * x), lum(4 * ((h - 1) * w + x))); }
    for (let y = 0; y < h; y += stepY) { border.push(lum(4 * (y * w)), lum(4 * (y * w + w - 1))); }
    const seen = border.filter(v => v >= 0).sort((a, b) => a - b);
    const paper = seen.length ? seen[seen.length >> 1] : 255;
    const mask = new Uint8Array(w * h);
    for (let p = 0, i = 0; p < w * h; p++, i += 4) {
        const v = lum(i);
        mask[p] = v >= 0 && Math.abs(v - paper) > threshold ? 1 : 0;
    }
    return mask;
}

/** The tight box [x, y, w, h] round the drawing inside `rect`, or null where there is none. */
export function inkBox(mask, w, h, rect = [0, 0, w, h]) {
    const x0 = Math.max(0, Math.floor(rect[0])), y0 = Math.max(0, Math.floor(rect[1]));
    const x1 = Math.min(w, Math.ceil(rect[0] + rect[2])), y1 = Math.min(h, Math.ceil(rect[1] + rect[3]));
    let a = Infinity, b = Infinity, c = -1, d = -1;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (mask[y * w + x]) {
        if (x < a) a = x;
        if (x > c) c = x;
        if (y < b) b = y;
        if (y > d) d = y;
    }
    return c < 0 ? null : [a, b, c - a + 1, d - b + 1];
}

/**
 * The separate drawings on a sheet: the sheet is cut along empty bands (rows or columns with no
 * drawing, at least `gap` pixels wide) until no band is left. Boxes are [x, y, w, h], largest first.
 */
export function findBlocks(mask, w, h, { gap = Math.max(6, Math.round(Math.min(w, h) * 0.02)), min = Math.max(8, Math.round(Math.min(w, h) * 0.04)) } = {}) {
    const out = [];
    const cut = (rect, depth) => {
        const box = inkBox(mask, w, h, rect);
        if (!box) return;
        const [x, y, bw, bh] = box;
        if (depth < 12) for (const across of [bw >= bh, bw < bh]) {
            // across: look for empty columns (cut left from right); else empty rows.
            const n = across ? bw : bh, full = new Uint8Array(n);
            for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) if (mask[(y + j) * w + x + i]) full[across ? i : j] = 1;
            let best = null, run = 0;
            for (let i = 0; i < n; i++) {
                if (full[i]) { if (run >= gap && (!best || run > best.run)) best = { at: i - run, run }; run = 0; } else run++;
            }
            if (best) {
                const m = best.at + best.run / 2;
                if (across) { cut([x, y, m, bh], depth + 1); cut([x + m, y, bw - m, bh], depth + 1); }
                else { cut([x, y, bw, m], depth + 1); cut([x, y + m, bw, bh - m], depth + 1); }
                return;
            }
        }
        if (bw >= min && bh >= min) out.push(box);
    };
    cut([0, 0, w, h], 0);
    return out.sort((p, q) => q[2] * q[3] - p[2] * p[3]);
}

/**
 * Which drawing is which view, from the four largest blocks. The two longest are the top and the
 * side view; the others are the front and the rear view (the left one is taken as the front). The
 * side view is the long one whose height agrees with the end views; with no end view, the lower of
 * the two long views. `inferred` names each choice the sizes did not decide.
 */
export function guessViews(blocks) {
    const b = blocks.slice(0, 4).sort((p, q) => q[2] - p[2]);
    const views = {}, inferred = [];
    if (!b.length) return { views, inferred };
    if (b.length === 1) { views.side = b[0]; inferred.push('side'); return { views, inferred }; }
    const [p, q] = b, ends = b.slice(2).sort((m, n) => m[0] - n[0]);
    if (ends.length) {
        const e = ends[0];
        const cost = (side, top) => Math.abs(side[3] - e[3]) + Math.abs(top[3] - e[2]);
        const pSide = cost(p, q) <= cost(q, p);
        views.side = pSide ? p : q;
        views.top = pSide ? q : p;
        views.front = ends[0];
        if (ends[1]) { views.rear = ends[1]; inferred.push('front', 'rear'); }
        else inferred.push('front');
    } else {
        // No end view: the views cannot be told apart by size. The lower one is taken as the side view.
        const pSide = p[3] <= q[3];
        views.side = pSide ? p : q;
        views.top = pSide ? q : p;
        inferred.push('side', 'top');
    }
    return { views, inferred };
}

/** A rectangle with a margin of `by` of its size on each side, kept inside the sheet. */
export function grow(box, by, w, h) {
    const mx = box[2] * by, my = box[3] * by;
    const x = Math.max(0, box[0] - mx), y = Math.max(0, box[1] - my);
    return [x, y, Math.min(w, box[0] + box[2] + mx) - x, Math.min(h, box[1] + box[3] + my) - y].map(v => Math.round(v * 100) / 100);
}

/** mm for each pixel, from two picture points and the real length between them. */
export function scaleFromPoints(from, to, length) {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (!(d > 0)) throw new Error('the two points must be apart');
    if (!(length > 0)) throw new Error('the real length must be more than 0');
    return length / d;
}

/** mm for each pixel, from one size of the drawn object (its length, width or height) in one view. */
export function scaleFromExtent(views, view, extent, length) {
    const side = SHOWS[view]?.[extent];
    if (!views[view]) throw new Error(`the ${view} view is not set`);
    if (!side) throw new Error(`the ${view} view does not show the ${extent}`);
    if (!(length > 0)) throw new Error('the real length must be more than 0');
    return length / views[view].ink[side === 'w' ? 2 : 3];
}

/** The first view (in the order side, top, front, rear) that shows `extent`, or null. */
export const viewShowing = (views, extent) => ['side', 'top', 'front', 'rear'].find(v => views[v] && SHOWS[v][extent]) ?? null;

/**
 * How well the views agree. For each size of the object, its value in each view that shows it (in
 * mm with a scale, else in pixels), the spread between them and the spread as a percentage of the
 * mean. `worst` is the largest percentage; null when no size shows in two views.
 */
export function agreement(views, mmPerPx = null) {
    const k = mmPerPx ?? 1, out = { unit: mmPerPx ? 'mm' : 'px', worst: null };
    const r = v => Math.round(v * 1000) / 1000;
    for (const extent of EXTENTS) {
        const each = {};
        for (const v of VIEWS) if (views[v] && SHOWS[v][extent]) each[v] = r(views[v].ink[SHOWS[v][extent] === 'w' ? 2 : 3] * k);
        const vals = Object.values(each);
        if (!vals.length) continue;
        const mean = vals.reduce((a, c) => a + c, 0) / vals.length, spread = Math.max(...vals) - Math.min(...vals);
        out[extent] = { ...each, mean: r(mean), spread: r(spread), percent: vals.length > 1 ? r(spread / mean * 100) : null };
        if (vals.length > 1) out.worst = Math.max(out.worst ?? 0, out[extent].percent);
    }
    return out;
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The quaternion [x, y, z, w] of the rotation whose columns are the axes x, y, z. */
export function quaternionOf(x, y, z) {
    const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
    const t = m00 + m11 + m22;
    let q;
    if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
    else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
    else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
    else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
    return q.map(v => Math.round(v * 1e9) / 1e9 + 0);
}

/** The sheet pixel of a view that stands on the model origin. */
function footOf(view, v) {
    const [x, y, w, h] = v.ink;
    return FRAMES[view].foot === 'middle' ? [x + w / 2, y + h / 2] : [x + w / 2, y + h];
}

/** A sheet pixel of one view as a model point on that view's plane. */
export function toModel(bp, view, [px, py]) {
    const v = bp.views[view], k = bp.scale?.mmPerPx;
    if (!v) throw new Error(`the ${view} view is not set`);
    if (!(k > 0)) throw new Error('the scale is not set');
    const f = FRAMES[view], [fx, fy] = footOf(view, v);
    const a = (px - fx) * k, b = (fy - py) * k;
    return [0, 1, 2].map(i => f.right[i] * a + f.up[i] * b);
}

/** A model point as the sheet pixel of one view (the point is projected on the view's plane). */
export function toSheet(bp, view, p) {
    const v = bp.views[view], k = bp.scale?.mmPerPx;
    if (!v) throw new Error(`the ${view} view is not set`);
    if (!(k > 0)) throw new Error('the scale is not set');
    const f = FRAMES[view], [fx, fy] = footOf(view, v);
    const dot = a => a[0] * p[0] + a[1] * p[1] + a[2] * p[2];
    return [fx + dot(f.right) / k, fy - dot(f.up) / k];
}

/**
 * Where each view stands as a reference image: its crop of the sheet (`rect`), its width in mm,
 * its aspect (height over width), the model point of its middle and its quaternion (an image lies
 * in its plane with its right along the plane's x and its up along the plane's -z, as images.js).
 */
export function placements(bp) {
    if (!(bp.scale?.mmPerPx > 0)) throw new Error('the scale is not set');
    const out = [];
    for (const view of VIEWS) {
        const v = bp.views[view];
        if (!v) continue;
        const f = FRAMES[view], [x, y, w, h] = v.rect;
        out.push({
            view, rect: [x, y, w, h], width: w * bp.scale.mmPerPx, aspect: h / w,
            origin: toModel(bp, view, [x + w / 2, y + h / 2]).map(c => Math.round(c * 1e6) / 1e6 + 0),
            quaternion: quaternionOf(f.right, cross(f.right, f.up), f.up.map(c => 0 - c)),
        });
    }
    if (!out.length) throw new Error('no view is set');
    return out;
}

/** The state an AI model or the panel reads: sheet size, views, scale, sizes and agreement. */
export function report(bp) {
    const k = bp.scale?.mmPerPx ?? null;
    return {
        sheet: bp.sheet ? { name: bp.sheet.name, width: bp.sheet.width, height: bp.sheet.height } : null,
        views: Object.fromEntries(VIEWS.filter(v => bp.views[v]).map(v => [v, { rect: bp.views[v].rect, drawing: bp.views[v].ink }])),
        scale: k ? { mm_per_pixel: Math.round(k * 1e6) / 1e6 } : null,
        agreement: agreement(bp.views, k),
        placed: VIEWS.filter(v => bp.images?.[v] != null),
    };
}

// --- tracing (stage 2) --------------------------------------------------------

/** A view's plane as a drawn curve has it: origin, x axis and normal (the curve's y is the view's up). */
export function planeOf(view) {
    const f = FRAMES[view];
    if (!f) throw new Error(`there is no view ${view}; the views are ${VIEWS.join(', ')}`);
    return { origin: [0, 0, 0], x: [...f.right], normal: cross(f.right, f.up).map(c => c + 0) };
}

/** A sheet pixel of one view as [right, up] in mm on that view's plane. */
export function toPlane(bp, view, [px, py]) {
    const v = bp.views[view], k = bp.scale?.mmPerPx;
    if (!v) throw new Error(`the ${view} view is not set`);
    if (!(k > 0)) throw new Error('the scale is not set');
    const [fx, fy] = footOf(view, v);
    return [(px - fx) * k, (fy - py) * k];
}

/**
 * The drawing's line near a rough path (trace_assist). The path is walked in steps; each step goes
 * to the nearest drawing pixel inside `radius`, then to the middle of the line's thickness there.
 * Steps with no drawing near them are left out. The points are then thinned (a point stays only
 * where the line bends more than `tolerance`). All in mask pixels.
 * Returns { points, found (the part of the steps that met the drawing, 0 to 1), shift (the largest move) }.
 */
export function snapPath(mask, w, h, path, { radius = 12, step = Math.max(2, radius / 3), tolerance = 0.75, most = 60 } = {}) {
    if (!Array.isArray(path) || path.length < 2) throw new Error('the path needs 2 points or more');
    const r = Math.ceil(radius), walk = [];
    for (let i = 0; i < path.length - 1; i++) {
        const a = path[i], b = path[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
        for (let j = i ? 1 : 0; j <= n; j++) walk.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
    }
    const ink = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
    const out = [];
    let hits = 0, shift = 0;
    for (const [qx, qy] of walk) {
        const cx = Math.round(qx), cy = Math.round(qy);
        let best = null, bd = radius * radius + 1e-9;
        for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
            if (!ink(x, y)) continue;
            const d = (x - qx) ** 2 + (y - qy) ** 2;
            if (d < bd) { bd = d; best = [x, y]; }
        }
        if (!best) continue;
        // The middle of the line's thickness: the mean of the drawing pixels next to the nearest one.
        let sx = 0, sy = 0, n = 0;
        for (let y = best[1] - 2; y <= best[1] + 2; y++) for (let x = best[0] - 2; x <= best[0] + 2; x++) if (ink(x, y)) { sx += x; sy += y; n++; }
        const p = [sx / n, sy / n], last = out[out.length - 1];
        hits++;
        shift = Math.max(shift, Math.hypot(p[0] - qx, p[1] - qy));
        if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= 1) out.push(p);
    }
    let points = out, tol = tolerance;
    for (let i = 0; i < 12; i++) { points = thin(out, tol); if (points.length <= most) break; tol *= 1.5; }
    return { points: points.map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]), found: walk.length ? Math.round(hits / walk.length * 1000) / 1000 : 0, shift: Math.round(shift * 100) / 100 };
}

/** A polyline with the points left out that lie within `tol` of the line between their neighbours (Douglas-Peucker). */
export function thin(pts, tol) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]];
    keep[0] = keep[pts.length - 1] = 1;
    while (stack.length) {
        const [a, b] = stack.pop(), [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, l = Math.hypot(dx, dy);
        let far = -1, fd = tol;
        for (let i = a + 1; i < b; i++) {
            const d = l > 1e-12 ? Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / l : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
            if (d > fd) { fd = d; far = i; }
        }
        if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
    }
    return pts.filter((_, i) => keep[i]);
}

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** `n` points spaced evenly along a 3D polyline. */
function evenly(poly, n) {
    const acc = [0];
    for (let i = 1; i < poly.length; i++) acc.push(acc[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1], poly[i][2] - poly[i - 1][2]));
    const total = acc[acc.length - 1], out = [];
    let j = 1;
    for (let i = 0; i < n; i++) {
        const t = total * i / (n - 1);
        while (j < poly.length - 1 && acc[j] < t) j++;
        const span = acc[j] - acc[j - 1], u = span > 1e-12 ? (t - acc[j - 1]) / span : 0;
        out.push([0, 1, 2].map(c => poly[j - 1][c] + (poly[j][c] - poly[j - 1][c]) * u));
    }
    return out;
}

/**
 * One 3D curve from the same line drawn in two views (curve_from_views). `a` and `b` are polylines
 * in model coordinates, each flat on a plane with the unit normal `na` or `nb`; the planes must
 * not be parallel. The planes share one direction s = na × nb. Each point of the result takes its
 * place along s and off b's plane from the one curve, and its distance off a's plane from the other
 * curve at the same s. Where one curve doubles back along s, the other one is the table that is read;
 * where both double back, the curves are matched by their length. Returns `n` model points.
 */
export function combineViews(a, na, b, nb, n = 16) {
    const s = cross(na, nb), sl = Math.hypot(...s);
    if (sl < 0.2) throw new Error('the two curves are in the same view; trace the line in two different views');
    const sh = s.map(c => c / sl);
    if (a.length < 2 || b.length < 2) throw new Error('each curve needs 2 points or more');
    const mono = p => { let up = 0, down = 0; for (let i = 1; i < p.length; i++) { const d = dot3(p[i], sh) - dot3(p[i - 1], sh); if (d > 1e-6) up++; else if (d < -1e-6) down++; } return up === 0 || down === 0; };
    // A point from its three parts: along s, along nb (read from the curve on a's plane) and along na (from b's).
    // With planes at right angles, a's own plane holds s and nb, and b's plane holds s and na.
    const build = (along, offB, offA) => [0, 1, 2].map(c => sh[c] * along + nb[c] * offB + na[c] * offA);
    const lookup = (table, key) => {   // the table curve's point at `key` along s (ends held)
        const first = dot3(table[0], sh), lastS = dot3(table[table.length - 1], sh), fwd = lastS >= first;
        if (fwd ? key <= first : key >= first) return table[0];
        for (let i = 1; i < table.length; i++) {
            const s0 = dot3(table[i - 1], sh), s1 = dot3(table[i], sh);
            if (fwd ? key <= s1 : key >= s1) { const u = Math.abs(s1 - s0) > 1e-12 ? (key - s0) / (s1 - s0) : 0; return [0, 1, 2].map(c => table[i - 1][c] + (table[i][c] - table[i - 1][c]) * u); }
        }
        return table[table.length - 1];
    };
    const ma = mono(a), mb = mono(b);
    if (mb) return evenly(a, n).map(p => build(dot3(p, sh), dot3(p, nb), dot3(lookup(b, dot3(p, sh)), na)));
    if (ma) return evenly(b, n).map(p => build(dot3(p, sh), dot3(lookup(a, dot3(p, sh)), nb), dot3(p, na)));
    // Both double back: match by length, with b turned to start at the same end as a.
    const flip = Math.abs(dot3(a[0], sh) - dot3(b[0], sh)) > Math.abs(dot3(a[0], sh) - dot3(b[b.length - 1], sh));
    const pa = evenly(a, n), pb = evenly(flip ? b.slice().reverse() : b, n);
    return pa.map((p, i) => build((dot3(p, sh) + dot3(pb[i], sh)) / 2, dot3(p, nb), dot3(pb[i], na)));
}

// --- checking (stage 3) -------------------------------------------------------

/**
 * For each pixel, the distance in pixels to the nearest pixel that is 1 in `mask` (exact, by the
 * two-pass lower-envelope method). Infinity everywhere when the mask is empty.
 */
export function distanceMap(mask, w, h) {
    const INF = 1e20, d = new Float64Array(w * h), n = Math.max(w, h);
    const f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1), out = new Float64Array(n);
    const pass = len => {
        let k = 0;
        v[0] = 0; z[0] = -INF; z[1] = INF;
        for (let q = 1; q < len; q++) {
            let s;
            do { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0);
            k++;
            v[k] = q; z[k] = s; z[k + 1] = INF;
        }
        k = 0;
        for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; const p = v[k]; out[q] = (q - p) * (q - p) + f[p]; }
    };
    for (let i = 0; i < w * h; i++) d[i] = mask[i] ? 0 : INF;
    for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = d[y * w + x]; pass(h); for (let y = 0; y < h; y++) d[y * w + x] = out[y]; }
    for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = d[y * w + x]; pass(w); for (let x = 0; x < w; x++) d[y * w + x] = out[x]; }
    const r = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) r[i] = d[i] >= INF ? Infinity : Math.sqrt(d[i]);
    return r;
}

/**
 * The outline of what is drawn inside `rect`: the pixels of `mask` that touch the empty space
 * reached from the rectangle's border (so lines inside the object, such as windows, are left out).
 * Returns a mask of the sheet's size.
 */
export function outerEdge(mask, w, h, rect = [0, 0, w, h]) {
    const x0 = Math.max(0, Math.floor(rect[0])), y0 = Math.max(0, Math.floor(rect[1]));
    const x1 = Math.min(w, Math.ceil(rect[0] + rect[2])), y1 = Math.min(h, Math.ceil(rect[1] + rect[3]));
    const out = new Uint8Array(w * h), seen = new Uint8Array(w * h), stack = [];
    const push = (x, y) => {
        if (x < x0 || y < y0 || x >= x1 || y >= y1) return;
        const i = y * w + x;
        if (seen[i]) return;
        seen[i] = 1;
        if (mask[i]) out[i] = 1; else stack.push(i);
    };
    for (let x = x0; x < x1; x++) { push(x, y0); push(x, y1 - 1); }
    for (let y = y0; y < y1; y++) { push(x0, y); push(x1 - 1, y); }
    while (stack.length) { const i = stack.pop(), x = i % w, y = (i - x) / w; push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1); }
    return out;
}

/** The edge of a filled shape: its pixels with an empty pixel (or the picture's border) beside them. */
export function edgeOf(mask, w, h) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (mask[i] && (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w])) out[i] = 1;
    }
    return out;
}

/**
 * How far the pixels of `from` (a mask, or a list of [x, y] points) are from the nearest pixel of
 * the mask that `dist` (its distanceMap) was made from, in pixels: the largest, the mean, where the
 * largest is, how many were measured and the part within `tolerance`. null when there is nothing to measure.
 */
export function deviation(from, dist, w, h, tolerance = 2) {
    let n = 0, sum = 0, worst = -1, at = null, inside = 0;
    const take = (x, y, d) => { if (!Number.isFinite(d)) return; n++; sum += d; if (d <= tolerance) inside++; if (d > worst) { worst = d; at = [x, y]; } };
    if (Array.isArray(from)) {
        // A point is between pixel middles (a pixel's middle is at its number + 0.5): read the map between them.
        const cl = (v, hi) => Math.min(hi, Math.max(0, v));
        for (const [x, y] of from) {
            if (x < 0 || y < 0 || x > w || y > h) continue;
            const fx = cl(x - 0.5, w - 1), fy = cl(y - 0.5, h - 1), i = Math.min(w - 2, Math.floor(fx)), j = Math.min(h - 2, Math.floor(fy)), u = fx - i, v = fy - j;
            if (w < 2 || h < 2) { take(x, y, dist[cl(Math.floor(y), h - 1) * w + cl(Math.floor(x), w - 1)]); continue; }
            take(x, y, (dist[j * w + i] * (1 - u) + dist[j * w + i + 1] * u) * (1 - v) + (dist[(j + 1) * w + i] * (1 - u) + dist[(j + 1) * w + i + 1] * u) * v);
        }
    } else for (let i = 0; i < w * h; i++) if (from[i]) take(i % w, (i - i % w) / w, dist[i]);
    return n ? { largest: worst, mean: sum / n, at, count: n, within: inside / n } : null;
}
