import test from 'node:test';
import assert from 'node:assert/strict';
import { recipeLayout, recipeSvg } from '../src/recipeView.js';

const links = [
    { id: 1, kind: 'form', out: { body: 5 }, ins: [{ curve: [1] }, { curve: [2] }], options: {} },
    { id: 2, kind: 'edge-match', out: { body: 6 }, ins: [{ body: 5 }], options: { continuity: 'G2' } },
];

test('objects and recipes alternate in columns, inputs first', () => {
    const L = recipeLayout(links, { nameOf: k => k.toUpperCase(), kindName: k => k });
    const col = k => L.objects.find(o => o.key === k).col;
    assert.equal(col('c:1'), 0);
    assert.equal(col('c:2'), 0);
    assert.equal(col('b:5'), 2);
    assert.equal(col('b:6'), 4);
    assert.deepEqual(L.recipes.map(r => r.col), [1, 3]);
    assert.equal(L.cols, 5);
    assert.equal(L.rows, 2);
    assert.ok(L.objects.find(o => o.key === 'b:5').made);
    assert.ok(!L.objects.find(o => o.key === 'c:1').made);
});

test('curve chains name the curve that is there now', () => {
    const L = recipeLayout([{ id: 1, kind: 'form', out: { body: 2 }, ins: [{ curve: [3, 9] }] }], { exists: id => id === 3 });
    assert.equal(L.objects[0].key, 'c:3');
});

test('svg carries a node per object and recipe and escapes names', () => {
    const svg = recipeSvg(recipeLayout(links, { nameOf: k => `<${k}>` }));
    assert.equal((svg.match(/data-key=/g) || []).length, 4);
    assert.equal((svg.match(/data-link=/g) || []).length, 2);
    assert.equal((svg.match(/class="rv-wire"/g) || []).length, 5);
    assert.ok(svg.includes('&lt;b:5&gt;'));
    assert.ok(svg.includes('>G2<'));
});

test('an empty graph still lays out', () => {
    const L = recipeLayout([]);
    assert.equal(L.cols, 0);
    assert.ok(recipeSvg(L).startsWith('<svg'));
});
