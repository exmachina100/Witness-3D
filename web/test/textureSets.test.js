import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { armMeans, classifyMap, glbMaterialImages, packSet, planSet, usablePlan } from '../src/textureSets.js';
import { zipEntries, zipFile } from '../src/zipRead.js';
import { crc32, zipStored } from '../src/meshExport.js';

test('file names of Material Maker, ambientCG, Poly Haven and Substance exports give their maps', () => {
    const cases = {
        // ambientCG
        'Metal009_1K-JPG_Color.jpg': 'color', 'Metal009_1K-JPG_NormalGL.jpg': 'normal', 'Metal009_1K-JPG_NormalDX.jpg': 'normalDX',
        'Metal009_1K-JPG_Roughness.jpg': 'roughness', 'Metal009_1K-JPG_Metalness.jpg': 'metalness', 'Fence001_1K-JPG_Opacity.jpg': 'opacity',
        'Bricks059_2K-PNG_AmbientOcclusion.png': 'ao', 'Bricks059_2K-PNG_Displacement.png': 'height',
        // Poly Haven
        'oak_veneer_01_diff_1k.jpg': 'color', 'oak_veneer_01_nor_gl_1k.jpg': 'normal', 'oak_veneer_01_nor_dx_1k.jpg': 'normalDX',
        'oak_veneer_01_rough_1k.jpg': 'roughness', 'oak_veneer_01_arm_1k.jpg': 'arm', 'oak_veneer_01_disp_1k.png': 'height',
        // Material Maker
        'bricks_albedo.png': 'color', 'bricks_metallic.png': 'metalness', 'bricks_roughness.png': 'roughness', 'bricks_normal.png': 'normal',
        'bricks_ao.png': 'ao', 'bricks_depth.png': 'height', 'bricks_emission.png': 'emission', 'bricks_orm.png': 'orm',
        // Substance, Quixel and others
        'Wood_BaseColor.png': 'color', 'Wood_Base_Color.png': 'color', 'wood-Normal-OpenGL.png': 'normal', 'wood_Normal_DirectX.png': 'normalDX',
        'Wood_Glossiness.png': 'gloss', 'wood_occlusionRoughnessMetallic.png': 'orm', 'leaf_alpha.png': 'opacity', 'photo.jpg': null,
    };
    for (const [name, role] of Object.entries(cases)) assert.equal(classifyMap(name), role, name);
});

test('a set is planned from its file names: one file a role, and the name they share', () => {
    const plan = planSet(['Metal009_1K-JPG_Color.jpg', 'Metal009_1K-JPG_NormalGL.jpg', 'Metal009_1K-JPG_NormalDX.jpg', 'Metal009_1K-JPG_Roughness.jpg', 'Metal009.usda', 'Metal009_1K-JPG.png']);
    assert.deepEqual(Object.keys(plan.roles).sort(), ['color', 'normal', 'normalDX', 'roughness']);
    assert.equal(plan.name, 'Metal009');
    assert.ok(usablePlan(plan));
    // A lone picture with no telling name is the colour.
    assert.equal(planSet(['photo.jpg']).roles.color, 'photo.jpg');
    assert.ok(!usablePlan(planSet(['readme.txt'])));
});

const flat = (w, rgba) => ({ width: w, height: w, data: Uint8ClampedArray.from({ length: w * w * 4 }, (_, i) => rgba[i % 4]) });

test('maps are packed into colour, OpenGL normal and ARM, with neutral values where a map is missing', () => {
    const p = packSet({ color: flat(2, [200, 100, 50, 255]), normalDX: flat(2, [128, 200, 255, 255]), roughness: flat(2, [80, 80, 80, 255]) }, { size: 4 });
    assert.deepEqual([...p.color.data.slice(0, 4)], [200, 100, 50, 255]);
    // DirectX green is flipped to OpenGL.
    assert.deepEqual([...p.normal.data.slice(0, 4)], [128, 55, 255, 255]);
    // No AO and no metalness: both full, so the material's own values apply.
    assert.deepEqual([...p.arm.data.slice(0, 4)], [255, 80, 255, 255]);
    assert.equal(p.arm.width, 2);
    assert.equal(p.holes, false);
    assert.deepEqual(armMeans(p.arm), { roughness: 80 / 255, metalness: 1 });
    // Nothing but a roughness: white colour and a flat normal.
    const q = packSet({ gloss: flat(2, [255, 255, 255, 255]) }, { size: 2 });
    assert.deepEqual([...q.color.data.slice(0, 4)], [255, 255, 255, 255]);
    assert.deepEqual([...q.normal.data.slice(0, 4)], [128, 128, 255, 255]);
    assert.equal(q.arm.data[1], 0);
    // An unnamed normal can be flipped by hand.
    assert.equal(packSet({ normal: flat(2, [128, 200, 255, 255]) }, { size: 2, flipNormal: true }).normal.data[1], 55);
});

