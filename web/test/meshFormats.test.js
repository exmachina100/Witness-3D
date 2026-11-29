// glTF (.glb) and 3MF mesh export: the files' structure, units and axes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, to3mf, toGlb, weld, zipStored } from '../src/meshExport.js';

// A 10 mm cube in model axes (y up), meshed face by face so corners repeat, as the backends do.
function cube() {
    const positions = [], indices = [];
    const quad = (a, b, c, d) => { const o = positions.length / 3; positions.push(...a, ...b, ...c, ...d); indices.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    const p = (x, y, z) => [x * 10, y * 10, z * 10];
    quad(p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0)); quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1));
    quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)); quad(p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), p(1, 1, 0));
    quad(p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0)); quad(p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1));
    return { name: 'SOLID 1', positions, indices, color: '#ff4d00' };
}

test('the zip checksum is the standard CRC-32', () => {
    assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('a glb has its header, JSON and binary chunks, in metres', () => {
    const glb = toGlb([cube()]), dv = new DataView(glb.buffer);
    assert.equal(dv.getUint32(0, true), 0x46546c67);
    assert.equal(dv.getUint32(4, true), 2);
    assert.equal(dv.getUint32(8, true), glb.length);
    const jsonLength = dv.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)));
    assert.equal(json.meshes.length, 1);
    const position = json.accessors[json.meshes[0].primitives[0].attributes.POSITION];
    assert.equal(position.count, 36);
    assert.deepEqual(position.max, [0.01, 0.01, 0.01]);
    assert.equal(dv.getUint32(20 + jsonLength + 4, true), 0x004e4942);
    assert.equal(dv.getUint32(20 + jsonLength, true), json.buffers[0].byteLength);
    // The orange, linear: 1, ~0.074, 0.
    const [r, g, b] = json.materials[0].pbrMetallicRoughness.baseColorFactor;
    assert.ok(r === 1 && Math.abs(g - 0.0742) < 1e-3 && b === 0);
});

test('a welded cube has eight corners and twelve triangles', () => {
    const w = weld(cube());
    assert.equal(w.positions.length, 24);
    assert.equal(w.indices.length, 36);
});

test('a 3mf is a zip with the model in millimetres, z up', () => {
    const bytes = to3mf([cube()]), dv = new DataView(bytes.buffer);
    assert.equal(dv.getUint32(0, true), 0x04034b50);
    const end = bytes.length - 22;
    assert.equal(dv.getUint32(end, true), 0x06054b50);
    assert.equal(dv.getUint16(end + 10, true), 3);
    const text = new TextDecoder().decode(bytes);
    assert.match(text, /unit="millimeter"/);
    assert.match(text, /displaycolor="#FF4D00"/);
    assert.equal((text.match(/<vertex /g) || []).length, 8);
    assert.equal((text.match(/<triangle /g) || []).length, 12);
    // Model y (up) is the file's z.
    assert.match(text, /<vertex x="0" y="0" z="10"\/>/);
    assert.ok(zipStored({ a: 'b' }).length === 22 + 30 + 1 + 1 + 46 + 1);
});

const glbJson = glb => { const dv = new DataView(glb.buffer), n = dv.getUint32(12, true); return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + n))); };

test('a glb carries the whole material: extensions, box UVs and our textures as PNGs', async () => {
    const { newMaterial } = await import('../src/app/shading.js');
    const mat = newMaterial(1, { name: 'CARBON', color: '#9a9aa0', roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04, texture: 'proc:carbon', roughnessTexture: 'proc:carbon', bumpTexture: 'proc:carbon', textureScale: 5 });
    const glb = toGlb([{ ...cube(), color: mat.color, roughness: mat.roughness, metalness: 0, mat }]), json = glbJson(glb);
    const m = json.materials[0];
    assert.equal(m.name, 'CARBON');
    assert.deepEqual(m.extensions.KHR_materials_clearcoat, { clearcoatFactor: 1, clearcoatRoughnessFactor: 0.04 });
    assert.deepEqual(json.extensionsUsed, ['KHR_materials_clearcoat']);
    assert.equal(json.images.length, 3);
    for (const k of [m.pbrMetallicRoughness.baseColorTexture, m.pbrMetallicRoughness.metallicRoughnessTexture, m.normalTexture]) assert.ok(json.textures[k.index]);
    // Every view starts 4-byte aligned, and each image is a PNG.
    for (const v of json.bufferViews) assert.equal(v.byteOffset % 4, 0);
    const bin = 20 + new DataView(glb.buffer).getUint32(12, true) + 8;
    for (const img of json.images) assert.deepEqual([...glb.subarray(bin + json.bufferViews[img.bufferView].byteOffset, bin + json.bufferViews[img.bufferView].byteOffset + 4)], [137, 80, 78, 71]);
    // UVs: a 10 mm face at 5 mm per repeat spans two repeats.
    const uv = json.accessors[json.meshes[0].primitives[0].attributes.TEXCOORD_0];
    assert.equal(uv.count, 36);
    const view = json.bufferViews[uv.bufferView], f = new Float32Array(glb.buffer.slice(bin + view.byteOffset, bin + view.byteOffset + view.byteLength));
    const us = [...f].filter((_, i) => i % 2 === 0);
    assert.ok(Math.abs(Math.max(...us) - Math.min(...us) - 2) < 1e-5);
});

test('a glb material without maps has no UVs or images; glass carries transmission, volume and IOR', async () => {
    const { newMaterial } = await import('../src/app/shading.js');
    const mat = newMaterial(1, { name: 'GLASS', roughness: 0, ior: 1.52, transmission: 1, thickness: 2 });
    const json = glbJson(toGlb([{ ...cube(), mat }]));
    assert.equal(json.images, undefined);
    assert.equal(json.meshes[0].primitives[0].attributes.TEXCOORD_0, undefined);
    const e = json.materials[0].extensions;
    assert.deepEqual(e.KHR_materials_transmission, { transmissionFactor: 1 });
    assert.deepEqual(e.KHR_materials_volume, { thicknessFactor: 0.002 });
    assert.deepEqual(e.KHR_materials_ior, { ior: 1.52 });
});

test('a 3mf names metal and roughness in the materials extension, and opacity as alpha', () => {
    const text = new TextDecoder().decode(to3mf([{ ...cube(), metalness: 1, roughness: 0.05, opacity: 0.5 }]));
    assert.match(text, /<m:pbmetallic name="SOLID 1" metallicness="1" roughness="0.05"\/>/);
    assert.match(text, /displaycolor="#FF4D0080"/);
    assert.match(text, /<basematerials id="1" displaypropertiesid="3">/);
});
