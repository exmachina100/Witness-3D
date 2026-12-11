// Point clouds as reference objects (beyond Plasticity: Rhino's PointCloud import).
// Reads PLY (ASCII and binary, either byte order) and plain text scans (XYZ, PTS, CSV, TXT:
// x y z, optionally intensity and r g b on each line). Points are in user coordinates (z up).
// Big scans are thinned evenly to `max` points so the viewport and the file stay light.

export const CLOUD_MAX = 200000;
export const CLOUD_EXTENSIONS = ['.ply', '.xyz', '.pts', '.csv', '.txt'];
export const isCloudFile = name => /\.(ply|xyz|pts|csv|txt)$/i.test(String(name));

const PLY_TYPES = {
  char: ['Int8', 1], int8: ['Int8', 1], uchar: ['Uint8', 1], uint8: ['Uint8', 1],
  short: ['Int16', 2], int16: ['Int16', 2], ushort: ['Uint16', 2], uint16: ['Uint16', 2],
  int: ['Int32', 4], int32: ['Int32', 4], uint: ['Uint32', 4], uint32: ['Uint32', 4],
  float: ['Float32', 4], float32: ['Float32', 4], double: ['Float64', 8], float64: ['Float64', 8],
};

/** Header of a PLY file: format, elements with their properties, and where the data starts. */
export function plyHeader(bytes) {
  const n = Math.min(bytes.length, 65536);
  let text = '';
  for (let i = 0; i < n; i++) text += String.fromCharCode(bytes[i]);
  const end = text.indexOf('end_header');
  if (!text.startsWith('ply') || end < 0) throw new Error('not a PLY file');
  let start = end + 'end_header'.length;
  if (text[start] === '\r') start++;
  if (text[start] === '\n') start++;
  const elements = [];
  let format = null;
  for (const raw of text.slice(0, end).split(/\r?\n/)) {
    const w = raw.trim().split(/\s+/);
    if (w[0] === 'format') format = w[1];
    else if (w[0] === 'element') elements.push({ name: w[1], count: Number(w[2]), props: [] });
    else if (w[0] === 'property' && elements.length) {
      const el = elements[elements.length - 1];
      if (w[1] === 'list') el.props.push({ name: w[4], list: true, countType: w[2], type: w[3] });
      else el.props.push({ name: w[2], type: w[1] });
    }
  }
  if (!['ascii', 'binary_little_endian', 'binary_big_endian'].includes(format)) throw new Error(`PLY format ${format ?? '?'} is not supported`);
  return { format, elements, start };
}

/** Indices of the rows to keep: every row when there are few, else an even spread of `max`. */
const keepEvery = (count, max) => count <= max ? 1 : count / max;

/** Points (and colours, 0..255) of a PLY file's vertex element. */
export function parsePly(buffer, { max = CLOUD_MAX } = {}) {
  if (ArrayBuffer.isView(buffer)) buffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const bytes = new Uint8Array(buffer);
  const { format, elements, start } = plyHeader(bytes);
  const vi = elements.findIndex(e => e.name === 'vertex');
  if (vi < 0) throw new Error('that PLY file has no vertices');
  const vert = elements[vi];
  const at = name => vert.props.findIndex(p => p.name === name);
  const ix = at('x'), iy = at('y'), iz = at('z');
  if (ix < 0 || iy < 0 || iz < 0) throw new Error('that PLY file has no x y z');
  const ic = ['red', 'green', 'blue'].map(at), ic2 = ['r', 'g', 'b'].map(at);
  const rgbAt = ic.every(i => i >= 0) ? ic : ic2.every(i => i >= 0) ? ic2 : null;
  const step = keepEvery(vert.count, max);
  const kept = Math.min(vert.count, max);
  const pos = new Float32Array(kept * 3), rgb = rgbAt ? new Uint8Array(kept * 3) : null;
  const colour = (v, p) => /float|double/.test(p.type) ? Math.round(Math.max(0, Math.min(1, v)) * 255) : v > 255 ? v >> 8 : v;
  let k = 0, next = 0;
  const take = (row, vals) => {
    if (row < next || k >= kept) return;
    next = Math.floor((k + 1) * step);
    pos[k * 3] = vals[ix]; pos[k * 3 + 1] = vals[iy]; pos[k * 3 + 2] = vals[iz];
    if (rgb) for (let c = 0; c < 3; c++) rgb[k * 3 + c] = colour(vals[rgbAt[c]], vert.props[rgbAt[c]]);
    k++;
  };
  if (format === 'ascii') {
    const text = new TextDecoder().decode(bytes.subarray(start));
    const lines = text.split(/\r?\n/);
    let li = 0;
    for (let e = 0; e < elements.length; e++) {
      const el = elements[e];
      for (let r = 0; r < el.count; r++) {
        while (li < lines.length && !lines[li].trim()) li++;
        const line = lines[li++];
        if (line === undefined) throw new Error('that PLY file ends early');
        if (e === vi) {
          const w = line.trim().split(/\s+/).map(Number);
          const vals = [];
          let j = 0;
          for (const p of el.props) { if (p.list) { const n = w[j++]; vals.push(NaN); j += n; } else vals.push(w[j++]); }
          take(r, vals);
        }
      }
      if (e === vi) break;
    }
  } else {
    const dv = new DataView(buffer);
    const little = format === 'binary_little_endian';
    let o = start;
    const read = t => { const [f, n] = PLY_TYPES[t] ?? (() => { throw new Error(`PLY type ${t} is not supported`); })(); const v = dv[`get${f}`](o, little); o += n; return v; };
    for (let e = 0; e <= vi; e++) {
      const el = elements[e];
      const fixed = el.props.every(p => !p.list) ? el.props.reduce((s, p) => s + PLY_TYPES[p.type][1], 0) : 0;
      if (e < vi && fixed) { o += fixed * el.count; continue; }
      for (let r = 0; r < el.count; r++) {
        if (o > dv.byteLength) throw new Error('that PLY file ends early');
        const vals = [];
        for (const p of el.props) {
          if (p.list) { const n = read(p.countType); for (let q = 0; q < n; q++) read(p.type); vals.push(NaN); } else vals.push(read(p.type));
        }
        if (e === vi) take(r, vals);
      }
    }
  }
  return { positions: k === kept ? pos : pos.slice(0, k * 3), colors: rgb ? (k === kept ? rgb : rgb.slice(0, k * 3)) : null, total: vert.count };
}

