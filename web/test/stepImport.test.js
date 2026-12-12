import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import * as THREE from 'three';
import { box, count, exportSTEP, importSTEP, loadKernel, volume } from '../src/Kernel.js';

before(async () => { await loadKernel() });

test('a STEP file written out reads back as the same solid', () => {
    const b = box(new THREE.Vector3(-40, 0, -25), new THREE.Vector3(40, 30, 25));
    const back = importSTEP(exportSTEP(b));
    assert.equal(count(back, 'TopAbs_SOLID'), 1);
    assert.ok(Math.abs(volume(back) - 120000) < 1e-3, `${volume(back)}`);
});

test('text that is not STEP is refused with a reason', () => {
    assert.throws(() => importSTEP(new TextEncoder().encode('not a step file')), /could not be read|holds no shapes/);
});

test('a STEP file with two solids comes in as two bodies, in one undo step', async () => {
    const { LocalBackend } = await import('../src/app/LocalBackend.js');
    const from = new LocalBackend();
    const frame = x => ({ origin: [x, 0, 0], x: [1, 0, 0], normal: [0, 1, 0] });
    const a = (await from.commitPrimitive({ kind: 'box', frame: frame(0), width: 10, depth: 10, height: 10, op: 'new' })).id;
    const b = (await from.commitPrimitive({ kind: 'box', frame: frame(30), width: 10, depth: 10, height: 10, op: 'new' })).id;
    const bytes = from.exportData([a, b], 'step');
    const to = new LocalBackend(), had = to.bodies().length;
    const r = await to.importStepData(bytes);
    assert.equal(r.ids.length, 2);
    assert.equal(r.id, r.ids[0]);
    assert.equal(r.scene.length, had + 2);
    // The whole file as one body, as an asset is put in.
    const whole = await new LocalBackend().importStepData(bytes, { whole: true });
    assert.equal(whole.ids.length, 1);
});

test('an IGES file is refused with a reason where the kernel build has no IGES', async () => {
    const { LocalBackend } = await import('../src/app/LocalBackend.js');
    const b = new LocalBackend();
    if (b.igesSupported) return;
    await assert.rejects(b.importIGESData(new Uint8Array(4)), /IGES import is not in this build/);
});
