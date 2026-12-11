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

test('see-through scans carry their holes in a PNG colour file; the rest are JPEGs', async () => {
    const { SCANS } = await import('../src/app/scans.js');
    const { MATERIAL_LIBRARY } = await import('../src/app/shading.js');
    const holes = SCANS.filter(s => s.holes).map(s => s.id);
    assert.deepEqual(holes, ['perforated', 'wire-mesh', 'fine-mesh', 'expanded-metal']);
    for (const s of SCANS) assert.ok(s.color.endsWith(s.holes ? '-color.png' : '-color.jpg'), s.id);
    // The mesh presets use them; only the hex grille is still generated.
    const mesh = MATERIAL_LIBRARY.filter(m => m.category === 'MESH');
    assert.deepEqual(mesh.filter(m => !m.scan).map(m => m.name), ['HEX GRILLE']);
    for (const m of mesh.filter(m => m.scan)) assert.ok(holes.includes(m.scan), m.name);
});

test('an imported texture set joins the scans for the session and is checked', async () => {
    const { checkScanSet, clearCustomScans, customScans, newScanId, registerScan, scanOf } = await import('../src/app/scans.js');
    const px = 'data:image/jpeg;base64,AAAA';
    const id = newScanId('My Oak 2K!');
    assert.equal(id, 'set:my-oak-2k');
    const set = registerScan({ id, name: 'My oak', size: 300, color: px, normal: px, arm: px, holes: true });
    assert.equal(set.name, 'MY OAK');
    assert.equal(scanOf(id), set);
    assert.ok(set.imported && set.holes);
    assert.equal(newScanId('My Oak 2K!'), 'set:my-oak-2k-2');
    // A material may use it; one that names a set this file doesn't have is refused.
    assert.deepEqual(checkMaterial(newMaterial(1, { scan: id })), []);
    assert.equal(checkMaterial(newMaterial(1, { scan: 'set:gone' })).length, 1);
    // Wrong records: a built-in id, a web address for a picture, no size.
    assert.ok(checkScanSet({ ...set, id: 'oak' }).length);
    assert.ok(checkScanSet({ ...set, color: 'https://example.com/a.jpg' }).length);
    assert.ok(checkScanSet({ ...set, size: 0 }).length);
    assert.throws(() => registerScan({ ...set, normal: null }));
    assert.deepEqual(customScans().map(s => s.id), [id]);
    clearCustomScans();
    assert.equal(scanOf(id), null);
});

test("an imported set's pictures are read for export without fetch", async () => {
    const { clearCustomScans, dataUrlBytes, loadScanBytes, registerScan, scanBytes } = await import('../src/app/scans.js');
    const px = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 7]).toString('base64')}`;
    assert.deepEqual([...dataUrlBytes(px)], [0xff, 0xd8, 7]);
    assert.equal(dataUrlBytes('./scans/oak-color.jpg'), null);
    registerScan({ id: 'set:bytes', name: 'B', size: 100, color: px, normal: px, arm: px });
    await loadScanBytes('set:bytes');
    assert.equal(scanBytes(px)[2], 7);
    clearCustomScans();
});