/**
 * Text scans: a row of numbers per point, split by spaces, tabs, commas or semicolons. 3 numbers
 * are x y z; 6 are x y z r g b; 7 (Leica PTS) are x y z intensity r g b; 4 are x y z intensity.
 * Lines that don't start with a number (headers, a PTS count line with one number) are skipped.
 */
export function parseXyz(text, { max = CLOUD_MAX } = {}) {
  const rows = [];
  let cols = 0;
  for (const line of String(text).split(/\r?\n/)) {
    const t = line.trim();
    if (!t || !/^[-+.\d]/.test(t)) continue;
    const w = t.split(/[\s,;]+/).map(Number);
    if (w.length < 3 || !w.slice(0, 3).every(Number.isFinite)) continue;
    rows.push(w);
    cols = Math.max(cols, w.length);
  }
  if (!rows.length) throw new Error('no x y z rows found in that file');
  const rgbFrom = cols >= 7 ? 4 : cols === 6 ? 3 : -1;
  const step = keepEvery(rows.length, max), kept = Math.min(rows.length, max);
  const pos = new Float32Array(kept * 3), rgb = rgbFrom >= 0 ? new Uint8Array(kept * 3) : null;
  for (let k = 0; k < kept; k++) {
    const w = rows[Math.floor(k * step)];
    pos[k * 3] = w[0]; pos[k * 3 + 1] = w[1]; pos[k * 3 + 2] = w[2];
    if (rgb) {
      const c = w.slice(rgbFrom, rgbFrom + 3);
      const unit = c.every(v => v <= 1);
      for (let j = 0; j < 3; j++) rgb[k * 3 + j] = Math.max(0, Math.min(255, Math.round((c[j] || 0) * (unit ? 255 : 1))));
    }
  }
  return { positions: pos, colors: rgb, total: rows.length };
}

/** Reads a point cloud file by its name's extension. */
export function parsePointCloud(name, buffer, opts) {
  if (/\.ply$/i.test(name)) return parsePly(buffer, opts);
  if (isCloudFile(name)) return parseXyz(new TextDecoder().decode(ArrayBuffer.isView(buffer) ? buffer : new Uint8Array(buffer)), opts);
  throw new Error('point clouds are PLY, XYZ, PTS, CSV or TXT files');
}

/** Axis-aligned bounds of the points: { min, max, centre, size }. */
export function cloudBounds(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) for (let j = 0; j < 3; j++) {
    const v = positions[i + j];
    if (v < min[j]) min[j] = v;
    if (v > max[j]) max[j] = v;
  }
  return { min, max, centre: min.map((v, j) => (v + max[j]) / 2), size: Math.max(...max.map((v, j) => v - min[j])) };
}

// Saved in the file's app state as base64 of the raw arrays.
export function toBase64(arr) {
  const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(text, Type) {
  const s = atob(text), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return new Type(b.buffer);
}

/** A cloud record for the app state; points stay in user coordinates. */
export function newCloud(id, name, { positions, colors, total }) {
  return { id, name, count: positions.length / 3, total: total ?? positions.length / 3, size: 2, hidden: false, locked: false, points: toBase64(positions), colors: colors ? toBase64(colors) : null };
}
export function checkCloud(c) {
  const bad = [];
  if (!Number.isInteger(c?.id)) bad.push('id');
  if (typeof c?.name !== 'string') bad.push('name');
  if (typeof c?.points !== 'string') bad.push('points');
  if (c?.colors !== null && c?.colors !== undefined && typeof c.colors !== 'string') bad.push('colors');
  return bad;
}
