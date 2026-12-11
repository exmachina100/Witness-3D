import test from 'node:test';
import assert from 'node:assert/strict';
import { bridgeMaterial, linearRgb } from '../src/app/bridgeMaterial.js';
import { newMaterial } from '../src/app/shading.js';

test('colours go as linear RGB', () => {
    assert.deepEqual(linearRgb('#ffffff'), [1, 1, 1]);
    assert.deepEqual(linearRgb('#000000'), [0, 0, 0]);
    assert.ok(Math.abs(linearRgb('#808080')[0] - 0.2158) < 1e-3);
    assert.deepEqual(linearRgb('nope'), [0.5, 0.5, 0.5]);
});

test('a material is sent as its physical values, clamped, without textures', () => {
    const m = bridgeMaterial(newMaterial(3, { name: 'CHROME', metalness: 1, roughness: 0.05, transmission: 2, texture: 'data:...' }));
    assert.equal(m.id, 3);
    assert.equal(m.name, 'CHROME');
    assert.equal(m.metalness, 1);
    assert.equal(m.roughness, 0.05);
    assert.equal(m.transmission, 1);
    assert.equal(m.ior, 1.5);
    assert.ok(!('texture' in m));
    assert.equal(bridgeMaterial(null), null);
});
