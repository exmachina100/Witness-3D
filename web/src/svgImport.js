// SVG import (Plasticity's Import table lists SVG): the shapes of an SVG drawing as curves on the
// XY plane, in millimetres. Pure text in, curve shapes out (as dxf.js gives them), so it runs in
// both builds and in tests. Read: path (every command, absolute and relative), line, polyline,
// polygon, rect, circle, ellipse, and the transform of each shape and of the groups round it.
// Left out, counted in `skipped`: text, images, use/symbol, clip paths, styles (fill, stroke).

// The plane DXF import draws on too (the model is y-up).
const XY = { origin: [0, 0, 0], x: [1, 0, 0], normal: [0, 1, 0] };
const PX = 25.4 / 96;   // CSS pixels to millimetres
const UNIT = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: PX, '': PX };

const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const numbers = s => (String(s ?? '').match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;

/** An SVG transform attribute as one matrix [a, b, c, d, e, f]. */
export function readTransform(text) {
    let m = [1, 0, 0, 1, 0, 0];
    for (const [, name, args] of String(text ?? '').matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
        const v = numbers(args);
        let t = null;
        if (name === 'matrix' && v.length === 6) t = v;
        else if (name === 'translate') t = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0];
        else if (name === 'scale') t = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0];
        else if (name === 'rotate') {
            const a = (v[0] ?? 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
            t = mul(mul([1, 0, 0, 1, cx, cy], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
        } else if (name === 'skewX') t = [1, 0, Math.tan((v[0] ?? 0) * Math.PI / 180), 1, 0, 0];
        else if (name === 'skewY') t = [1, Math.tan((v[0] ?? 0) * Math.PI / 180), 0, 1, 0, 0];
        if (t) m = mul(m, t);
    }
    return m;
}

/** An elliptical arc (SVG's endpoint form) as cubic Beziers: [[c1, c2, end], ...]. */
function arcToCubics(p0, rx, ry, rot, large, sweep, p1) {
    if (near(p0, p1)) return [];
    rx = Math.abs(rx); ry = Math.abs(ry);
    if (rx < 1e-12 || ry < 1e-12) return [[p0, p1, p1]];
    const phi = rot * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi);
    const dx = (p0[0] - p1[0]) / 2, dy = (p0[1] - p1[1]) / 2;
    const x1 = c * dx + s * dy, y1 = -s * dx + c * dy;
    const lam = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    const num = Math.max(0, rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1), den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
    const k = (large !== sweep ? 1 : -1) * Math.sqrt(den ? num / den : 0);
    const cxp = k * rx * y1 / ry, cyp = -k * ry * x1 / rx;
    const cx = c * cxp - s * cyp + (p0[0] + p1[0]) / 2, cy = s * cxp + c * cyp + (p0[1] + p1[1]) / 2;
    const ang = (ux, uy) => Math.atan2(uy, ux);
    const t0 = ang((x1 - cxp) / rx, (y1 - cyp) / ry);
    let dt = ang((-x1 - cxp) / rx, (-y1 - cyp) / ry) - t0;
    if (sweep && dt < 0) dt += 2 * Math.PI;
    if (!sweep && dt > 0) dt -= 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9)), step = dt / n, h = 4 / 3 * Math.tan(step / 4);
    const at = t => [cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s, cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c];
    const d = t => [-rx * Math.sin(t) * c - ry * Math.cos(t) * s, -rx * Math.sin(t) * s + ry * Math.cos(t) * c];
    const out = [];
    for (let i = 0; i < n; i++) {
        const a = t0 + i * step, b = a + step, pa = at(a), pb = i === n - 1 ? p1 : at(b), da = d(a), db = d(b);
        out.push([[pa[0] + h * da[0], pa[1] + h * da[1]], [pb[0] - h * db[0], pb[1] - h * db[1]], pb]);
    }
    return out;
}

