import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CIRCLE_RHO, conicTension } from '../src/conicTension.js';

test('Conic at Tension 0.5 is the plain round; either side runs on to rho 0.05 and 0.95', () => {
    assert.deepEqual(conicTension(0.5), { shape: 'round', tension: 0.5 });
    const lo = conicTension(0.05), hi = conicTension(0.95);
    assert.equal(lo.shape, 'conic');
    assert.ok(Math.abs(lo.tension - 0.05) < 1e-12 && Math.abs(hi.tension - 0.95) < 1e-12);
    // Continuous through the circle's rho, and rising.
    assert.ok(Math.abs(conicTension(0.5 - 1e-6).tension - CIRCLE_RHO) < 1e-5);
    assert.ok(Math.abs(conicTension(0.5 + 1e-6).tension - CIRCLE_RHO) < 1e-5);
    assert.ok(conicTension(0.3).tension < conicTension(0.7).tension);
});
