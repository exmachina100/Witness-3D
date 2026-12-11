import test from 'node:test';
import assert from 'node:assert/strict';

test('attractor scales each copy about its own middle by its distance to the point', async () => {
    const { attractMotions, arrayMotions: am, rectangularSpec } = await import('../src/arrayMotions.js');
    const centre = [0, 0, 0];
    const motions = am(rectangularSpec([[10, 0, 0], [0, 0, 0], [0, 0, 0]], [4, 1, 1]));
    const out = attractMotions(motions, centre, { at: [10, 0, 0], radius: 20, near: 0.25 });
    // The copy on the point is a quarter size; its middle still lands at x 10.
    assert.ok(Math.abs(out[0].scale - 0.25) < 1e-9);
    assert.deepEqual(out[0].offset, [10, 0, 0]);
    assert.ok(out[2].scale === 1);   // 20 away: full size
    assert.ok(out[1].scale > 0.25 && out[1].scale < 1);
});

test('attractor keeps a radial copy where the turn puts it', async () => {
    const { attractMotions, arrayMotions: am } = await import('../src/arrayMotions.js');
    const motions = am({ kind: 'radial', pivot: [0, 0, 0], axis: [0, 1, 0], angle: 2 * Math.PI, count: 4 });
    const out = attractMotions(motions, [10, 0, 0], { at: [100, 0, 100], radius: 1, near: 0.5 });
    // Turned a quarter about +y, x 10 lands at z -10: offset (-10, 0, -10) from the centre.
    assert.ok(Math.abs(out[0].offset[0] + 10) < 1e-9 && Math.abs(out[0].offset[2] + 10) < 1e-9);
    assert.equal(out[0].scale, 1);
});