/** A path's `d` as subpaths: [{ start, segs: [{ line: p } | { cubic: [c1, c2, p] }], closed }]. */
export function readPath(d) {
    const tokens = String(d ?? '').match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
    const subs = [];
    let i = 0, cmd = '', cur = [0, 0], start = [0, 0], sub = null, lastC = null, lastQ = null;
    const num = () => Number(tokens[i++]);
    const more = () => i < tokens.length && !/[A-Za-z]/.test(tokens[i]);
    const open = p => { sub = { start: p, segs: [], closed: false }; subs.push(sub); start = p; };
    const need = () => { if (!sub) open(cur); };
    while (i < tokens.length) {
        if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++];
        else if (!cmd) { i++; continue; }
        const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
        const pt = () => { const x = num(), y = num(); return rel ? [cur[0] + x, cur[1] + y] : [x, y]; };
        if (C === 'Z') { if (sub) { sub.closed = true; cur = start; sub = null; } lastC = lastQ = null; cmd = ''; continue; }
        if (!more()) { cmd = ''; continue; }
        if (C === 'M') { cur = pt(); open(cur); cmd = rel ? 'l' : 'L'; lastC = lastQ = null; continue; }
        need();
        if (C === 'L') { cur = pt(); sub.segs.push({ line: cur }); lastC = lastQ = null; }
        else if (C === 'H') { const x = num(); cur = [rel ? cur[0] + x : x, cur[1]]; sub.segs.push({ line: cur }); lastC = lastQ = null; }
        else if (C === 'V') { const y = num(); cur = [cur[0], rel ? cur[1] + y : y]; sub.segs.push({ line: cur }); lastC = lastQ = null; }
        else if (C === 'C' || C === 'S') {
            const c1 = C === 'C' ? pt() : lastC ? [2 * cur[0] - lastC[0], 2 * cur[1] - lastC[1]] : cur;
            const c2 = pt(), p = pt();
            sub.segs.push({ cubic: [c1, c2, p] }); lastC = c2; lastQ = null; cur = p;
        } else if (C === 'Q' || C === 'T') {
            const q = C === 'Q' ? pt() : lastQ ? [2 * cur[0] - lastQ[0], 2 * cur[1] - lastQ[1]] : cur;
            const p = pt();
            sub.segs.push({ cubic: [[cur[0] + 2 / 3 * (q[0] - cur[0]), cur[1] + 2 / 3 * (q[1] - cur[1])], [p[0] + 2 / 3 * (q[0] - p[0]), p[1] + 2 / 3 * (q[1] - p[1])], p] });
            lastQ = q; lastC = null; cur = p;
        } else if (C === 'A') {
            const rx = num(), ry = num(), rot = num(), large = num() !== 0, sweep = num() !== 0, p = pt();
            for (const cubic of arcToCubics(cur, rx, ry, rot, large, sweep, p)) sub.segs.push({ cubic });
            lastC = lastQ = null; cur = p;
        } else i++;
    }
    return subs.filter(s => s.segs.length);
}

/** One subpath, placed by `place` (a point to a point), as a curve shape: a polyline when all straight, else one cubic spline. */
function subpathCurve(s, place) {
    const P = p => place(p);
    if (s.segs.every(g => g.line)) {
        const pts = [s.start, ...s.segs.map(g => g.line)].map(P);
        const closed = s.closed || (pts.length > 3 && near(pts[0], pts.at(-1)));
        if (pts.length > 1 && near(pts[0], pts.at(-1))) pts.pop();
        return pts.length < 2 ? null : { kind: 'polyline', points: pts, closed: closed && pts.length >= 3 };
    }
    // Every piece as a cubic Bezier, the pieces one spline with full knots between them.
    const beziers = [];
    let cur = s.start;
    const line = to => { beziers.push([cur, [cur[0] + (to[0] - cur[0]) / 3, cur[1] + (to[1] - cur[1]) / 3], [cur[0] + 2 * (to[0] - cur[0]) / 3, cur[1] + 2 * (to[1] - cur[1]) / 3], to]); cur = to; };
    for (const g of s.segs) { if (g.line) { if (!near(cur, g.line)) line(g.line); } else { beziers.push([cur, ...g.cubic]); cur = g.cubic[2]; } }
    if (s.closed && !near(cur, s.start)) line(s.start);
    const poles = [P(beziers[0][0])], knots = [0, 0, 0, 0];
    beziers.forEach((b, k) => { poles.push(P(b[1]), P(b[2]), P(b[3])); knots.push(k + 1, k + 1, k + 1); });
    knots.push(beziers.length);
    return { kind: 'nurbs', degree: 3, poles: poles.map(p => [p[0], p[1], 0]), weights: poles.map(() => 1), knots };
}

