import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import * as THREE from 'three';
import { box, count, loadKernel, volume } from '../src/Kernel.js';
import { bossShape, bossSize, ribShape, ribSize, tipWidth } from '../src/partFeatures.js';

before(async () => { await loadKernel() });
const close = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
// A 2 mm plate, 60 × 40, its inside face up at y = 2 (the model is y up).
const plate = () => box(new THREE.Vector3(-30, 0, -20), new THREE.Vector3(30, 2, 20));
const down = [0, -1, 0];

test('the wall rules', () => {
    assert.deepEqual(ribSize(2.5), { thickness: 1.5, max_height: 7.5 });
    assert.deepEqual(bossSize(3, 2.5), { hole: 3, outer: 6, wall: 1.5 });
    close(tipWidth(1.5, 6, 1), 1.5 - 12 * Math.tan(Math.PI / 180), 1e-9);
    assert.throws(() => ribSize(0), /above 0/);
});

test('a rib grows from its top line down to the wall, drafted, and no further', () => {
    const part = plate(), v0 = volume(part);
    const r = ribShape(part, { a: [-10, 8, 0], b: [10, 8, 0], toward: down, thickness: 1.2, draft: 1 });
    close(r.height, 6);
    close(r.tip, tipWidth(1.2, 6, 1), 1e-6);
    // A frustum 6 tall: tip × 20 at the top, every side leaning out 1°.
    const g = 6 * Math.tan(Math.PI / 180), a0 = r.tip * 20, a1 = 1.2 * (20 + 2 * g), mid = (r.tip + 1.2) / 2 * (20 + g);
    close(volume(r.shape) - v0, 6 / 6 * (a0 + 4 * mid + a1), 1e-2);
    assert.equal(count(r.shape, 'TopAbs_SOLID'), 1);
    assert.throws(() => ribShape(part, { a: [-10, 1, 0], b: [10, 1, 0], toward: down, thickness: 1.2 }), /inside the part/);
    assert.throws(() => ribShape(part, { a: [100, 8, 0], b: [120, 8, 0], toward: down, thickness: 1.2 }), /does not reach/);
    assert.throws(() => ribShape(part, { a: [-10, 40, 0], b: [10, 40, 0], toward: down, thickness: 1.2, draft: 1 }), /shorter or thicker/);
});

test('a boss is a drafted tube whose hole stops at the wall', () => {
    const part = plate(), v0 = volume(part);
    const b = bossShape(part, { at: [0, 10, 0], toward: down, hole: 3, outer: 6.4, draft: 1 });
    close(b.height, 8);
    close(b.depth, 8, 1e-2);
    const t = Math.tan(Math.PI / 180), cone = (r0, r1, h) => Math.PI * h * (r0 * r0 + r0 * r1 + r1 * r1) / 3;
    const want = cone(b.tip / 2, 3.2, 8) - cone(1.5, 1.5 - 8 * t, 8);
    close(volume(b.shape) - v0, want, 0.05);
    assert.equal(count(b.shape, 'TopAbs_SOLID'), 1);
    assert.throws(() => bossShape(part, { at: [0, 10, 0], toward: down, hole: 3, outer: 3 }), /wider than its hole/);
});
