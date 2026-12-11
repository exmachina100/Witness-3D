import test from 'node:test';
import assert from 'node:assert/strict';
import { fbxMeshes, fbxUnitMm, MAX_IMPORT_FACES, read3mf, read3mfModel, readStl } from '../src/meshImport.js';
import { to3mf, toStl } from '../src/meshExport.js';

// A unit tetrahedron in model space (y up).
const tetra = { name: 'T', positions: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10], indices: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3] };
const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-4);
const has = (mesh, p) => mesh.vertices.some(v => near(v, p));

test('binary STL from our own export comes back where it was, welded', () => {
    const [m] = readStl(toStl([tetra]), 'part.stl');
    assert.equal(m.vertices.length, 4);
    assert.equal(m.faces.length, 4);
    for (const p of [[0, 0, 0], [10, 0, 0], [0, 10, 0], [0, 0, 10]]) assert.ok(has(m, p), `has ${p}`);
});

test('text STL is read; z up goes to y up', () => {
    const text = 'solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 5\nvertex 1 0 5\nvertex 0 1 5\nendloop\nendfacet\nendsolid a\n';
    const [m] = readStl(new TextEncoder().encode(text));
    assert.equal(m.faces.length, 1);
    assert.ok(has(m, [0, 5, 0]) && has(m, [1, 5, 0]) && has(m, [0, 5, -1]));
});

test('STL: not an STL, and too many triangles, are refused with a reason', () => {
    assert.throws(() => readStl(new TextEncoder().encode('hello')), /not an STL/);
    const n = MAX_IMPORT_FACES + 1, buf = new Uint8Array(84 + 50 * n), dv = new DataView(buf.buffer);
    dv.setUint32(80, n, true);
    for (let t = 0; t < n; t++) { const o = 84 + 50 * t; dv.setFloat32(o + 12, t, true); dv.setFloat32(o + 24, t + 1, true); dv.setFloat32(o + 40, 1, true); }
    assert.throws(() => readStl(buf), /the most this import takes/);
});

test('3MF from our own export comes back where it was', async () => {
    const [m] = await read3mf(to3mf([tetra]));
    assert.equal(m.name, 'T');
    assert.equal(m.faces.length, 4);
    for (const p of [[0, 0, 0], [10, 0, 0], [0, 10, 0], [0, 0, 10]]) assert.ok(has(m, p), `has ${p}`);
});

test('3MF: units, item transforms and components', () => {
    const xml = `<model unit="inch"><resources>
<object id="1" name="tri"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>
<object id="2" name="pair"><components><component objectid="1"/><component objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 2"/></components></object>
</resources><build><item objectid="2" transform="1 0 0 0 1 0 0 0 1 3 0 0"/></build></model>`;
    const ms = read3mfModel(xml);
    assert.equal(ms.length, 2);
    // x 3 in, z up 0 or 2 in: model y is the file's z.
    assert.ok(has(ms[0], [76.2, 0, 0]) && has(ms[0], [101.6, 0, 0]) && has(ms[0], [76.2, 0, -25.4]));
    assert.ok(has(ms[1], [76.2, 50.8, 0]));
});

test('FBX: unit scale read from text and binary bytes; meshes scaled to millimetres', () => {
    assert.equal(fbxUnitMm(new TextEncoder().encode('; FBX 7.4.0 project file\nP: "UnitScaleFactor", "double", "Number", "",2.54\n')), 25.4);
    assert.equal(fbxUnitMm(new TextEncoder().encode('; FBX 7.4.0 project file\n')), 10);
    const s = t => [0x53, t.length, 0, 0, 0, ...new TextEncoder().encode(t)];
    const d = new Uint8Array(9); d[0] = 0x44; new DataView(d.buffer).setFloat64(1, 100, true);
    const bin = new Uint8Array([...new TextEncoder().encode('Kaydara FBX Binary  \0'), ...s('UnitScaleFactor'), ...s('double'), ...s('Number'), ...s(''), ...d]);
    assert.equal(fbxUnitMm(bin), 1000);
    const [m] = fbxMeshes([{ name: 'a', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], index: null }], 10);
    assert.ok(has(m, [10, 0, 0]) && has(m, [0, 10, 0]));
});
