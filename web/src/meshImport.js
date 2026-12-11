// Mesh files read for File › Import: STL (binary and text) and 3MF. Each gives a list of meshes
// { name, vertices: [[x, y, z]], faces: [[i, j, k]] } in model space (millimetres, y up). The files
// are z up, as this app's own STL and 3MF exports are. FBX is read in the app through three's loader
// (fbxMeshes below takes its result).
import { weld } from './meshPatches.js';
import { zipEntries, zipFile } from './zipRead.js';

/** The most triangles one import takes: each becomes a flat face of the body. */
export const MAX_IMPORT_FACES = 20000;

const fromZUp = ([x, y, z]) => [x, z, -y];

function done(list, what) {
    const out = [];
    for (const m of list) {
        if (!m.faces.length) continue;
        const w = weld({ vertices: m.vertices, faces: m.faces });
        if (w.faces.length) out.push({ name: m.name ?? '', vertices: w.vertices, faces: w.faces });
    }
    if (!out.length) throw new Error(`the ${what} file has no triangles`);
    const count = out.reduce((n, m) => n + m.faces.length, 0);
    if (count > MAX_IMPORT_FACES) throw new Error(`the ${what} file has ${count} triangles; the most this import takes is ${MAX_IMPORT_FACES}`);
    return out;
}