test('an opacity map cuts holes; packed pictures are read as AO, roughness, metalness', () => {
    const op = flat(2, [255, 255, 255, 255]);
    op.data.set([0, 0, 0, 255], 0);
    const p = packSet({ color: flat(2, [10, 20, 30, 255]), opacity: op, orm: flat(2, [40, 50, 60, 255]) }, { size: 2 });
    assert.equal(p.holes, true);
    assert.deepEqual([p.color.data[3], p.color.data[7]], [0, 255]);
    assert.deepEqual([...p.arm.data.slice(0, 3)], [40, 50, 60]);
    // A glTF without an occlusion texture: red is not AO.
    assert.equal(packSet({ orm: flat(2, [40, 50, 60, 255]), noAo: true }, { size: 2 }).arm.data[0], 255);
});

test('a zip is read back, stored or deflated', async () => {
    const stored = zipStored({ 'a/Color.jpg': new Uint8Array([1, 2, 3]), 'b.txt': 'hello' });
    const entries = zipEntries(stored);
    assert.deepEqual(entries.map(e => e.name), ['a/Color.jpg', 'b.txt']);
    assert.deepEqual([...await zipFile(stored, entries[0])], [1, 2, 3]);
    // The same archive with its second file deflated.
    const body = new TextEncoder().encode('hello hello hello hello'), packed = deflateRawSync(body);
    const name = new TextEncoder().encode('t.txt');
    const local = new Uint8Array(30 + name.length + packed.length), l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true); l.setUint16(8, 8, true); l.setUint32(14, crc32(body), true); l.setUint32(18, packed.length, true); l.setUint32(22, body.length, true); l.setUint16(26, name.length, true);
    local.set(name, 30); local.set(packed, 30 + name.length);
    const dir = new Uint8Array(46 + name.length), d = new DataView(dir.buffer);
    d.setUint32(0, 0x02014b50, true); d.setUint16(10, 8, true); d.setUint32(20, packed.length, true); d.setUint32(24, body.length, true); d.setUint16(28, name.length, true); dir.set(name, 46);
    const end = new Uint8Array(22), e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, 1, true); e.setUint16(10, 1, true); e.setUint32(12, dir.length, true); e.setUint32(16, local.length, true);
    const zip = new Uint8Array([...local, ...dir, ...end]);
    const [entry] = zipEntries(zip);
    assert.equal(new TextDecoder().decode(await zipFile(zip, entry)), 'hello hello hello hello');
    assert.throws(() => zipEntries(new Uint8Array(40)), /Not a zip/);
});

test('the pictures of a GLB material are found', async () => {
    const { toGlb } = await import('../src/meshExport.js');
    const { SCANS, setScanBytes } = await import('../src/app/scans.js');
    const sc = SCANS[0];
    setScanBytes(sc.color, new Uint8Array([0xff, 0xd8, 1])); setScanBytes(sc.normal, new Uint8Array([0xff, 0xd8, 2])); setScanBytes(sc.arm, new Uint8Array([0xff, 0xd8, 3]));
    const glb = toGlb([{ name: 'A', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], color: '#ffffff', roughness: 1, metalness: 1, opacity: 1, mat: { scan: sc.id, textureScale: 100 } }]);
    const found = glbMaterialImages(glb);
    assert.deepEqual(Object.keys(found.roles).sort(), ['color', 'normal', 'orm']);
    assert.equal(found.roles.color.bytes[2], 1);
    assert.equal(found.roles.orm.bytes[2], 3);
    assert.equal(found.roles.color.mime, 'image/jpeg');
    assert.equal(glbMaterialImages(new Uint8Array(30)), null);
});
