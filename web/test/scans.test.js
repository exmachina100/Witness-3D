import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCANS, scanOf, scanGain, setScanBytes } from '../src/app/scans.js';
import { MATERIAL_LIBRARY, checkMaterial, newMaterial } from '../src/app/shading.js';
import { toGlb } from '../src/meshExport.js';

test('every scanned set has its three files and a real size', () => {
    assert.ok(SCANS.length >= 20);
    for (const s of SCANS) {
        for (const u of [s.color, s.normal, s.arm]) assert.ok(readFileSync(fileURLToPath(u)).length > 1000, u);
        assert.ok(s.size > 0 && ['Poly Haven', 'ambientCG'].includes(s.source));
    }
    assert.equal(scanGain(scanOf('linen')), 1.25);
    assert.equal(scanGain(scanOf('oak')), 1);
});

test('library presets that use scans check out, and wrong ids are refused', () => {
    const scanned = MATERIAL_LIBRARY.filter(m => m.scan);
    assert.ok(scanned.length >= 20);
    for (const m of scanned) {
        assert.ok(scanOf(m.scan), m.name);
        assert.deepEqual(checkMaterial(newMaterial(0, m)), [], m.name);
        assert.equal(m.texture ?? null, null, `${m.name} has no generated colour map`);
    }
    assert.ok(checkMaterial(newMaterial(0, { scan: 'nope' })).some(e => /scan must be/.test(e)));
    // The older generated textures are still there for the presets without a scan.
    assert.ok(MATERIAL_LIBRARY.some(m => /^proc:/.test(m.bumpTexture ?? '')));
});

test('GLB embeds a scan as colour, normal, metallicRoughness and occlusion with UVs', () => {
    const s = scanOf('oak');
    for (const u of [s.color, s.normal, s.arm]) setScanBytes(u, new Uint8Array(readFileSync(fileURLToPath(u))));
    const mat = newMaterial(1, MATERIAL_LIBRARY.find(m => m.name === 'OAK'));
    const positions = [0, 0, 0, 10, 0, 0, 0, 10, 0], indices = [0, 1, 2], normals = [0, 0, 1, 0, 0, 1, 0, 0, 1];
    const glb = toGlb([{ name: 'a', positions, indices, normals, color: mat.color, roughness: mat.roughness, metalness: mat.metalness, mat }]);
    const len = new DataView(glb.buffer).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len)));
    const m = json.materials[0];
    assert.ok(m.pbrMetallicRoughness.baseColorTexture && m.pbrMetallicRoughness.metallicRoughnessTexture && m.normalTexture && m.occlusionTexture);
    assert.equal(m.occlusionTexture.index, m.pbrMetallicRoughness.metallicRoughnessTexture.index);
    assert.equal(json.images.length, 3);
    assert.ok(json.images.every(i => i.mimeType === 'image/jpeg'));
    assert.ok(json.meshes[0].primitives[0].attributes.TEXCOORD_0 != null);
});