/** An STL file's triangles as one mesh. Binary when its size fits its triangle count, else text. */
export function readStl(bytes, name = '') {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const vertices = [], faces = [];
    const tri = (a, b, c) => { const n = vertices.length; vertices.push(fromZUp(a), fromZUp(b), fromZUp(c)); faces.push([n, n + 1, n + 2]); };
    if (bytes.length >= 84 && 84 + 50 * dv.getUint32(80, true) === bytes.length) {
        const count = dv.getUint32(80, true);
        for (let t = 0, o = 84; t < count; t++, o += 50) {
            const p = k => [dv.getFloat32(o + 12 + 12 * k, true), dv.getFloat32(o + 16 + 12 * k, true), dv.getFloat32(o + 20 + 12 * k, true)];
            tri(p(0), p(1), p(2));
        }
    } else {
        const text = new TextDecoder().decode(bytes);
        if (!/^\s*solid\b/.test(text)) throw new Error('this is not an STL file');
        const pts = [...text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map(m => [Number(m[1]), Number(m[2]), Number(m[3])]);
        if (pts.some(p => !p.every(Number.isFinite))) throw new Error('the STL file has a vertex that is not three numbers');
        for (let i = 0; i + 2 < pts.length; i += 3) tri(pts[i], pts[i + 1], pts[i + 2]);
    }
    return done([{ name, vertices, faces }], 'STL');
}

const UNIT_MM = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
const attr = (tag, key) => { const m = new RegExp(`\\b${key}="([^"]*)"`).exec(tag); return m ? m[1] : null; };
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
/** A 3MF transform: twelve numbers, three rows of the 3x3 part then the move (row vectors). */
const matrix = s => { const n = (s ?? '').trim().split(/\s+/).map(Number); return n.length === 12 && n.every(Number.isFinite) ? n : IDENTITY; };
const apply = (m, [x, y, z]) => [x * m[0] + y * m[3] + z * m[6] + m[9], x * m[1] + y * m[4] + z * m[7] + m[10], x * m[2] + y * m[5] + z * m[8] + m[11]];
/** First a, then b. */
const then = (a, b) => {
    const r = (i, j) => a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
    const out = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push(r(i, j));
    for (let j = 0; j < 3; j++) out.push(a[9] * b[j] + a[10] * b[3 + j] + a[11] * b[6 + j] + b[9 + j]);
    return out;
};

/** The meshes of a 3MF model's XML: each build item's object, with its components, where it stands. */
export function read3mfModel(xml) {
    const head = /<model\b[^>]*>/.exec(xml);
    if (!head) throw new Error('the 3MF file has no model');
    const unit = UNIT_MM[attr(head[0], 'unit') ?? 'millimeter'] ?? 1;
    const objects = new Map();
    for (const m of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
        const id = attr(m[1], 'id'), body = m[2];
        const vertices = [...body.matchAll(/<vertex\b([^>]*)\/?>/g)].map(v => [Number(attr(v[1], 'x')), Number(attr(v[1], 'y')), Number(attr(v[1], 'z'))]);
        const faces = [...body.matchAll(/<triangle\b([^>]*)\/?>/g)].map(t => [Number(attr(t[1], 'v1')), Number(attr(t[1], 'v2')), Number(attr(t[1], 'v3'))]);
        if (vertices.some(p => !p.every(Number.isFinite))) throw new Error('the 3MF file has a vertex that is not three numbers');
        if (faces.some(f => f.some(i => !(i >= 0 && i < vertices.length)))) throw new Error('the 3MF file has a triangle with a missing vertex');
        const parts = [...body.matchAll(/<component\b([^>]*)\/?>/g)].map(c => ({ id: attr(c[1], 'objectid'), m: matrix(attr(c[1], 'transform')) }));
        objects.set(id, { name: attr(m[1], 'name') ?? '', vertices, faces, parts });
    }
    const out = [];
    const place = (id, m, depth, name) => {
        const o = objects.get(id);
        if (!o || depth > 8) return;
        if (o.faces.length) out.push({ name: o.name || name, vertices: o.vertices.map(p => fromZUp(apply(m, p).map(c => c * unit))), faces: o.faces });
        for (const part of o.parts) place(part.id, then(part.m, m), depth + 1, o.name || name);
    };
    const items = [...(/<build\b[^>]*>([\s\S]*?)<\/build>/.exec(xml)?.[1] ?? '').matchAll(/<item\b([^>]*)\/?>/g)];
    if (items.length) for (const it of items) place(attr(it[1], 'objectid'), matrix(attr(it[1], 'transform')), 0, '');
    else for (const id of objects.keys()) place(id, IDENTITY, 0, '');
    return done(out, '3MF');
}

/** A 3MF package's meshes: the zip's model part (3D/3dmodel.model, or the first .model). */
export async function read3mf(bytes) {
    let entries;
    try { entries = zipEntries(bytes); } catch { throw new Error('this is not a 3MF file'); }
    const entry = entries.find(e => /^\/?3D\/3dmodel\.model$/i.test(e.name)) ?? entries.find(e => /\.model$/i.test(e.name));
    if (!entry) throw new Error('the 3MF file has no model');
    return read3mfModel(new TextDecoder().decode(await zipFile(bytes, entry)));
}

/**
 * The scale of an FBX file to millimetres: its UnitScaleFactor is centimetres per unit (1 when it
 * is not given). Read from the bytes, binary or text.
 */
export function fbxUnitMm(bytes) {
    const key = 'UnitScaleFactor';
    const text = new TextDecoder('latin1').decode(bytes);
    const at = text.indexOf(key);
    if (at < 0) return 10;
    if (!text.startsWith('Kaydara FBX Binary')) {
        const m = /UnitScaleFactor"[^\n]*,\s*([-+0-9.eE]+)\s*$/m.exec(text.slice(at - 1));
        return m && Number(m[1]) > 0 ? Number(m[1]) * 10 : 10;
    }
    // Binary: the name is a string property; three more strings follow, then the number (D).
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let o = at + key.length;
    for (let k = 0; k < 3 && o + 5 <= bytes.length && bytes[o] === 0x53; k++) o += 5 + dv.getUint32(o + 1, true);
    if (o + 9 <= bytes.length && bytes[o] === 0x44) { const v = dv.getFloat64(o + 1, true); if (v > 0 && Number.isFinite(v)) return v * 10; }
    return 10;
}

/**
 * Meshes from what three's FBXLoader made: per mesh { name, positions (world space, flat), index
 * (or null) }. The file's units go to millimetres by `unitMm`; FBX is y up, as the model is.
 */
export function fbxMeshes(list, unitMm = 10) {
    const out = [];
    for (const m of list) {
        const vertices = [], faces = [];
        for (let i = 0; i + 2 < m.positions.length; i += 3) vertices.push([m.positions[i] * unitMm, m.positions[i + 1] * unitMm, m.positions[i + 2] * unitMm]);
        if (m.index) for (let i = 0; i + 2 < m.index.length; i += 3) faces.push([m.index[i], m.index[i + 1], m.index[i + 2]]);
        else for (let i = 0; i + 2 < vertices.length; i += 3) faces.push([i, i + 1, i + 2]);
        out.push({ name: m.name ?? '', vertices, faces });
    }
    return done(out, 'FBX');
}