const attrs = text => Object.fromEntries([...text.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(m => [m[1], m[2] ?? m[3]]));
const length = (text, fallback = 0) => { const m = String(text ?? '').trim().match(/^([-+]?[\d.]+(?:e[-+]?\d+)?)\s*([a-z%]*)$/i); return m && m[2] !== '%' ? { value: Number(m[1]), unit: m[2].toLowerCase() } : { value: fallback, unit: '' }; };

/**
 * The curves of SVG `text`: { curves, skipped: { tag: count }, units }. One user unit is one CSS
 * pixel (25.4 / 96 mm) unless the root gives a size in real units with a viewBox. Y points up here,
 * so the drawing is turned over to read the right way.
 */
export function readSvg(text) {
    const src = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
    if (!/<svg[\s>]/i.test(src)) throw new Error('that file is not an SVG drawing');
    const curves = [], skipped = {};
    const skip = t => { skipped[t] = (skipped[t] ?? 0) + 1; };
    let scale = [PX, PX], height = 0, units = 'px', rootSeen = false;
    const stack = [[1, 0, 0, 1, 0, 0]];
    let hidden = 0;   // depth inside defs, clipPath, symbol, mask, pattern, marker
    const HIDDEN = new Set(['defs', 'clippath', 'symbol', 'mask', 'pattern', 'marker']);
    const emit = (subs, m) => {
        const place = p => { const [x, y] = apply(m, p); return [x * scale[0], (height - y) * scale[1]]; };
        for (const s of subs) { const c = subpathCurve(s, place); if (c && [...(c.points ?? c.poles)].flat().every(Number.isFinite)) curves.push({ ...XY, ...c }); else skip('DAMAGED SHAPE'); }
    };
    for (const [, close, name, body, self] of src.matchAll(/<(\/?)([A-Za-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g)) {
        const tag = name.toLowerCase().replace(/^svg:/, '');
        if (close) { if (HIDDEN.has(tag)) hidden = Math.max(0, hidden - 1); else if (tag === 'g' || tag === 'svg' || tag === 'a') stack.length > 1 && stack.pop(); continue; }
        const a = attrs(body), m = mul(stack.at(-1), readTransform(a.transform));
        if (HIDDEN.has(tag)) { if (!self) hidden++; continue; }
        if (hidden) continue;
        if (tag === 'svg' && !rootSeen) {
            rootSeen = true;
            const vb = numbers(a.viewBox), w = length(a.width), h = length(a.height);
            if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
                const sx = w.value > 0 ? w.value * (UNIT[w.unit] ?? PX) / vb[2] : PX, sy = h.value > 0 ? h.value * (UNIT[h.unit] ?? PX) / vb[3] : sx;
                scale = [sx, sy]; height = vb[3];
                stack[0] = [1, 0, 0, 1, -vb[0], -vb[1]];
                if (w.value > 0 && w.unit && w.unit !== 'px') units = w.unit;
            } else if (h.value > 0) { height = h.value; if (h.unit && UNIT[h.unit]) { scale = [UNIT[w.unit] ?? UNIT[h.unit], UNIT[h.unit]]; units = h.unit; } }
            if (!self) stack.push(stack[0]);
            continue;
        }
        if (tag === 'g' || tag === 'svg' || tag === 'a') { if (!self) stack.push(m); continue; }
        const n = k => Number(a[k] ?? 0) || 0;
        if (tag === 'path') emit(readPath(a.d), m);
        else if (tag === 'line') emit([{ start: [n('x1'), n('y1')], segs: [{ line: [n('x2'), n('y2')] }], closed: false }], m);
        else if (tag === 'polyline' || tag === 'polygon') {
            const v = numbers(a.points), pts = [];
            for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k], v[k + 1]]);
            if (pts.length > 1) emit([{ start: pts[0], segs: pts.slice(1).map(p => ({ line: p })), closed: tag === 'polygon' }], m);
        } else if (tag === 'rect') {
            const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')];
            if (w > 0 && h > 0) {
                let rx = a.rx !== undefined ? n('rx') : a.ry !== undefined ? n('ry') : 0, ry = a.ry !== undefined ? n('ry') : rx;
                rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
                emit(readPath(rx > 0 && ry > 0
                    ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
                    : `M${x} ${y}H${x + w}V${y + h}H${x}Z`), m);
            }
        } else if (tag === 'circle' || tag === 'ellipse') {
            const cx = n('cx'), cy = n('cy'), rx = tag === 'circle' ? n('r') : n('rx'), ry = tag === 'circle' ? n('r') : n('ry');
            if (rx > 0 && ry > 0) emit(readPath(`M${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}Z`), m);
        } else if (['text', 'image', 'use', 'foreignobject'].includes(tag)) skip(tag.toUpperCase());
    }
    return { curves, skipped, units };
}
