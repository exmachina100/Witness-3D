import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NonProp, NP_PX_PER_DOUBLE, NP_MAX } from '../src/app/nonProp.js';

test('drag stretches H with x and V with -y; modes pick one axis', () => {
  const n = new NonProp();
  n.drag(NP_PX_PER_DOUBLE, -NP_PX_PER_DOUBLE);
  assert.ok(Math.abs(n.h - 2) < 1e-9 && Math.abs(n.v - 2) < 1e-9);
  n.drag(NP_PX_PER_DOUBLE, 0, 'v');
  assert.ok(Math.abs(n.h - 2) < 1e-9);
  n.drag(0, NP_PX_PER_DOUBLE, 'h');
  assert.ok(Math.abs(n.v - 2) < 1e-9);
  n.drag(1e6, 0);
  assert.equal(n.h, NP_MAX);
});

test('reset keeps the ratio, toggle brings it back', () => {
  const n = new NonProp();
  assert.deepEqual(n.toggle(), { h: 1, v: 4 });
  n.set(1, 3);
  assert.equal(n.label(), 'H 1 : V 3');
  assert.deepEqual(n.reset(), { h: 1, v: 1 });
  n.set(1, 1);
  assert.equal(n.on, false);
  assert.deepEqual(n.toggle(), { h: 1, v: 3 });
});

test('wheel up stretches V only', () => {
  const n = new NonProp();
  n.wheel(-100);
  assert.ok(n.v > 1 && n.h === 1);
});
