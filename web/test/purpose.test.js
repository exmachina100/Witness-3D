import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PURPOSE, keptValues, purposeFit, withRecent } from '../src/app/purpose.js';

test('a command is found by what it does', () => {
    assert.equal(purposeFit('round corner', 'tool:fillet'), 1);
    assert.equal(purposeFit('Round Corners', 'tool:fillet'), 1);
    assert.equal(purposeFit('make hollow', 'tool:shell'), 0.5);
    assert.equal(purposeFit('hollow', 'tool:shell'), 1);
    assert.equal(purposeFit('round corner', 'tool:box'), 0);
    assert.equal(purposeFit('', 'tool:fillet'), 0);
    assert.equal(purposeFit('spin video', 'export:turntable'), 1);
    // Purpose words are plain lower-case words.
    for (const [k, v] of Object.entries(PURPOSE)) assert.match(v, /^[a-z0-9 ]+$/, k);
});

test('recent commands: newest first, no repeats, six at most', () => {
    let r = [];
    for (const a of ['a', 'b', 'c', 'a', 'd', 'e', 'f', 'g']) r = withRecent(r, a);
    assert.deepEqual(r, ['g', 'f', 'e', 'd', 'a', 'c']);
});

test('only the fields the user changed are kept for the next start', () => {
    const kept = keptValues({ 'fc-r': '2' }, { 'fc-r': '0', 'blend-angle': '0', n: '4' }, { 'fc-r': '5', 'blend-angle': '0', n: '', extra: '9' });
    assert.deepEqual(kept, { 'fc-r': '5' });
    assert.deepEqual(keptValues(undefined, { a: '1' }, { a: '1' }), {});
});
