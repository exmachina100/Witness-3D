// Drawing sheets (beyond Plasticity; Rhino's Make2D + Layout in one step): the model's Front, Top,
// Right and Iso views laid out on a paper sheet at a standard scale, with overall dimensions and a
// title block, written as SVG, DXF or PDF. Pure: the app gives each view's hidden-line result
// (lines in the view's own x, y in mm, as drawingExport.js) and gets text back.
//
// A page is { width, height, lines: [{ points: [x, y, ...] (mm, y up), style }], texts: [{ x, y,
// text, size, anchor }] } with styles visible, hidden, curves, thin and border.

import { extent } from './drawingExport.js';

export const SHEETS = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], LETTER: [279.4, 215.9], TABLOID: [431.8, 279.4] };
/** Standard scales, as model mm per paper mm inverted: 2 means 2:1, 0.5 means 1:2. */
export const SCALES = [10, 5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50, 1 / 100, 1 / 200, 1 / 500, 1 / 1000];
export const scaleText = s => s >= 1 ? `${+s.toFixed(3)}:1` : `1:${+(1 / s).toFixed(3)}`;

/**
 * The four views in model coordinates (y up; user z = model y, user y = model -z). Each is
 * { toward, x } as drawingExport's view wants (origin added by the app: the model's centre).
 */
export const SHEET_VIEWS = {
  front: { label: 'FRONT', toward: [0, 0, 1], x: [1, 0, 0] },
  top: { label: 'TOP', toward: [0, 1, 0], x: [1, 0, 0] },
  right: { label: 'RIGHT', toward: [1, 0, 0], x: [0, 0, -1] },
  iso: { label: 'ISO', toward: [1, 1, 1], x: [1, 0, -1] },
};

const box = lines => extent(lines.filter(l => l.points.length >= 4)) ?? [0, 0, 0, 0];

/** The largest standard scale at which every view fits its cell (or the smallest scale if none does). */
export function fitScale(views, cell) {
  const sizes = Object.values(views).map(box).map(b => [b[2] - b[0], b[3] - b[1]]);
  for (const s of SCALES) if (sizes.every(([w, h]) => w * s <= cell[0] && h * s <= cell[1])) return s;
  return SCALES.at(-1);
}

/**
 * Lay out a sheet. `views` = { front, top, right, iso } each a list of lines (view mm). Options:
 * sheet (key of SHEETS), scale (number or 'auto'), projection 'third' | 'first', title, units,
 * date, hidden (show hidden lines), dims (overall dimensions).
 */
