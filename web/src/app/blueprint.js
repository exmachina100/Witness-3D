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
