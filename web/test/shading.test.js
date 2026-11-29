import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENVIRONMENTS, MATERIAL_LIBRARY, SHADERS, SHADER_OPTIONS, checkMaterial, formatMass, massOf, newMaterial, shader } from '../src/app/shading.js';
import { VIEWPORT, ACTIONS } from '../src/app/keymap.js';

test("the manual's fourteen shader modes in its order, plus reflection analysis modes and 2026.2's curvature shaders, each with its own mode number", () => {
    assert.deepEqual(SHADERS.map(s => s.name), ['Ceramic dark', 'Metal carpaint', 'Dark shiny', 'Gradient', 'Ceramic lightbulb', 'Color matcap',
        'Black silhouette', 'Color silhouette', 'Isophote / isoangle', 'Draft angle', 'Horizontal zebra', 'Vertical zebra', 'Reflection zebra', 'Topography', 'Normal checker', 'Reflection check', 'Reflection isophote',
        'Gaussian curvature', 'Mean curvature', 'Max curvature']);
    // 14 is the custom matcap (Load Matcap), which has no button of its own here.
    assert.deepEqual(SHADERS.map(s => s.mode), [...Array.from({ length: 12 }, (_, i) => i), 18, 12, 13, 19, 20, 15, 16, 17]);
    for (const s of SHADERS) if (s.option) assert.ok(SHADER_OPTIONS[s.option], s.id);
    // The modes that show material colours, as the manual marks them.
    assert.deepEqual(SHADERS.filter(s => s.color).map(s => s.id), ['ceramic-light', 'color', 'color-silhouette']);
    assert.equal(shader('nope').id, 'ceramic-dark');
    assert.ok(ENVIRONMENTS.length >= 3);
});

test('materials carry the base parameters and are checked', () => {
    const m = newMaterial(3);
    assert.equal(m.name, 'MATERIAL 3');
    assert.deepEqual(checkMaterial(m), []);
    assert.equal(checkMaterial({ ...m, roughness: 1.5 }).length, 1);
    assert.equal(checkMaterial({ ...m, color: 'red', density: 0 }).length, 2);
    assert.equal(checkMaterial({ ...m, ior: 0.9 }).length, 1);
    // The advanced parameters start off and are checked too.
    for (const k of ['clearcoat', 'sheen', 'iridescence', 'transmission', 'thickness']) assert.equal(m[k], 0);
    assert.equal(checkMaterial({ ...m, clearcoat: 1, transmission: 0.5, sheenColor: '#ff8800' }).length, 0);
    assert.equal(checkMaterial({ ...m, sheen: 2, sheenColor: 'blue', thickness: -1 }).length, 3);
});

test('mass from volume in mm³ and density in g/cm³', () => {
    // A 60 × 40 × 50 mm steel block: 120 cm³ × 7.85 = 942 g.
    assert.equal(massOf(120000, 7.85), 942);
    assert.equal(formatMass(942), '942.00 G');
    assert.equal(formatMass(2400), '2.400 KG');
});

test('M sets a material; render and the viewport toggles are in the palette', () => {
    assert.equal(VIEWPORT.m, 'material:set');
    for (const a of ['material:set', 'material:remove', 'view:render', 'view:edges', 'view:faces', 'view:curves']) assert.ok(ACTIONS[a], a);
});

test('the material library presets are valid materials with their own names', () => {
    assert.ok(MATERIAL_LIBRARY.length >= 20);
    assert.equal(new Set(MATERIAL_LIBRARY.map(m => m.name)).size, MATERIAL_LIBRARY.length);
    for (const preset of MATERIAL_LIBRARY) assert.deepEqual(checkMaterial(newMaterial(1, { ...preset })), [], preset.name);
});

test('a material texture: an image, a positive scale, blending 0 to 1, turns within a full turn', () => {
    const m = newMaterial(1);
    assert.equal(m.texture, null);
    assert.deepEqual(checkMaterial({ ...m, texture: 'data:image/png;base64,AA', textureScale: 20, textureBlend: 1, textureRotZ: 90 }), []);
    assert.equal(checkMaterial({ ...m, texture: 'https://example.com/a.png' }).length, 1);
    assert.equal(checkMaterial({ ...m, textureScale: 0 }).length, 1);
    assert.equal(checkMaterial({ ...m, textureBlend: 2 }).length, 1);
    assert.equal(checkMaterial({ ...m, textureRotX: 400 }).length, 1);
});

test('roughness and bump maps sit beside the colour map, each an image or one of our own textures', () => {
    const m = newMaterial(1);
    assert.equal(m.roughnessTexture, null);
    assert.equal(m.bumpTexture, null);
    assert.equal(m.bumpStrength, 1);
    assert.deepEqual(checkMaterial({ ...m, roughnessTexture: 'data:image/jpeg;base64,AA', bumpTexture: 'proc:wood', bumpStrength: 4 }), []);
    assert.equal(checkMaterial({ ...m, bumpTexture: 'file:///a.png' }).length, 1);
    assert.equal(checkMaterial({ ...m, bumpStrength: -1 }).length, 1);
});

test('the library has about forty presets in every category, textured ones on our own textures', async () => {
    const { MATERIAL_CATEGORIES } = await import('../src/app/shading.js');
    const { procKind } = await import('../src/app/materialTextures.js');
    assert.ok(MATERIAL_LIBRARY.length >= 40);
    for (const c of MATERIAL_CATEGORIES) assert.ok(MATERIAL_LIBRARY.some(m => m.category === c), c);
    for (const m of MATERIAL_LIBRARY) {
        assert.ok(MATERIAL_CATEGORIES.includes(m.category), m.name);
        for (const k of ['texture', 'roughnessTexture', 'bumpTexture']) if (m[k]) assert.ok(procKind(m[k]), `${m.name} ${k}`);
    }
});
