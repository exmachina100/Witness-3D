import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOKS, SECTIONS, scrubText, scrubValue } from '../src/app/renderPanel.js';
import { steProblems } from '../src/app/ste.js';

test('scrub fields: drag over two widths covers the whole range, on the step, inside the limits', () => {
    assert.equal(scrubValue(0, 200, 100, 0, 1, 0.05), 1);
    assert.equal(scrubValue(0, 100, 100, 0, 1, 0.05), 0.5);
    assert.equal(scrubValue(0.5, -1000, 100, 0, 1, 0.05), 0);
    assert.equal(scrubValue(0, 10, 100, 0, 1, 0.05, true), 0); // Shift: fine steps
    assert.equal(scrubValue(2000, 50, 100, 2000, 10000, 50), 4000);
});

test('scrub fields show the value with the step\'s decimals and the unit', () => {
    assert.equal(scrubText(36.9, 0.5, '°'), '36.9°');
    assert.equal(scrubText(1, 0.05), '1.00');
    assert.equal(scrubText(6600, 50, 'K'), '6600K');
});

test('every look sets only controls the panel has, and its words are Simplified Technical English', () => {
    const known = new Set(['env', ...SECTIONS.flatMap(s => s.ids)]);
    assert.ok(LOOKS.length >= 4);
    for (const l of LOOKS) {
        for (const k of Object.keys(l.set)) assert.ok(known.has(k), `${l.id}: ${k}`);
        assert.deepEqual(steProblems(`${l.name}. ${l.use}`), [], l.id);
    }
    assert.equal(new Set(LOOKS.map(l => l.id)).size, LOOKS.length);
});
