import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDecal, decalBox, decalSize, facingTriangles } from '../src/decals.js';

const ok = { id: 1, body: 3, image: 'data:image/png;base64,AAAA', name: 'LOGO.PNG', point: [0, 1, 2], normal: [0, 1, 0], size: 20, angle: 0, aspect: 0.5 };

test('a good decal passes, bad ones say why', () => {
    assert.deepEqual(checkDecal(ok), []);
    assert.ok(checkDecal({ ...ok, image: 'http://x/y.png' }).some(e => e.includes('image')));
    assert.ok(checkDecal({ ...ok, normal: [0, 0, 0] }).some(e => e.includes('normal')));
    assert.ok(checkDecal({ ...ok, size: 0 }).length);
    assert.ok(checkDecal({ ...ok, aspect: 0 }).length);
    assert.ok(checkDecal(null).length);
});

test('the projector box follows the aspect', () => {
    assert.deepEqual(decalBox(ok), [20, 10, 5]);
    assert.deepEqual(decalBox({ ...ok, depth: 2 }), [20, 10, 2]);
});

test('default size is a tidy third of the body', () => {
    assert.equal(decalSize(50), 20);
    assert.equal(decalSize(300), 100);
    assert.equal(decalSize(1), 1);
});

test('back-facing triangles are dropped', () => {
    const tri = (nz) => ({ p: [0, 0, 0, 1, 0, 0, 0, 1, 0], n: [0, 0, nz, 0, 0, nz, 0, 0, nz], u: [0, 0, 1, 0, 0, 1] });
    const a = tri(1), b = tri(-1);
    const out = facingTriangles({ positions: [...a.p, ...b.p], normals: [...a.n, ...b.n], uvs: [...a.u, ...b.u] }, [0, 0, 1]);
    assert.equal(out.positions.length, 9);
    assert.equal(out.uvs.length, 6);
    assert.equal(out.normals[2], 1);
});
