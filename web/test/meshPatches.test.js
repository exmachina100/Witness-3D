import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { count, loadKernel, volume } from '../src/Kernel.js';
import { joinSheets } from '../src/Join.js';
import { splineSheet } from '../src/splineSheet.js';
import { splineSheetData, surfaceAt } from '../src/constrainedSurface.js';
import { boxMesh, catmullClark, parseObj, polySplines } from '../src/meshPatches.js';

before(async () => { await loadKernel() });

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const solidOf = patches => joinSheets(patches.map(p => splineSheet(splineSheetData(p))));

test('PolySplines: a box cage becomes a closed smooth solid of six patches', () => {
    const patches = polySplines(boxMesh(10));
    assert.equal(patches.length, 6);
    const s = solidOf(patches);
    assert.equal(count(s, 'TopAbs_SOLID'), 1);
    assert.equal(count(s, 'TopAbs_FACE'), 6);
    const vol = volume(s);
    assert.ok(vol > 1000 && vol < 8000, `volume ${vol}`);
    // Corners sit at Catmull-Clark's limit positions: (9 v + 4 Σe + Σf) / 24 for valence 3.
    const c = surfaceAt(patches[0], 0, 0);
    for (const x of c) assert.ok(Math.abs(Math.abs(x) - 5) < 1e-9, `corner ${c}`);
});

test('PolySplines: neighbouring patches share their edges exactly', () => {
    const mesh = catmullClark(catmullClark(boxMesh(10)));
    const patches = polySplines(mesh);
    assert.equal(patches.length, 96);
    // Every patch's boundary samples lie on some other patch's boundary.
    const rims = patches.map(p => [0, 0.25, 0.5, 0.75, 1].flatMap(t => [surfaceAt(p, t, 0), surfaceAt(p, t, 1), surfaceAt(p, 0, t), surfaceAt(p, 1, t)]));
    let worst = 0;
    rims.forEach((rim, i) => {
        for (const q of rim) {
            let best = Infinity;
            rims.forEach((other, j) => { if (j !== i) for (const r of other) best = Math.min(best, dist(q, r)); });
            worst = Math.max(worst, best);
        }
    });
    assert.ok(worst < 1e-9, `gap ${worst}`);
    assert.equal(count(solidOf(patches), 'TopAbs_SOLID'), 1);
});

test('PolySplines: triangles are subdivided first; a tetrahedron closes up', () => {
    const tetra = parseObj(['v 0 0 0', 'v 10 0 0', 'v 0 10 0', 'v 0 0 10', 'f 1 3 2', 'f 1 2 4', 'f 2 3 4', 'f 1 4 3'].join('\n'));
    const patches = polySplines(tetra);
    assert.equal(patches.length, 12);
    assert.equal(count(solidOf(patches), 'TopAbs_SOLID'), 1);
});

test('PolySplines: Interpolate Boundary Exactly runs an open sheet through its boundary vertices', () => {
    const lines = [];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) lines.push(`v ${i * 10} ${(i % 2) * 3} ${j * 10}`);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const a = j * 4 + i + 1; lines.push(`f ${a} ${a + 4} ${a + 5} ${a + 1}`); }
    const mesh = parseObj(lines.join('\n'));
    const exact = polySplines(mesh, { exact: true }), loose = polySplines(mesh);
    assert.equal(exact.length, 9);
    // The middle of the first row's edge at x = 10 sits on the vertex (10, 3, 0) only when exact.
    const at = patches => Math.min(...patches.flatMap(p => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => dist(surfaceAt(p, u, v), [10, 3, 0]))));
    assert.ok(at(exact) < 1e-9, `exact ${at(exact)}`);
    assert.ok(at(loose) > 0.5, `loose ${at(loose)}`);
    const sheet = solidOf(exact);
    assert.equal(count(sheet, 'TopAbs_SOLID'), 0);
    assert.equal(count(sheet, 'TopAbs_FACE'), 9);
});

test('PolySplines: OBJ faces with texture and normal indices, and split vertices, are read', () => {
    const m = parseObj('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 1 0 0\nvt 0 0\nvn 0 0 1\nf 1/1/1 5/1/1 3/1/1 4/1/1\n');
    assert.equal(m.vertices.length, 4);
    assert.equal(m.faces.length, 1);
    assert.equal(new Set(m.faces[0]).size, 4);
    assert.throws(() => parseObj('v 0 0 0\n'), /no faces/);
});
