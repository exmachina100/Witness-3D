import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { steProblems, MAX_WORDS } from '../src/app/ste.js';

test('steProblems finds long sentences, words with an approved alternative and contractions', () => {
    assert.deepEqual(steProblems('Select a flat face or a closed curve.'), []);
    assert.ok(steProblems('Pick a face').some(p => p.includes('select')));
    assert.ok(steProblems("It doesn't fit").some(p => p.includes('contraction')));
    assert.ok(steProblems(Array(MAX_WORDS + 2).fill('word').join(' ')).some(p => p.includes('words')));
});

// The panels that follow the rules: every tooltip, label and message in them is checked.
test('the Pattern, Variables and History text follows the writing rules', () => {
    const src = readFileSync(new URL('../src/app/App.js', import.meta.url), 'utf8');
    const part = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); };
    const parts = [
        part('<div class="sec ptn" data-panel="pattern"', '<div class="sec" data-panel="face-array"'),
        part('  function startPattern() {', '  function startFaceArray() {'),
        part('<div class="list vars-tab"', '<div class="list mats-tab"'),
        part('  function renderHistoryRows() {', '  function tab(name) {'),
        part('  function syncState() {', '  function showSync() {'),
    ];
    const found = [];
    for (const p of parts) {
        for (const m of p.matchAll(/(?:title|aria-label)="([^"]*)"/g)) found.push(m[1]);
        for (const m of p.matchAll(/(?:toast\(|text: |textContent = |title = )[`']([^`']*)[`']/g)) found.push(m[1]);
        for (const m of p.matchAll(/\['[a-z]+', '[^']+', '([^']+)', '[\d.]+', '[\d.]+'/g)) found.push(m[1]);
    }
    assert.ok(found.length > 60, `only ${found.length} strings found`);
    const bad = found.map(t => [t, steProblems(t)]).filter(([, p]) => p.length);
    assert.deepEqual(bad, []);
});
