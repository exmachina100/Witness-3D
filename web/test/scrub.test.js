import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PX_PER_STEP, scrubValue } from '../src/app/scrub.js';

test('dragging a field moves its value one step per few pixels, either way', () => {
    assert.equal(scrubValue(10, PX_PER_STEP * 3, { step: 2.5 }), 17.5);
    assert.equal(scrubValue(10, -PX_PER_STEP * 2, { step: 2.5 }), 5);
    assert.equal(scrubValue(10, PX_PER_STEP - 1, { step: 2.5 }), 10);
});

test('scrubbing stays inside min and max and keeps tidy decimals', () => {
    assert.equal(scrubValue(1, -PX_PER_STEP * 10, { step: 0.5, min: 0 }), 0);
    assert.equal(scrubValue(99, PX_PER_STEP * 10, { step: 1, max: 100 }), 100);
    assert.equal(scrubValue(0.1, PX_PER_STEP * 2, { step: 0.1 }), 0.3);
});

test('Shift scrubs a tenth of a step, Ctrl ten steps', () => {
    assert.equal(scrubValue(0, PX_PER_STEP * 3, { step: 1, fine: true }), 0.3);
    assert.equal(scrubValue(0, PX_PER_STEP * 3, { step: 1, coarse: true }), 30);
});
