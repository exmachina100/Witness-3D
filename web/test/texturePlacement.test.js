import test from 'node:test';
import assert from 'node:assert/strict';
import { placeUV, placeTriangle, projectionIndex } from '../src/texturePlacement.js';
import { checkMaterial, newMaterial } from '../src/app/shading.js';

const near = (a, b) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-9, `${a} vs ${b}`));

test('box mapping picks the axis the face looks along, one repeat per scale', () => {
    const m = newMaterial(1, { textureScale: 10 });
    near(placeUV([20, 5, 30], [0, 0, 1], m), [2, 0.5]);
    near(placeUV([20, 5, 30], [1, 0, 0], m), [3, 0.5]);
});

test('offset moves the map in millimetres', () => {
    const m = newMaterial(1, { textureScale: 10, textureOffsetX: 5, textureProjection: 'planar' });
    near(placeUV([0, 0, 0], [0, 0, 1], m), [0.5, 0]);
});

test('cylindrical wraps around Z keeping arc length; seams stay on one turn', () => {
    const m = newMaterial(1, { textureScale: 1, textureProjection: 'cylindrical' });
    near(placeUV([10, 0, 3], [1, 0, 0], m), [0, 3]);
    near(placeUV([0, 10, 0], [0, 1, 0], m), [Math.PI / 2 * 10, 0]);
    const tri = placeTriangle([[-10, 0.1, 0], [-10, -0.1, 0], [-10, 0, 1]], [-1, 0, 0], m);
    assert.ok(Math.abs(tri[0][0] - tri[1][0]) < 1, JSON.stringify(tri));
});

test('projection is checked and numbered for the shader', () => {
    assert.deepEqual(checkMaterial(newMaterial(1)), []);
    assert.ok(checkMaterial(newMaterial(1, { textureProjection: 'cubic' })).length);
    assert.equal(projectionIndex('spherical'), 3);
    assert.equal(projectionIndex(undefined), 0);
});
