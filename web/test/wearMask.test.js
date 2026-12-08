import test from 'node:test';
import assert from 'node:assert/strict';
import { wearGeometry, wearReach, FAR, BEND_REACH } from '../src/wearMask.js';

// A unit cube in the B-rep way: six faces, four vertices each (none shared), outward normals.
function cube(s = 10) {
    const faces = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
    const positions = [], normals = [], indices = [];
    for (const [ax, sg] of faces) {
        const u = (ax + 1) % 3, v = (ax + 2) % 3, base = positions.length / 3;
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const p = [0, 0, 0]; p[ax] = sg * s / 2; p[u] = a * s / 2; p[v] = b * s / 2;
            const n = [0, 0, 0]; n[ax] = sg;
            positions.push(...p); normals.push(...n);
        }
        const q = sg > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        indices.push(...q.map(i => base + i));
    }
    return { positions, normals, indices };
}

test('every outer side of a cube face is a convex crease, the diagonal is not', () => {
    const { positions, normals, indices } = cube();
    const g = wearGeometry(positions, indices, normals);
    assert.equal(g.position.length, indices.length * 3);
    // Triangle 0 = corners 0,1,2 of the +X face: sides facing corners 0 (1-2, outer) and 2 (0-1, outer) crease; side facing 1 (2-0) is the diagonal.
    const at = (arr, corner, s) => arr[3 * corner + s];
    assert.equal(at(g.crease, 0, 1), FAR);
    assert.ok(at(g.crease, 0, 0) > 0 && at(g.crease, 0, 0) < FAR);
    assert.equal(at(g.crease, 1, 0), 0);
    assert.ok(g.cavity.every(x => x === FAR));
    // Flat faces have no bend.
    assert.ok(g.bend.every(x => Math.abs(x) < 1e-9));
});

test('the crease distance at the far corner is the triangle height', () => {
    const { positions, normals, indices } = cube(10);
    const g = wearGeometry(positions, indices, normals);
    // Corner 0 of triangle 0 faces side 1-2, an outer side of the 10 mm face: 10 mm away.
    assert.ok(Math.abs(g.crease[0] - 10) < 1e-6);
});

test('an inside corner (L shape) is a cavity', () => {
    // Floor y=0 (x 0..10) and wall x=0 (y 0..10), normals +y and +x: they meet concave along z.
    const positions = [0, 0, 0, 10, 0, 0, 10, 0, 10, 0, 0, 10, 0, 0, 0, 0, 0, 10, 0, 10, 10, 0, 10, 0];
    const normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0];
    const indices = [0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6];
    const g = wearGeometry(positions, indices, normals);
    assert.ok(g.cavity.some(x => x > 0 && x < FAR));
    assert.ok(g.crease.every(x => x === FAR));
});

test('a fillet bends at 1/r', () => {
    // Quarter cylinder r=2 about z, 8 segments, one face (shared vertices).
    const r = 2, n = 8, positions = [], normals = [], indices = [];
    for (let i = 0; i <= n; i++) {
        const a = i / n * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
        positions.push(r * c, r * s, 0, r * c, r * s, 5); normals.push(c, s, 0, c, s, 0);
    }
    for (let i = 0; i < n; i++) indices.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3);
    const g = wearGeometry(positions, indices, normals);
    const vex = Math.max(...g.bend.filter((_, i) => i % 2 === 0));
    assert.ok(Math.abs(vex - 1 / r) < 0.02, `bend ${vex}`);
    assert.ok(g.crease.every(x => x === FAR));
});

test('wearReach', () => {
    assert.equal(wearReach(0, 0, 2), 1);
    assert.equal(wearReach(1, 0, 2), 0.5);
    assert.equal(wearReach(5, 0, 2), 0);
    assert.equal(wearReach(FAR, 1 / BEND_REACH, 2), 1);
    assert.ok(wearReach(FAR, 1 / 4, 2) < 0.2);
    assert.equal(wearReach(0, 0, 0), 0);
});
