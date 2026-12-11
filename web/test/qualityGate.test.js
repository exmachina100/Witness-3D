import test from 'node:test';
import assert from 'node:assert/strict';
import { draftMap, wallThickness, gapFlush, clearance, runGate, gateReport, facets } from '../src/qualityGate.js';

// A solid from an outline in x,y (anticlockwise) pushed along z, its ends as rectangles: one face
// per side, then the two ends. Pull is y, as in the model.
function prism(outline, rects, depth, id = 1, at = [0, 0, 0]) {
    const positions = [], indices = [], faceIds = [];
    const tri = (a, b, c, f) => { const o = positions.length / 3; for (const p of [a, b, c]) positions.push(p[0] + at[0], p[1] + at[1], p[2] + at[2]); indices.push(o, o + 1, o + 2); faceIds.push(f); };
    outline.forEach((p, i) => {
        const q = outline[(i + 1) % outline.length];
        tri([p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], depth], i);
        tri([p[0], p[1], 0], [q[0], q[1], depth], [p[0], p[1], depth], i);
    });
    const n = outline.length;
    for (const [x0, y0, x1, y1] of rects) {
        tri([x0, y0, depth], [x1, y0, depth], [x1, y1, depth], n); tri([x0, y0, depth], [x1, y1, depth], [x0, y1, depth], n);
        tri([x0, y0, 0], [x1, y1, 0], [x1, y0, 0], n + 1); tri([x0, y0, 0], [x0, y1, 0], [x1, y1, 0], n + 1);
    }
    return { id, positions, indices, faceIds, facePlanes: Array(n + 2).fill({}), sheet: false };
}
const box = (w, h, d, id, at) => prism([[0, 0], [w, 0], [w, h], [0, h]], [[0, 0, w, h]], d, id, at);
// A C: the slot's floor and roof (faces 2 and 4) cannot be pulled along y.
const cee = () => prism([[0, 0], [10, 0], [10, 3], [4, 3], [4, 7], [10, 7], [10, 10], [0, 10]], [[0, 0, 4, 10], [4, 0, 10, 3], [4, 7, 10, 10]], 10);
// A flat panel looking along +y, at height y.
const panel = (x0, x1, y, id) => ({ id, positions: [x0, y, 0, x0, y, 10, x1, y, 10, x1, y, 0], indices: [0, 1, 2, 0, 2, 3], faceIds: [0, 0], facePlanes: [{}], sheet: true });

test('facets look outward', () => {
    const f = facets(box(10, 10, 10));
    assert.equal(f.length, 12);
    for (const t of f) assert.ok(t.n[0] * (t.mid[0] - 5) + t.n[1] * (t.mid[1] - 5) + t.n[2] * (t.mid[2] - 5) > 0);
});

test('draft: the walls of a box stand along the pull, top and bottom are fine', () => {
    const d = draftMap(box(10, 10, 10));
    assert.equal(d.low, 4);
    assert.equal(d.undercut, 0);
    assert.deepEqual(d.faces.filter(f => f.state === 'ok').map(f => f.face), [0, 2]);
    assert.ok(d.faces[0].draft_deg > 89.9 && d.faces[0].side === '-');
    assert.equal(draftMap(box(10, 10, 10), [0, 1, 0], 0).low, 0);
});

test('draft: a slot across the pull is an undercut', () => {
    const d = draftMap(cee());
    assert.deepEqual(d.faces.filter(f => f.state === 'undercut').map(f => f.face), [2, 4]);
    assert.equal(d.worst.state, 'undercut');
    // Pulled along the slot instead (x), nothing is trapped.
    assert.equal(draftMap(cee(), [1, 0, 0]).undercut, 0);
});

test('wall: the thinnest way through the material', () => {
    assert.ok(Math.abs(wallThickness(box(10, 10, 10)).min - 10) < 1e-9);
    const w = wallThickness(box(10, 0.5, 10), 1);
    assert.ok(Math.abs(w.min - 0.5) < 1e-9);
    assert.deepEqual(w.thin.map(f => f.face).sort(), [0, 2]);
    assert.ok(Math.abs(wallThickness(cee()).min - 3) < 1e-9);
});

test('gap and flush between two panels', () => {
    const g = gapFlush(panel(0, 10, 0, 1), panel(13.5, 23.5, 0.2, 2));
    assert.ok(g.count >= 4, String(g.count));
    assert.ok(Math.abs(g.gap.min - 3.5) < 1e-9 && Math.abs(g.gap.max - 3.5) < 1e-9, JSON.stringify(g.gap));
    assert.ok(Math.abs(g.flush.min - 0.2) < 1e-9 && Math.abs(g.flush.max - 0.2) < 1e-9);
    assert.equal(gapFlush(panel(0, 10, 0, 1), panel(40, 50, 0, 2)).count, 0);
    // Panels with thickness: the faces looking along the pull are the ones measured.
    const thick = gapFlush(box(10, 2, 10, 1), box(10, 2, 10, 2, [13.5, 0.3, 0]));
    assert.ok(Math.abs(thick.flush.max - 0.3) < 1e-9 && Math.abs(thick.gap.min - 3.5) < 1e-9, JSON.stringify(thick));
});

test('clearance is the closest the bodies come', () => {
    const c = clearance(box(10, 10, 10, 1), box(10, 10, 10, 2, [17, 0, 0]));
    assert.ok(Math.abs(c.min - 7) < 1e-9, String(c.min));
});

test('the gate names the failing face and number', async () => {
    const scene = [cee(), box(10, 0.5, 10, 2, [30, 0, 0]), panel(50, 60, 0, 3), panel(64.5, 74.5, 0, 4)];
    const r = await runGate(null, scene, { gap_mm: 3.5 }, { bodies: [1, 2], checks: ['draft', 'wall'], shutlines: [[3, 4]], keep_outs: [[1, 2]] });
    assert.equal(r.ok, false);
    const by = (check, body) => r.checks.find(c => c.check === check && c.body === body);
    assert.equal(by('draft', 1).ok, false);
    assert.equal(by('draft', 1).undercut, 2);
    assert.equal(by('wall', 1).ok, true);
    assert.equal(by('wall', 2).ok, false);
    assert.equal(by('wall', 2).value, 0.5);
    assert.equal(by('gap', 3).ok, false);            // 4.5 against 3.5 ± 0.5
    assert.equal(by('gap', 3).value, 4.5);
    assert.equal(by('flush', 3).ok, true);
    assert.equal(by('clearance', 1).ok, true);       // 20 mm apart
    assert.match(gateReport(r), /FAIL wall body 2 face \d: .*0\.5 mm/);
    assert.match(gateReport(r), /PASS clearance body 1 and 2/);
    await assert.rejects(runGate(null, scene, {}, { bodies: [9] }), /no body 9/);
    // A pair is a shutline when the panels run side by side, a keep-out when they do not.
    const p = await runGate(null, scene, {}, { bodies: [], pairs: [[3, 4], [1, 2]] });
    assert.deepEqual(p.checks.map(c => c.check), ['gap', 'flush', 'clearance']);
});