export function layoutSheet(views, { sheet = 'A3', scale = 'auto', projection = 'third', title = 'WITNESS 3D', units = 'mm', date = '', hidden = true, dims = true } = {}) {
  const [W, H] = SHEETS[sheet] ?? SHEETS.A3;
  const margin = 10, tbH = 24;
  const inner = [margin, margin + tbH, W - margin, H - margin];
  const page = { width: W, height: H, lines: [], texts: [] };
  const rect = (x0, y0, x1, y1, style) => page.lines.push({ points: [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0], style });
  rect(margin, margin, W - margin, H - margin, 'border');
  // Two by two cells: Front bottom-left, Top above it (third angle) or below (first), Right beside Front.
  const cw = (inner[2] - inner[0]) / 2, ch = (inner[3] - inner[1]) / 2;
  const pad = 14;   // room for the dimensions and the view's name
  const cell = [cw - 2 * pad, ch - 2 * pad];
  const s = scale === 'auto' ? fitScale(views, cell) : Number(scale) || 1;
  const third = projection !== 'first';
  // Third angle: Front bottom-left, Top above it, Right to its right, Iso top-right.
  // First angle: Front top-right, Top under it, Right (seen from the right) to its left, Iso bottom-left.
  const col = i => inner[0] + cw * (i + 0.5), row = j => inner[1] + ch * (j + 0.5);
  const centres = third
    ? { front: [col(0), row(0)], top: [col(0), row(1)], right: [col(1), row(0)], iso: [col(1), row(1)] }
    : { front: [col(1), row(1)], top: [col(1), row(0)], right: [col(0), row(1)], iso: [col(0), row(0)] };
  // Front, Top and Right share their scale and line up: the views' centres are the model centre.
  const fb = box(views.front ?? []), tb = box(views.top ?? []), rb = box(views.right ?? []);
  const place = (name, lines, b) => {
    const [cx, cy] = centres[name];
    const ox = name === 'iso' ? (b[0] + b[2]) / 2 : name === 'right' ? (b[0] + b[2]) / 2 : (fb[0] + fb[2]) / 2;
    const oy = name === 'iso' ? (b[1] + b[3]) / 2 : name === 'top' ? (b[1] + b[3]) / 2 : (fb[1] + fb[3]) / 2;
    const P = (x, y) => [cx + (x - ox) * s, cy + (y - oy) * s];
    for (const l of lines) {
      if (l.points.length < 4 || (l.hidden && (!hidden || name === 'iso'))) continue;
      const pts = [];
      for (let i = 0; i < l.points.length; i += 2) pts.push(...P(l.points[i], l.points[i + 1]));
      page.lines.push({ points: pts, style: l.curve ? 'curves' : l.hidden ? 'hidden' : 'visible' });
    }
    const [x0, y0] = P(b[0], b[1]), [x1, y1] = P(b[2], b[3]);
    page.texts.push({ x: cx, y: Math.min(y0, cy - cell[1] / 2) - 9, text: SHEET_VIEWS[name].label, size: 2.5, anchor: 'middle' });
    return [x0, y0, x1, y1, b];
  };
  const placed = {};
  for (const name of ['front', 'top', 'right', 'iso']) if (views[name]?.length) placed[name] = place(name, views[name], name === 'front' ? fb : name === 'top' ? tb : name === 'right' ? rb : box(views.iso));
  if (dims) {
    const fmt = v => `${+v.toFixed(2)}`;
    if (placed.front) {
      const [x0, y0, x1, y1, b] = placed.front;
      dimension(page, [x0, y0], [x1, y0], -6, fmt(b[2] - b[0]), 'h');
      dimension(page, [x1, y0], [x1, y1], 6, fmt(b[3] - b[1]), 'v');
    }
    if (placed.top) {
      const [x0, y0, x1, y1, b] = placed.top;
      dimension(page, [x1, y0], [x1, y1], 6, fmt(b[3] - b[1]), 'v');
    }
  }
  // Title block along the bottom: name, scale, projection, units, sheet, date.
  const ty = margin, cols = [['TITLE', title, 0.42], ['SCALE', scaleText(s), 0.12], ['PROJECTION', third ? '3RD ANGLE' : '1ST ANGLE', 0.14], ['UNITS', units.toUpperCase(), 0.1], ['SHEET', sheet, 0.08], ['DATE', date, 0.14]];
  rect(margin, ty, W - margin, ty + tbH, 'border');
  let x = margin;
  for (const [k, v, frac] of cols) {
    const w = (W - 2 * margin) * frac;
    if (x > margin) page.lines.push({ points: [x, ty, x, ty + tbH], style: 'thin' });
    page.texts.push({ x: x + 3, y: ty + tbH - 6, text: k, size: 2, anchor: 'start' });
    page.texts.push({ x: x + 3, y: ty + 6, text: String(v ?? ''), size: k === 'TITLE' ? 5 : 3.5, anchor: 'start' });
    x += w;
  }
  page.scale = s;
  return page;
}

