// Plasticity's Outbox in Witness 3D: objects the Blender add-on uploads come in as bodies, SubD
// cages through PolySplines and plain meshes as flat faces. The bridge side is tested in
// apps/desktop/src-tauri/src/bridge.rs and tools/blender/test_bridge.py.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { count, loadKernel, volume } from '../src/Kernel.js';
import { LocalBackend } from '../src/app/LocalBackend.js';
import { boxMesh } from '../src/meshPatches.js';
import { fromBlender, groupOrder, meshOf, outboxRequest, polyhedronData } from '../src/app/outbox.js';

before(async () => { await loadKernel() });

/** An upload item as the add-on sends it: z-up positions, polygon sizes, flat indices. */
function item(mesh, extra = {}) {
    return {
        blender_id: extra.blender_id ?? 'a', name: 'Cube', kind: 'mesh',
        positions: mesh.vertices.flat(), sizes: mesh.faces.map(f => f.length), indices: mesh.faces.flat(),
        merge_patches: true, interpolate_boundary: false, ...extra,
    };
}

test('Blender z-up comes in as the model y-up, faces by their sizes', () => {
    assert.deepEqual(fromBlender([1, 2, 3]), [1, 3, -2]);
    const m = meshOf({ positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 5], sizes: [3, 3], indices: [0, 1, 2, 0, 2, 3] });
    assert.deepEqual(m.vertices[3], [0, 5, -1]);
    assert.deepEqual(m.faces, [[0, 1, 2], [0, 2, 3]]);
    assert.throws(() => meshOf({ positions: [0, 0, 0], sizes: [3], indices: [0, 1] }), /do not add up/);
    assert.deepEqual(polyhedronData({ vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] }), [3, 0, 0, 0, 1, 0, 0, 0, 1, 0, 3, 0, 1, 2]);
});

test('collections come parents first, wherever Blender listed them', () => {
    const order = groupOrder([
        { blender_collection_id: 'c', name: 'Inner', parent: 'p', existing_group: 0 },
        { blender_collection_id: 'p', name: 'Outer', parent: '', existing_group: 4 },
    ]);
    assert.deepEqual(order, [
        { key: 'p', name: 'Outer', parent: null, existing: 4 },
        { key: 'c', name: 'Inner', parent: 'p', existing: null },
    ]);
});

test('a plain closed mesh becomes a faceted solid, a SubD cage a smooth one', async () => {
    const be = new LocalBackend({ seed: 'empty' });
    const put = { items: [item(boxMesh(10), { blender_id: 'm' }), item(boxMesh(10), { blender_id: 's', kind: 'subd' }), { blender_id: 'x', sizes: [] }] };
    const { items, made, failed } = outboxRequest(put);
    assert.deepEqual(made.map(i => i.blender_id), ['m', 's']);
    assert.deepEqual(failed.map(f => f.blender_id), ['x']);
    assert.ok(items[0].mesh && items[1].data && !items[1].mesh);
    const res = await be.commitOutbox({ items });
    assert.equal(res.errors.filter(Boolean).length, 0);
    const [mesh, subd] = res.ids.map(id => be.shapes.get(id));
    assert.equal(count(mesh, 'TopAbs_SOLID'), 1);
    assert.equal(count(mesh, 'TopAbs_FACE'), 6);
    assert.ok(Math.abs(volume(mesh) - 8000) < 1e-6, `mesh volume ${volume(mesh)}`);
    assert.equal(count(subd, 'TopAbs_SOLID'), 1);
    const v = volume(subd);
    assert.ok(v > 1000 && v < 8000, `subd volume ${v}`);
});

test('an object uploaded again replaces its body and keeps the id; an open mesh is a sheet', async () => {
    const be = new LocalBackend({ seed: 'empty' });
    const first = await be.commitOutbox(outboxRequest({ items: [item(boxMesh(10))] }));
    const id = first.ids[0];
    const again = outboxRequest({ items: [item(boxMesh(5), { existing_id: id })] }, x => be.shapes.has(x));
    assert.equal(again.items[0].replace, id);
    const second = await be.commitOutbox(again);
    assert.deepEqual(second.ids, [id]);
    assert.ok(Math.abs(volume(be.shapes.get(id)) - 1000) < 1e-6);
    const open = boxMesh(10);
    open.faces.pop();
    const sheet = await be.commitOutbox(outboxRequest({ items: [item(open)] }));
    const s = be.shapes.get(sheet.ids[0]);
    assert.equal(count(s, 'TopAbs_SOLID'), 0);
    assert.equal(count(s, 'TopAbs_FACE'), 5);
});

test('a bent quad is split into triangles', async () => {
    const be = new LocalBackend({ seed: 'empty' });
    const bent = { vertices: [[0, 0, 0], [10, 0, 0], [10, 10, 3], [0, 10, 0]], faces: [[0, 1, 2, 3]] };
    const res = await be.commitOutbox(outboxRequest({ items: [item(bent)] }));
    assert.equal(count(be.shapes.get(res.ids[0]), 'TopAbs_FACE'), 2);
});
