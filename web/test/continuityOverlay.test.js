import test from 'node:test';
import assert from 'node:assert/strict';
import { overlayLevel, measureContinuity, continuityTally, KINK_MAX } from '../src/continuityOverlay.js';

test('overlay levels: creases, kinks and gaps told apart', () => {
  assert.equal(overlayLevel({ level: 'G0', worst: { angle: 90 } }), 'crease');
  assert.equal(overlayLevel({ level: 'G0', worst: { angle: KINK_MAX / 2 } }), 'kink');
  assert.equal(overlayLevel({ level: 'none', worst: { angle: 0 } }), 'gap');
  assert.equal(overlayLevel({ level: 'G2', worst: { angle: 0 } }), 'G2');
});

test('every edge measured once, naked edges and errors kept apart, cache reused', async () => {
  const calls = [];
  const measure = async (_b, seam) => {
    calls.push(seam.edge);
    if (seam.edge === 0) return { level: 'G1', worst: { angle: 0.01 } };
    if (seam.edge === 1) throw new Error('that edge has one face only: pick its partner edge on the other sheet too');
    if (seam.edge === 2) throw new Error('that edge is too short to measure');
    return { level: 'G0', worst: { angle: 90 } };
  };
  const body = { id: 7, revision: 1, edges: [[], [], [], []], positions: [0] };
  const cache = new Map();
  const r = await measureContinuity({}, [body], { measure, cache });
  assert.deepEqual(r.map(x => x.level), ['G1', 'naked', null, 'crease']);
  assert.deepEqual(continuityTally(r), { kink: 0, gap: 0, naked: 1, crease: 1, G1: 1, G2: 0, G3: 0 });
  await measureContinuity({}, [body], { measure, cache });
  assert.equal(calls.length, 4);
  await measureContinuity({}, [{ ...body, revision: 2 }], { measure, cache });
  assert.equal(calls.length, 8);
});