/** An overall dimension from a to b, `off` mm out, with extension lines, ticks and its value. */
function dimension(page, a, b, off, text, dir) {
  const n = dir === 'h' ? [0, Math.sign(off)] : [Math.sign(off), 0], d = Math.abs(off);
  const A = [a[0] + n[0] * d, a[1] + n[1] * d], B = [b[0] + n[0] * d, b[1] + n[1] * d];
  page.lines.push({ points: [a[0] + n[0] * 1, a[1] + n[1] * 1, A[0] + n[0] * 1.5, A[1] + n[1] * 1.5], style: 'thin' });
  page.lines.push({ points: [b[0] + n[0] * 1, b[1] + n[1] * 1, B[0] + n[0] * 1.5, B[1] + n[1] * 1.5], style: 'thin' });
  page.lines.push({ points: [...A, ...B], style: 'thin' });
  // Oblique ticks at both ends (architectural style, readable at any scale).
  for (const P of [A, B]) page.lines.push({ points: [P[0] - 1, P[1] - 1, P[0] + 1, P[1] + 1], style: 'visible' });
  const m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
  if (dir === 'h') page.texts.push({ x: m[0], y: m[1] + (off < 0 ? -3.5 : 1.2), text, size: 2.5, anchor: 'middle' });
  else page.texts.push({ x: m[0] + (off > 0 ? 1.5 : -1.5), y: m[1] - 1, text, size: 2.5, anchor: off > 0 ? 'start' : 'end' });
}

/** A single view (the camera's, as Export Drawing does) on a page fitted round it. */
export function viewPage(lines, { hidden = true, margin = 5 } = {}) {
  const kept = lines.filter(l => l.points.length >= 4 && (hidden || !l.hidden));
  const b = extent(kept) ?? [0, 0, 0, 0];
  const page = { width: b[2] - b[0] + 2 * margin, height: b[3] - b[1] + 2 * margin, lines: [], texts: [] };
  for (const l of kept) page.lines.push({ points: l.points.map((v, i) => i % 2 ? v - b[1] + margin : v - b[0] + margin), style: l.curve ? 'curves' : l.hidden ? 'hidden' : 'visible' });
  return page;
}

const f = v => +v.toFixed(3);
const STYLE = {
  hidden: { w: 0.25, grey: 0.45, dash: [1.5, 1] },   // first, so visible lines over the same place win
  border: { w: 0.5, grey: 0, dash: null },
  visible: { w: 0.35, grey: 0, dash: null },
  curves: { w: 0.25, grey: 0, dash: null },
  thin: { w: 0.18, grey: 0, dash: null },
};
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function pageSvg(page) {
  const Y = y => f(page.height - y);
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', `<svg xmlns="http://www.w3.org/2000/svg" width="${f(page.width)}mm" height="${f(page.height)}mm" viewBox="0 0 ${f(page.width)} ${f(page.height)}">`, '<title>Witness 3D drawing</title>', `<rect width="${f(page.width)}" height="${f(page.height)}" fill="#fff"/>`];
  for (const style of Object.keys(STYLE)) {
    const ls = page.lines.filter(l => l.style === style);
    if (!ls.length) continue;
    const s = STYLE[style], g = Math.round(s.grey * 255);
    out.push(`<g id="${style}" fill="none" stroke="rgb(${g},${g},${g})" stroke-width="${s.w}"${s.dash ? ` stroke-dasharray="${s.dash.join(' ')}"` : ''} stroke-linecap="round" stroke-linejoin="round">`);
    for (const l of ls) {
      const pts = [];
      for (let i = 0; i < l.points.length; i += 2) pts.push(`${f(l.points[i])},${Y(l.points[i + 1])}`);
      out.push(`<polyline points="${pts.join(' ')}"/>`);
    }
    out.push('</g>');
  }
  if (page.texts.length) {
    out.push('<g id="text" font-family="Helvetica, Arial, sans-serif" fill="#000">');
    for (const t of page.texts) out.push(`<text x="${f(t.x)}" y="${Y(t.y)}" font-size="${t.size}" text-anchor="${t.anchor ?? 'start'}">${esc(t.text)}</text>`);
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('\n') + '\n';
}

/** DXF R12 of a page: layers per style, TEXT entities; paper mm. */
export function pageDxf(page) {
  const o = [], g = (c, v) => o.push(String(c), String(v));
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, 4);
  g(9, '$EXTMIN'); g(10, 0); g(20, 0); g(30, 0); g(9, '$EXTMAX'); g(10, f(page.width)); g(20, f(page.height)); g(30, 0); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 2);
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0);
  g(0, 'LTYPE'); g(2, 'DASHED'); g(70, 0); g(3, '__ __ __'); g(72, 65); g(73, 2); g(40, 2.5); g(49, 1.5); g(49, -1);
  g(0, 'ENDTAB');
  const layers = [['BORDER', 7, 'CONTINUOUS'], ['VISIBLE', 7, 'CONTINUOUS'], ['HIDDEN', 8, 'DASHED'], ['CURVES', 5, 'CONTINUOUS'], ['THIN', 7, 'CONTINUOUS'], ['TEXT', 7, 'CONTINUOUS']];
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, layers.length);
  for (const [n, c, t] of layers) { g(0, 'LAYER'); g(2, n); g(70, 0); g(62, c); g(6, t); }
  g(0, 'ENDTAB'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const l of page.lines) {
    const layer = l.style.toUpperCase(), p = l.points;
    if (p.length === 4) { g(0, 'LINE'); g(8, layer); g(10, f(p[0])); g(20, f(p[1])); g(30, 0); g(11, f(p[2])); g(21, f(p[3])); g(31, 0); continue; }
    g(0, 'POLYLINE'); g(8, layer); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, 0);
    for (let i = 0; i < p.length; i += 2) { g(0, 'VERTEX'); g(8, layer); g(10, f(p[i])); g(20, f(p[i + 1])); g(30, 0); }
    g(0, 'SEQEND'); g(8, layer);
  }
  for (const t of page.texts) {
    const h = { start: 0, middle: 1, end: 2 }[t.anchor ?? 'start'];
    g(0, 'TEXT'); g(8, 'TEXT'); g(10, f(t.x)); g(20, f(t.y)); g(30, 0); g(40, t.size * 0.72); g(1, String(t.text).replace(/[\r\n]/g, ' '));
    if (h) { g(72, h); g(11, f(t.x)); g(21, f(t.y)); g(31, 0); }
  }
  g(0, 'ENDSEC'); g(0, 'EOF');
  return o.join('\n') + '\n';
}

