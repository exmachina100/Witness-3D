import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { loadKernel } from '../src/Kernel.js';
import { LocalBackend } from '../src/app/LocalBackend.js';
import { curvePart } from '../src/curveEdit.js';

before(async () => { await loadKernel() });

const close = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
/** A square drawn on the enclosure's top face (y = 30), and a line from its centre straight up. */
const square = (s, y = 30) => ({ origin: [0, y, 0], x: [1, 0, 0], normal: [0, 1, 0], kind: 'polyline', points: [[-s / 2, -s / 2], [s / 2, -s / 2], [s / 2, s / 2], [-s / 2, s / 2]], closed: true });
const up = { origin: [0, 30, 0], x: [1, 0, 0], normal: [0, 0, 1], kind: 'polyline', points: [[0, 0], [0, 20]], closed: false };

test('sweep joins a boss along a path, and is a new body unless asked', async () => {
    const be = new LocalBackend({ seed: 'enclosure' });
    const { ids: [sq, path] } = await be.addCurves([square(10), up]);
    const fresh = await be.previewForm({ target: 1, regions: [sq], kind: 'sweep', path });
    assert.equal(fresh.outcome, 'new');
    close(fresh.tool.volume, 2000, 0.5);
    const { id, scene } = await be.commitForm({ target: 1, regions: [sq], kind: 'sweep', path, op: 'union' });
    assert.equal(id, 1);
    close(scene[0].volume, 122000, 0.5);
    // A twisted sweep keeps area × length; a tapered one makes a frustum.
    close((await be.previewForm({ regions: [sq], kind: 'sweep', path, twist: Math.PI / 4 })).tool.volume, 2000, 20);
    close((await be.previewForm({ regions: [sq], kind: 'sweep', path, scale: 0.5 })).tool.volume, 20 / 3 * (100 + 25 + 50), 2);
    await assert.rejects(be.previewForm({ regions: [sq], kind: 'sweep', path: sq }), /other than the profile/);
});

test('sweep Distance follows only that much of the path from its start', async () => {
    const be = new LocalBackend({ seed: 'enclosure' });
    const { ids: [sq, path] } = await be.addCurves([square(10), up]);
    const half = curvePart(up, 0.5);
    close((await be.previewForm({ regions: [sq], kind: 'sweep', path, pathCurve: half })).tool.volume, 1000, 0.5);
    close((await be.previewForm({ regions: [sq], kind: 'sweep', path, pathCurve: curvePart(up, 0.25) })).tool.volume, 500, 0.5);
    assert.equal(curvePart(up, 1), up);
    // A closed path opens at its start: a quarter of a circle is a quarter of its length.
    const ring = { origin: [0, 0, 0], x: [1, 0, 0], normal: [0, 1, 0], kind: 'circle', center: [0, 0], radius: 10 };
    const q = curvePart(ring, 0.25);
    assert.equal(q.closed ?? false, false);
    const pts = q.kind === 'arc' ? [q.start, q.end] : null;
    if (pts) close(Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]), 10 * Math.SQRT2, 0.05);
});

test('revolve cuts a half drum and loft builds a frustum', async () => {
    const be = new LocalBackend({ seed: 'enclosure' });
    const { ids: [sq, top] } = await be.addCurves([square(10), square(5, 50)]);
    const cut = await be.previewForm({ target: 1, regions: [sq], kind: 'revolve', axisPoint: [5, 30, 0], axisDir: [0, 0, 1], angle: Math.PI, op: 'difference' });
    assert.equal(cut.outcome, 'cut');
    close(cut.result.volume, 120000 - Math.PI * 100 * 10 / 2, 1);
    const l = await be.previewForm({ regions: [sq, top], kind: 'loft' });
    close(l.tool.volume, 20 / 3 * (100 + 25 + 50), 1);
    await assert.rejects(be.previewForm({ regions: [sq], kind: 'loft' }), /two regions/);
});

test('offset face pushes the flat top up and keeps its ref', async () => {
    const be = new LocalBackend({ seed: 'enclosure' });
    const [b] = be.bodies();
    const top = b.facePlanes.findIndex(p => p && p.normal[1] > 0.99);
    const ref = b.faceRefs[top];
    close((await be.previewOffset({ body: 1, faces: [top], distance: -5 })).volume, 100000);
    const { scene } = await be.commitOffset({ body: 1, faces: [top], distance: 5 });
    close(scene[0].volume, 140000);
    const moved = scene[0].facePlanes.findIndex(p => p && p.normal[1] > 0.99 && Math.abs(p.origin[1] - 35) < 1e-6);
    assert.equal(scene[0].faceRefs[moved], ref);
});

