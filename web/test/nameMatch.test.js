import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { matchEdges, matchFaces } from '../src/nameMatch.js';
import { loadKernel } from '../src/Kernel.js';
import { LocalBackend } from '../src/app/LocalBackend.js';

before(async () => { await loadKernel() });

const flat = (area, at, normal, d) => ({ area, at, plane: { normal, d } });

test('faces: the same one, a trimmed flat one, and a new one', () => {
    const old = [flat(100, [5, 0, 5], [0, 1, 0], 0), flat(100, [5, 10, 5], [0, 1, 0], 10), { area: 30, at: [0, 5, 5], plane: null }];
    const now = [{ area: 12, at: [9, 9, 5], plane: null }, flat(100, [5, 0, 5], [0, 1, 0], 0), flat(90, [4.5, 10, 5], [0, 1, 0], 10)];
    assert.deepEqual(matchFaces(old, now), [-1, 0, 1]);
    // A name already in use is not given twice, and a named face is left alone.
    assert.deepEqual(matchFaces(old, now, { spent: [true, false, false] }), [-1, -1, 1]);
    assert.deepEqual(matchFaces(old, now, { taken: [false, true, false] }), [-1, -1, 1]);
    // The same plane looking the other way is another face.
    assert.deepEqual(matchFaces([flat(100, [5, 0, 5], [0, 1, 0], 0)], [flat(90, [5, 0, 5], [0, -1, 0], 0)]), [-1]);
});

test('edges: the same one and a straight one cut short', () => {
    const e = (a, b) => ({ length: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), at: a.map((v, i) => (v + b[i]) / 2), a, b });
    const old = [e([0, 0, 0], [10, 0, 0]), e([0, 0, 0], [0, 10, 0])];
    const now = [e([0, 2, 0], [0, 10, 0]), e([10, 0, 0], [0, 0, 0]), e([0, 0, 5], [10, 0, 5])];
    assert.deepEqual(matchEdges(old, now), [1, 0, -1]);
});

test('names survive commands that give no history: refillet, then remove the rounds', async () => {
    const be = new LocalBackend({ seed: 'enclosure' });
    const [b] = be.scene();
    const vertical = b.edges.flatMap((p, i) => (Math.abs(p[0] - p[p.length - 3]) < 1e-6 && Math.abs(p[2] - p[p.length - 1]) < 1e-6 && Math.abs(p[1] - p[p.length - 2]) > 1 ? [i] : []));
    assert.equal(vertical.length, 4);
    const { scene: [filleted] } = await be.commitBlend({ body: b.id, edges: vertical, size: 4, kind: 'fillet' });
    const rounds = filleted.faceRefs.flatMap((r, i) => (b.faceRefs.includes(r) ? [] : [i]));
    assert.equal(rounds.length, 4);
    const kept = filleted.faceRefs.filter(r => b.faceRefs.includes(r));
    assert.equal(kept.length, 6, 'the six flat faces keep their names through the fillet');
    // Remove the rounds: the kernel gives no history here; the six flat faces are still themselves.
    const { scene: [bare] } = await be.commitRemoveFaces({ body: b.id, faces: rounds });
    assert.equal(bare.faceRefs.length, 6);
    assert.deepEqual([...bare.faceRefs].sort(), [...b.faceRefs].sort());
    // Each name is on the face in the same plane as at the start.
    for (const r of b.faceRefs) {
        const p = b.facePlanes[b.faceRefs.indexOf(r)], q = bare.facePlanes[bare.faceRefs.indexOf(r)];
        assert.ok(p.normal.dot ? p.normal.dot(q.normal) > 0.999999 : p.normal[0] * q.normal[0] + p.normal[1] * q.normal[1] + p.normal[2] * q.normal[2] > 0.999999);
    }
    assert.equal(new Set(bare.edgeRefs).size, bare.edgeRefs.length);
});
