import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignOffsets, distributeOffsets, userBox } from '../src/alignBodies.js';

const box = (id, x0, x1, z0 = 0, z1 = 10) => ({ id, min: [x0, 0, z0], max: [x1, 5, z1] });

test('align moves each body to the low side, middle or high side of the selection', () => {
    const boxes = [box(1, 0, 10), box(2, 30, 50, 5, 25), box(3, -20, -10)];
    assert.deepEqual(alignOffsets(boxes, 'x', 'min'), [{ id: 1, offset: [-20, 0, 0] }, { id: 2, offset: [-50, 0, 0] }]);
    assert.deepEqual(alignOffsets(boxes, 'x', 'max'), [{ id: 1, offset: [40, 0, 0] }, { id: 3, offset: [60, 0, 0] }]);
    // Middle of -20..50 is 15.
    assert.deepEqual(alignOffsets(boxes, 'x', 'center').map(m => m.offset[0]), [10, -25, 30]);
    assert.deepEqual(alignOffsets(boxes, 'z', 'max'), [{ id: 1, offset: [0, 0, 15] }, { id: 3, offset: [0, 0, 15] }]);
    // All the same on y: nothing moves.
    assert.deepEqual(alignOffsets(boxes, 'y', 'min'), []);
    assert.throws(() => alignOffsets([box(1, 0, 1)], 'x', 'min'), /two or more/);
    assert.throws(() => alignOffsets(boxes, 'w', 'min'), /axis/);
});

test('distribute makes the gaps equal and keeps the two ends', () => {
    // Sizes 10, 10, 20 in a span of 0..100: gaps of 30.
    const moves = distributeOffsets([box(1, 0, 10), box(3, 80, 100), box(2, 12, 22)], 'x');
    assert.deepEqual(moves, [{ id: 2, offset: [28, 0, 0] }]);
    const four = distributeOffsets([box(1, 0, 10), box(2, 11, 21), box(3, 22, 32), box(4, 90, 100)], 'x');
    assert.deepEqual(four.map(m => [m.id, Math.round(m.offset[0] * 1000) / 1000]), [[2, 19], [3, 38]]);
    assert.throws(() => distributeOffsets([box(1, 0, 1), box(2, 2, 3)], 'x'), /three or more/);
});

test('a body box is in the user axes (z up)', () => {
    // Model (x, y up, z) -> user (x, -z, y).
    assert.deepEqual(userBox(7, [0, 0, 0, 10, 30, -20]), { id: 7, min: [0, 0, 0], max: [10, 20, 30] });
});
