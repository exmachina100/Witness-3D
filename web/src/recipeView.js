// Recipe view: the live links (links.js) drawn as a small read-only node graph. Objects (bodies,
// curves) and recipes (Loft, Bridge, Match Face...) alternate in columns from left to right: an
// object no link makes stands in column 0, a recipe stands one column right of its furthest
// input, and its result one column right of the recipe. Beyond Plasticity (it has no history
// graph); the idea comes from Rhino's Grasshopper, kept to a picture of what follows what.

import { keyOf } from './links.js';

export const NODE_W = 150, NODE_H = 26, COL_GAP = 46, ROW_GAP = 14, PAD = 12;

/**
 * Columns and rows for `links` (LinkGraph.links). `nameOf(key)` names an object, `kindName(kind)` a
 * recipe; `exists` as in keyOf. Returns { objects: [{ key, name, col, row, made }], recipes: [{ id,
 * kind, name, ins: [key], out, col, row, options }], cols, rows }.
 */
export function recipeLayout(links, { nameOf = k => k, kindName = k => k.toUpperCase(), exists = () => true } = {}) {
    const made = new Map();                       // object key -> link making it
    for (const l of links) made.set(keyOf(l.out, exists), l);
    const depth = new Map(), seen = new Set();
    const depthOf = key => {
        if (depth.has(key)) return depth.get(key);
        const l = made.get(key);
        if (!l || seen.has(key)) { depth.set(key, 0); return 0; }
        seen.add(key);
        const d = 1 + Math.max(0, ...l.ins.map(r => depthOf(keyOf(r, exists))));
        depth.set(key, d);
        return d;
    };
    const objects = new Map(), recipes = [];
    const object = key => {
        if (!objects.has(key)) objects.set(key, { key, name: nameOf(key), col: 2 * depthOf(key), row: 0, made: made.has(key) });
        return objects.get(key);
    };
    for (const l of links) {
        const ins = l.ins.map(r => object(keyOf(r, exists)).key);
        const out = object(keyOf(l.out, exists));
        recipes.push({ id: l.id, kind: l.kind, name: kindName(l.kind), ins, out: out.key, col: out.col - 1, row: 0, options: l.options ?? {} });
    }
    // Rows: down each column in the order met, recipes kept beside their result where they can be.
    const byCol = new Map();
    const put = n => { if (!byCol.has(n.col)) byCol.set(n.col, []); byCol.get(n.col).push(n); };
    for (const o of objects.values()) if (!o.made) put(o);
    for (const r of [...recipes].sort((a, b) => a.col - b.col)) { put(r); put(objects.get(r.out)); }
    for (const list of byCol.values()) list.forEach((n, i) => { n.row = i; });
    const cols = Math.max(0, ...[...byCol.keys()].map(c => c + 1));
    const rows = Math.max(0, ...[...byCol.values()].map(l => l.length));
    return { objects: [...objects.values()], recipes, cols, rows };
}

const at = n => ({ x: PAD + n.col * (NODE_W + COL_GAP), y: PAD + n.row * (NODE_H + ROW_GAP) });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clip = (s, n = 19) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** SVG text of `layout` (recipeLayout). Nodes carry data-key (objects) or data-link (recipes). */
export function recipeSvg(layout) {
    const w = PAD * 2 + Math.max(1, layout.cols) * NODE_W + Math.max(0, layout.cols - 1) * COL_GAP;
    const h = PAD * 2 + Math.max(1, layout.rows) * NODE_H + Math.max(0, layout.rows - 1) * ROW_GAP;
    const obj = new Map(layout.objects.map(o => [o.key, o]));
    const wire = (a, b) => {
        const p = at(a), q = at(b), x0 = p.x + NODE_W, y0 = p.y + NODE_H / 2, x1 = q.x, y1 = q.y + NODE_H / 2, m = (x0 + x1) / 2;
        return `<path class="rv-wire" d="M${x0} ${y0} C${m} ${y0} ${m} ${y1} ${x1} ${y1}"/>`;
    };
    const parts = [];
    for (const r of layout.recipes) {
        for (const k of r.ins) parts.push(wire(obj.get(k), r));
        parts.push(wire(r, obj.get(r.out)));
    }
    for (const o of layout.objects) {
        const p = at(o);
        parts.push(`<g class="rv-node rv-object${o.made ? ' made' : ''}" data-key="${esc(o.key)}" tabindex="0" role="button" aria-label="${esc(o.name)}"><title>${esc(o.name)}${o.made ? ' · made by a live recipe' : ' · input'}</title><rect x="${p.x}" y="${p.y}" width="${NODE_W}" height="${NODE_H}" rx="3"/><text x="${p.x + 10}" y="${p.y + 17}">${esc(clip(o.name))}</text></g>`);
    }
    for (const r of layout.recipes) {
        const p = at(r), g = r.options.continuity;
        parts.push(`<g class="rv-node rv-recipe" data-link="${r.id}" tabindex="0" role="button" aria-label="${esc(r.name)} recipe"><title>${esc(r.name)}: follows ${r.ins.length} input${r.ins.length === 1 ? '' : 's'}; click for options</title><rect x="${p.x}" y="${p.y}" width="${NODE_W}" height="${NODE_H}" rx="13"/><text x="${p.x + 12}" y="${p.y + 17}">${esc(clip(r.name, g ? 13 : 19))}</text>${g ? `<text class="rv-g" x="${p.x + NODE_W - 12}" y="${p.y + 17}" text-anchor="end">${esc(Array.isArray(g) ? g.join('·') : g)}</text>` : ''}</g>`);
    }
    return `<svg class="rv-svg" xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${parts.join('')}</svg>`;
}
