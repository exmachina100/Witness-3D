import test from 'node:test';
import assert from 'node:assert/strict';
import { LIGHTING_PRESETS, BACKGROUNDS, lightingScene, presetId } from '../src/app/lighting.js';
import { ENVIRONMENTS } from '../src/app/shading.js';

test('every lighting preset builds a scene with something that glows', () => {
    for (const p of LIGHTING_PRESETS) {
        let meshes = 0;
        lightingScene(p.id).traverse(o => { if (o.isMesh) meshes++; });
        assert.ok(meshes > 0, p.id);
    }
});

test('old rig names and unknown ids map to presets', () => {
    assert.equal(presetId('neutral'), 'studio');
    assert.equal(presetId('strip'), 'strip');
    assert.equal(presetId('nope'), 'studio');
});

test('the model window lists the shared presets and three backgrounds', () => {
    assert.equal(ENVIRONMENTS, LIGHTING_PRESETS);
    assert.deepEqual(BACKGROUNDS.map(b => b.id), ['plain', 'gradient', 'environment']);
});
