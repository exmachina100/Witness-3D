import test from 'node:test';
import assert from 'node:assert/strict';
import { makePack, readPack, rememberPack, PACK_FORMAT } from '../src/app/assetPacks.js';

test('an asset pack written and read back', () => {
    const text = makePack('Knobs', [{ name: 'KNOB', step: 'ISO-10303-21;', thumb: 'data:image/png;base64,AA' }, { name: 'CAP', step: 'ISO-10303-21;' }], ['ui']);
    const pack = readPack(text);
    assert.equal(pack.name, 'Knobs');
    assert.deepEqual(pack.tags, ['ui']);
    assert.deepEqual(pack.assets.map(a => a.name), ['KNOB', 'CAP']);
    assert.equal(pack.assets[0].thumb, 'data:image/png;base64,AA');
    assert.equal(JSON.parse(text).format, PACK_FORMAT);
});

test('bad packs are refused with a reason', () => {
    assert.throws(() => makePack('', [{ name: 'A', step: 'x' }]), /needs a name/);
    assert.throws(() => makePack('P', []), /no assets/);
    assert.throws(() => readPack('not json'), /not an asset pack/);
    assert.throws(() => readPack(JSON.stringify({ format: 'other' })), /not an asset pack/);
    assert.throws(() => readPack(JSON.stringify({ format: PACK_FORMAT, version: 2, assets: [] })), /newer/);
    assert.throws(() => readPack(JSON.stringify({ format: PACK_FORMAT, version: 1, assets: [{ name: 'A' }] })), /no assets/);
});

test('recent packs: newest first, one entry per name, capped', () => {
    let r = [];
    for (const n of ['A', 'B', 'A', 'C']) r = rememberPack(r, { name: n, assets: [{ name: `${n}1` }] }, 2);
    assert.deepEqual(r.map(p => p.name), ['C', 'A']);
    assert.deepEqual(r[0].assets, ['C1']);
});

test('a pack carries group assets whose parts are all in it, and drops the rest', async () => {
    const { makePack, readPack } = await import('../src/app/assetPacks.js');
    const assets = [{ name: 'LAMP__P1', step: 'a' }, { name: 'LAMP__P2', step: 'b' }];
    const text = makePack('P', assets, [], { LAMP: ['LAMP__P1', 'LAMP__P2'], GONE: ['X__P1'] }, { LAMP: 'data:image/png;base64,AA', GONE: 'z' });
    const pack = readPack(text);
    assert.deepEqual(pack.groups, { LAMP: ['LAMP__P1', 'LAMP__P2'] });
    assert.deepEqual(Object.keys(pack.groupThumbs), ['LAMP']);
    assert.deepEqual(readPack(makePack('Q', assets)).groups, {});
});