test('Shift+Q slices the body with a sweep and T keeps the swept shape too', async () => {
    const be = new LocalBackend({ seed: 'enclosure' });
    const path = { ...up, origin: [0, 20, 0] };
    const { ids: [sq, p] } = await be.addCurves([square(10, 20), path]);
    const pre = await be.previewForm({ target: 1, regions: [sq], kind: 'sweep', path: p, op: 'slice' });
    assert.equal(pre.outcome, 'slice');
    const { scene } = await be.commitForm({ target: 1, regions: [sq], kind: 'sweep', path: p, op: 'slice', keep: true });
    assert.deepEqual(scene.map(b => Math.round(b.volume)), [119000, 1000, 2000]);
    await be.undo();
    assert.equal(be.bodies().length, 1);
});

test('revolve and sweep take every selected region, in one step', async () => {
    const be = new LocalBackend({ seed: 'enclosure' });
    const { ids: [a, b, path] } = await be.addCurves([square(10), { ...square(10), origin: [30, 30, 0] }, up]);
    const p = await be.previewForm({ regions: [a, b], kind: 'sweep', path });
    close(p.tool.volume, 4000, 1);
    const { id, scene } = await be.commitForm({ target: 1, regions: [a, b], kind: 'sweep', path, op: 'union' });
    assert.equal(id, 1);
    assert.equal(scene.length, 1);
    close(scene[0].volume, 124000, 1);
});

test('a swept face keeps its hole, as desktop tests/api.rs a_swept_face_keeps_its_hole', async () => {
    const be = new LocalBackend({ seed: 'enclosure' });
    const { ids: [path] } = await be.addCurves([up]);
    const made = await be.previewForm({ regions: [], profile: square(10), holes: [square(4)], kind: 'sweep', path, op: 'new' });
    close(made.tool.volume, 1680, 0.5);
});

test('a curved face revolves and sweeps whole, as the desktop', async () => {
    const be = new LocalBackend({ seed: 'enclosure' }), b0 = be.scene()[0];
    // The edge along z at x = -40, y = 0, rounded r 8: a quarter round centred on (-32, 8).
    const edge = b0.edges.findIndex(e => { for (let i = 0; i < e.length; i += 3) if (Math.abs(e[i] + 40) > 1e-6 || Math.abs(e[i + 1]) > 1e-6) return false; return true; });
    await be.commitBlend({ body: b0.id, edges: [edge], size: 8, kind: 'fillet' });
    const round = be.scene()[0].facePlanes.findIndex(p => !p);
    const face = { body: b0.id, n: round };
    const line = { origin: [0, 0, 0], x: [1, 0, 0], normal: [0, 0, 1], kind: 'polyline', points: [[0, 0], [10, 0]], closed: false };
    const { ids: [path] } = await be.addCurves([line]);
    // Carried 10 along x: the round's shadow (8 by 50) times 10.
    close((await be.previewForm({ face, kind: 'sweep', path })).tool.volume, 4000, 1);
    await assert.rejects(be.previewForm({ face, kind: 'sweep', path, twist: 0.5 }), /path only/);
    // Turned a quarter about z through (-20, -20): the area swept is θ/2 (1184 − 544), times 50.
    close((await be.previewForm({ face, kind: 'revolve', axisPoint: [-20, -20, 0], axisDir: [0, 0, 1], angle: Math.PI / 2 })).tool.volume, Math.PI / 4 * 640 * 50, 20);
    // Along a quarter circle round that axis from (-32, 0): the same quarter turn.
    const h = 20 * Math.SQRT1_2;
    const bend = { origin: [0, 0, -25], x: [1, 0, 0], normal: [0, 0, 1], kind: 'arc', start: [-32, 0], mid: [-32 - h, -20 + h], end: [-52, -20] };
    const { ids: [arc] } = await be.addCurves([bend]);
    close((await be.previewForm({ face, kind: 'sweep', path: arc })).tool.volume, Math.PI / 4 * 448 * 50, 40);
    // Carried out of the body (along −x) and joined to it.
    const { ids: [out] } = await be.addCurves([{ ...line, points: [[0, 0], [-10, 0]] }]);
    const before = be.scene()[0].volume;
    const { scene } = await be.commitForm({ face, target: b0.id, kind: 'sweep', path: out, op: 'union' });
    close(scene.find(b => b.id === b0.id).volume, before + 4000, 2);
});
