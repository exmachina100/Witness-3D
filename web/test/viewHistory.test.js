import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ViewHistory, sameView } from '../src/app/viewHistory.js';

const at = x => ({ position: [x, 0, 100], target: [x, 0, 0], up: [0, 1, 0], zoom: 1 });

test('sameView tolerates tiny drift only', () => {
    assert.ok(sameView(at(0), at(0.01)));
    assert.ok(!sameView(at(0), at(5)));
    assert.ok(!sameView(at(0), { ...at(0), zoom: 2 }));
});

test('a rest in a new place records the place left; back returns without recording', () => {
    const h = new ViewHistory({ restMs: 100 });
    h.note(at(0), 0);
    h.note(at(10), 10);           // moving
    h.note(at(10), 50);           // not rested yet
    assert.equal(h.canGoBack, false);
    h.note(at(10), 200);          // rested
    assert.equal(h.canGoBack, true);
    h.note(at(20), 210); h.note(at(20), 400);
    assert.equal(h.stack.length, 2);
    assert.deepEqual(h.back().position, [10, 0, 100]);
    h.note(at(10), 410); h.note(at(10), 600);   // arrived back: not a new step
    assert.equal(h.stack.length, 1);
    h.note(at(30), 610); h.note(at(30), 800);   // a real move after the return is recorded
    assert.equal(h.stack.length, 2);
    assert.deepEqual(h.stack[1].position, [10, 0, 100]);
});

test('the stack is capped', () => {
    const h = new ViewHistory({ restMs: 1, limit: 3 });
    let t = 0;
    for (let i = 0; i < 10; i++) { h.note(at(i * 10), t += 5); h.note(at(i * 10), t += 5); }
    assert.equal(h.stack.length, 3);
});
