import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fovToFocal, focalToFov, arcScale, detent, kelvinToHex, discToSun, sunToDisc, screenAngle } from './instrument-math.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('focal length and field of view round-trip (full frame)', () => {
  near(fovToFocal(focalToFov(50)), 50);
  near(fovToFocal(38), 34.86, 0.01);
});

test('arc scale maps values to angles and clamps past the ends', () => {
  const s = arcScale(-2, 2, 0, 1);
  near(s.angleOf(0.5), 0);
  near(s.valueAt(1), 0.75);
  assert.equal(s.valueAt(2.5), 1);
  assert.equal(s.valueAt(-2.5 + Math.PI * 2), 0);
});

test('detent holds the nearest stop within its pull', () => {
  assert.equal(detent(48, [35, 50, 85], 3), 50);
  assert.equal(detent(42, [35, 50, 85], 3), null);
});

test('kelvin colours: warm is red-heavy, daylight near white, cold blue', () => {
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const [r, , b] = rgb(kelvinToHex(2700));
  assert.ok(r === 255 && b < 180);
  const d = rgb(kelvinToHex(6600));
  assert.ok(d.every(v => v > 240));
  assert.ok(rgb(kelvinToHex(10000))[2] === 255);
});

test('sun on the ball round-trips; screen angle is clockwise from 12', () => {
  const s = discToSun(...sunToDisc(120, 30));
  near(s.azimuth, 120); near(s.elevation, 30);
  near(screenAngle(10, 0, 0, 0), Math.PI / 2);
});
