import test from 'node:test';
import assert from 'node:assert/strict';
import { AMBIENTCG } from '../src/app/materials/ambientcgIndex.js';
import { entryOf, kindOf, kindsOf, searchOnline, thumbUrl, mapUrls, onlineSetId, DEFAULT_SIZE, AMBIENTCG_HOST } from '../src/ambientcg.js';
import { planSet, usablePlan } from '../src/textureSets.js';
import { checkScanSet } from '../src/app/scans.js';

test('the bundled ambientCG list is well formed', () => {
    assert.ok(AMBIENTCG.length > 1500);
    const ids = new Set();
    for (const r of AMBIENTCG) {
        assert.match(r[0], /^[A-Za-z0-9]+$/);
        assert.ok(!ids.has(r[0]), `${r[0]} twice`); ids.add(r[0]);
        assert.equal(typeof r[1], 'string');
        assert.ok(Number.isInteger(r[2]) && r[2] >= 0);
        assert.match(r[3], /^c[nrmao]*$/);
    }
});

test('kinds come from ids', () => {
    assert.equal(kindOf('Bricks059'), 'BRICKS');
    assert.equal(kindOf('WoodFloor012A'), 'WOOD FLOOR');
    assert.ok(kindsOf(AMBIENTCG).includes('MARBLE'));
});

test('search matches every word in id, title or tags, by kind, in pages', () => {
    const all = searchOnline(AMBIENTCG, { kind: 'BRICKS', limit: 10 });
    assert.equal(all.items.length, 10);
    assert.ok(all.total > 50 && all.items.every(e => e.kind === 'BRICKS'));
    const next = searchOnline(AMBIENTCG, { kind: 'BRICKS', limit: 10, offset: 10 });
    assert.notEqual(next.items[0].id, all.items[0].id);
    const red = searchOnline(AMBIENTCG, { query: 'bricks red' });
    assert.ok(red.total > 0 && red.total < all.total);
    assert.equal(searchOnline(AMBIENTCG, { query: 'zzzz-nothing' }).total, 0);
});

test('an unmeasured material takes the default size', () => {
    assert.equal(entryOf(['X001', 'X 001', 0, 'cnr', '']).size, DEFAULT_SIZE);
    const e = entryOf(['Bricks059', 'Bricks 059', 1050, 'cnra', 'red wall']);
    assert.equal(e.size, 1050); assert.ok(e.measured);
});

test('addresses stay on the picture host and take only plain ids', () => {
    assert.ok(thumbUrl('Bricks059').startsWith(`${AMBIENTCG_HOST}/file/ambientCG-Web/media/thumbnail/128-JPG-242424/Bricks059.jpg`));
    assert.throws(() => thumbUrl('../x'));
    assert.throws(() => mapUrls({ id: 'a/b', maps: 'c' }));
    const maps = mapUrls(entryOf(['Fence007A', 'Fence 007 A', 0, 'cnrmo', '']));
    assert.deepEqual(maps.map(m => m.name), ['Fence007A_Color.jpg', 'Fence007A_NormalDX.jpg', 'Fence007A_Roughness.jpg', 'Fence007A_Metalness.jpg', 'Fence007A_Opacity.jpg']);
    assert.ok(maps.every(m => m.url.startsWith(`${AMBIENTCG_HOST}/`)));
});

test('the map names are ones Import texture set recognises', () => {
    const plan = planSet(mapUrls(entryOf(['Fence007A', 'F', 0, 'cnrmao', ''])).map(m => m.name));
    assert.ok(usablePlan(plan));
    for (const role of ['color', 'normalDX', 'roughness', 'metalness', 'ao', 'opacity']) assert.ok(plan.roles[role], role);
});

test('an online set id is a valid imported-set id', () => {
    const px = 'data:image/jpeg;base64,AAAA';
    assert.equal(onlineSetId('Bricks059'), 'set:acg-bricks059');
    assert.deepEqual(checkScanSet({ id: onlineSetId('Bricks059'), name: 'BRICKS 059', size: 1050, color: px, normal: px, arm: px }), []);
});
