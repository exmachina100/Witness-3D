// Unjoin Shells on a one-piece body and Delete Face that can't heal (left open as a sheet).
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { count, loadKernel } from '../src/Kernel.js';
import { LocalBackend } from '../src/app/LocalBackend.js';

before(async () => { await loadKernel() });

test("a box's face deleted where it can't heal leaves the other five as one open sheet", async () => {
    const be = new LocalBackend();
    await assert.rejects(be.commitRemoveFaces({ body: 1, faces: [0] }));
    const { ids } = await be.commitUnjoin({ body: 1, faces: true, picked: [0], drop: true });
    assert.deepEqual(ids, [1]);
    const s = be.shapes.get(1);
    assert.equal(count(s, 'TopAbs_SOLID'), 0);
    assert.equal(count(s, 'TopAbs_FACE'), 5);
    assert.equal(count(s, 'TopAbs_SHELL'), 1);
    await be.undo();
    assert.equal(count(be.shapes.get(1), 'TopAbs_SOLID'), 1);
    await assert.rejects(be.commitUnjoin({ body: 1, faces: true, picked: [0, 1, 2, 3, 4, 5], drop: true }), /every face/);
});

test('Unjoin of a one-piece box as shells refuses, as faces gives six sheets', async () => {
    const be = new LocalBackend();
    await assert.rejects(be.commitUnjoin({ body: 1, faces: false }), /one piece/);
    const { ids } = await be.commitUnjoin({ body: 1, faces: true });
    assert.equal(ids.length, 6);
});
