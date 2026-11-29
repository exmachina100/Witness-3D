// Fillet's Y-blend Attempt: the same rounds where the kernel closes the corners itself, and
// whatever the corner patches make where it can't.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { loadKernel } from '../src/Kernel.js';
import { LocalBackend } from '../src/app/LocalBackend.js';

before(async () => { await loadKernel() });

test('Y-blend Attempt rounds a three-edge corner as the plain fillet does', async () => {
    const be = new LocalBackend({ seed: 'enclosure' });
    const [b] = be.scene();
    const edges = [...b.edges.keys()];
    const plain = await be.previewBlend({ body: b.id, edges, size: 4, kind: 'fillet' });
    const attempt = await be.previewBlend({ body: b.id, edges, size: 4, kind: 'fillet', yblend: true });
    assert.ok(Math.abs(plain.volume - attempt.volume) < 1e-6, `${plain.volume} != ${attempt.volume}`);
    assert.equal(attempt.facePlanes.length, plain.facePlanes.length);
    // Chamfers don't take it: the request goes through as an ordinary chamfer.
    const cut = await be.previewBlend({ body: b.id, edges, size: 2, kind: 'chamfer', yblend: true });
    assert.ok(cut.volume < b.volume);
});