// Helvetica widths (per 1000 em) for the printable ASCII range, for centring text in the PDF.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
export const textWidth = (text, size) => [...String(text)].reduce((w, ch) => w + (HELV[ch.charCodeAt(0) - 32] ?? 556), 0) / 1000 * size;

/** A one-page vector PDF (Helvetica text) of a page, as a binary string's bytes (Uint8Array). */
export function pagePdf(page) {
  const k = 72 / 25.4, n = v => (+(v * k).toFixed(3)).toString();
  const c = ['1 J 1 j'];
  for (const style of Object.keys(STYLE)) {
    const ls = page.lines.filter(l => l.style === style);
    if (!ls.length) continue;
    const s = STYLE[style];
    c.push(`${s.grey} G ${n(s.w)} w ${s.dash ? `[${s.dash.map(n).join(' ')}] 0 d` : '[] 0 d'}`);
    for (const l of ls) {
      const p = l.points;
      c.push(`${n(p[0])} ${n(p[1])} m ${Array.from({ length: p.length / 2 - 1 }, (_, i) => `${n(p[2 * i + 2])} ${n(p[2 * i + 3])} l`).join(' ')} S`);
    }
  }
  const ascii = t => String(t).replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, m => '\\' + m);
  for (const t of page.texts) {
    const w = textWidth(t.text, t.size), x = t.anchor === 'middle' ? t.x - w / 2 : t.anchor === 'end' ? t.x - w : t.x;
    c.push(`0 g BT /F1 ${n(t.size)} Tf ${n(x)} ${n(t.y)} Td (${ascii(t.text)}) Tj ET`);
  }
  const stream = c.join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page.width)} ${n(page.height)}] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Producer (Witness 3D) /Title (Witness 3D drawing) >>',
  ];
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
