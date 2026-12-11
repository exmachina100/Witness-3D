import test from 'node:test';
import assert from 'node:assert/strict';
import { faceSizes, findSlivers, healSlivers } from '../src/slivers.js';

// A 10 × 10 square face, a 10 × 0.02 strip beside it and a 10 × 5 face: each with its own points.
function body() {
    const quads = [[0, 0, 10, 10], [10, 0, 10.02, 10], [10.02, 0, 15.02, 10]];
    const positions = [], indices = [], faceIds = [];
    quads.forEach(([x0, y0, x1, y1], f) => {
        const o = positions.length / 3;
        positions.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0);
        indices.push(o, o + 1, o + 2, o, o + 2, o + 3);
        faceIds.push(f, f);
    });
    return { id: 1, positions, indices, faceIds };
}

test('face sizes: area, outline and width', () => {
    const [a, strip, c] = faceSizes(body());
    assert.ok(Math.abs(a.area - 100) < 1e-9 && Math.abs(a.perimeter - 40) < 1e-9 && Math.abs(a.width - 5) < 1e-9);
    assert.ok(Math.abs(strip.width - 0.02) < 1e-4, String(strip.width));
    assert.ok(Math.abs(c.area - 50) < 1e-9);
});

test('slivers are the faces under the width, narrowest first', () => {
    assert.deepEqual(findSlivers(body()).map(f => f.face), [1]);
    assert.deepEqual(findSlivers(body(), 0.01), []);
    assert.deepEqual(findSlivers(body(), 4).map(f => f.face), [1, 2]);
    assert.throws(() => findSlivers(body(), 0), /above 0/);
});

test('healing removes them through Remove Face, one by one when all at once fails', async () => {
    const calls = [];
    const healedScene = [{ ...body(), faceIds: [0, 0, 0, 0, 2, 2] }];
    const all = { commitRemoveFaces: async req => { calls.push(req.faces); return { scene: healedScene }; } };
    const r = await healSlivers(all, [body()], 1);
    assert.deepEqual(r.removed, [1]);
    assert.equal(r.steps, 1);
    const stubborn = { commitRemoveFaces: async () => { throw new Error('the gap cannot be closed'); } };
    const f = await healSlivers(stubborn, [body()], 1);
    assert.deepEqual(f.removed, []);
    assert.equal(f.failed[0].face, 1);
    assert.match(f.failed[0].reason, /gap/);
    assert.deepEqual((await healSlivers(all, [body()], 1, 0.001)).removed, []);
});
