// Live links (F2-F4) and the edge magnet (F5).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LinkGraph, edgeMark, findEdge, headOf, keyOf } from '../src/links.js';
import { EdgeMagnet, endsMeet } from '../src/edgeMagnet.js';

const line = (a, b, n = 10) => { const out = []; for (let i = 0; i <= n; i++) out.push(...a.map((v, k) => v + (b[k] - v) * i / n)); return out; };

test('links run inputs before outputs and refuse loops', () => {
    const g = new LinkGraph();
    // curve 1 -> sheet 10 (square), sheets 10 and 11 -> blend 12, blend 12 -> thick 13
    g.add({ kind: 'square', out: { body: 10 }, ins: [{ curve: [1] }] });
    g.add({ kind: 'edge-blend', out: { body: 12 }, ins: [{ body: 10 }, { body: 11 }] });
    g.add({ kind: 'thicken', out: { body: 13 }, ins: [{ body: 12 }] });
    assert.deepEqual(g.due(['c:1']).map(l => l.kind), ['square', 'edge-blend', 'thicken']);
    assert.deepEqual(g.due(['b:11']).map(l => l.kind), ['edge-blend', 'thicken']);
    assert.deepEqual(g.due(['b:13']), []);
    // 13 -> 10 would loop.
    assert.throws(() => g.add({ kind: 'x', out: { body: 10 }, ins: [{ body: 13 }] }), /loop/);
    assert.throws(() => g.add({ kind: 'x', out: { body: 5 }, ins: [{ body: 5 }] }), /loop/);
    // A hand edit of the blend itself does not remake it, but does remake what reads it.
    assert.deepEqual(g.due(['b:12']).map(l => l.kind), ['thicken']);
    // An edge kept meeting another (selfFollow) is met again when its own sheet is edited.
    const m = g.add({ kind: 'edge-match', out: { body: 30 }, ins: [{ body: 31 }] });
    m.selfFollow = true;
    assert.deepEqual(g.due(['b:30']).map(l => l.kind), ['edge-match']);
    assert.deepEqual(g.due(['b:31']).map(l => l.kind), ['edge-match']);
    g.drop(m);
    // Same output: the new recipe replaces the old.
    g.add({ kind: 'thicken2', out: { body: 13 }, ins: [{ body: 12 }] });
    assert.equal(g.count, 3);
});

test('curve chains follow replaced curves and survive a save', () => {
    const g = new LinkGraph();
    g.add({ kind: 'loft', out: { body: 20 }, ins: [{ curve: [1] }, { curve: [2] }], options: { closed: false } });
    g.curvesReplaced([2], [7]);
    assert.deepEqual(g.links[0].ins[1].curve, [2, 7]);
    const exists = id => id !== 7;   // undone: 7 gone, 2 back
    assert.equal(headOf([2, 7], exists), 2);
    assert.equal(keyOf(g.links[0].ins[1], exists), 'c:2');
    assert.deepEqual(g.due(['c:7']).map(l => l.kind), ['loft']);
    const back = LinkGraph.from(JSON.parse(JSON.stringify(g.toJSON())));
    assert.deepEqual(back.links, g.links);
    assert.equal(back.nextId, 2);
    assert.equal(LinkGraph.from({ links: [{ id: 1, kind: 'x', out: {}, ins: [] }] }).count, 0, 'bad links are left out');
    assert.equal(g.prune(r => r.body === 20).length, 1);
});

test('an edge is found again after its body was edited', () => {
    const edges = [line([0, 0, 0], [100, 0, 0]), line([100, 0, 0], [100, 50, 0]), line([100, 50, 0], [0, 50, 0]), line([0, 50, 0], [0, 0, 0])];
    const mark = edgeMark(edges[1]);
    assert.deepEqual(mark.mid.map(v => +v.toFixed(6)), [100, 25, 0]);
    // The body edited: the side lifted 5 mm and the edges renumbered.
    const edited = [line([0, 50, 0], [0, 0, 0]), line([0, 0, 0], [100, 0, 5]), line([100, 50, 5], [100, 0, 5]), line([100, 50, 5], [0, 50, 0])];
    assert.equal(findEdge(edited, mark), 2, 'found turned round and moved');
    assert.equal(findEdge(edited, mark, 0.01), -1, 'not within a tight tolerance');
});

test('the magnet catches an edge near a matching one and lets go past 1.5 times the distance', () => {
    const other = { body: 2, n: 0, points: line([0, 0, 0], [0, 100, 0]) };
    const far = { body: 3, n: 1, points: line([50, 0, 0], [50, 30, 0]) };   // too short to match
    const m = new EdgeMagnet([other, far], { capture: 2 });
    let r = m.update(line([5, 0, 0], [5, 100, 0]));
    assert.equal(r.held, null);
    assert.equal(r.near.edge.body, 2, 'glows within three times');
    r = m.update(line([1.5, 100, 0], [1.5, 0, 0]));
    assert.equal(r.held.edge.body, 2);
    assert.equal(r.held.back, true, 'runs the other way');
    assert.equal(r.changed, true);
    r = m.update(line([2.8, 0, 0], [2.8, 100, 0]));
    assert.equal(r.held?.edge.body, 2, 'still held inside 3 mm');
    assert.equal(r.changed, false);
    r = m.update(line([3.2, 0, 0], [3.2, 100, 0]));
    assert.equal(r.held, null, 'let go past 3 mm');
    assert.ok(endsMeet(line([0, 0, 0], [0, 100, 0]), line([0, 0, 0], [0, 40, 0])).ends > 25);
    const short = new EdgeMagnet([far], { capture: 5 });
    assert.equal(short.update(line([49, 0, 0], [49, 100, 0])).held, null, 'edges of very different length are not caught');
});

test('faceMark finds a face again after a small move', async () => {
    const { faceMark, findFace } = await import('../src/links.js');
    // Two unit squares (faces 0 and 1) side by side, two triangles each.
    const quad = (x) => [x, 0, 0, x + 1, 0, 0, x + 1, 1, 0, x, 1, 0];
    const body = { positions: [...quad(0), ...quad(2)], indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7], faceIds: [0, 0, 1, 1] };
    const m = faceMark(body, 1);
    assert.ok(Math.abs(m.area - 1) < 1e-9 && Math.abs(m.at[0] - 2.5) < 1e-9);
    const moved = { ...body, positions: body.positions.map((v, i) => i % 3 === 2 ? v + 0.1 : v), faceIds: [1, 1, 0, 0] };
    assert.equal(findFace(moved, m), 0);
});

test('one sheet holds several seams, and a body lists its nodes', () => {
    const g = new LinkGraph();
    const a = g.add({ kind: 'edge-align', out: { body: 1 }, ins: [{ body: 2 }], options: { side: 'left' } });
    // Another edge of the same sheet: kept beside the first; the same edge again replaces it.
    const b = g.add({ kind: 'edge-align', out: { body: 1 }, ins: [{ body: 3 }], options: { side: 'right' } }, () => true, l => l.options.side !== 'right');
    assert.equal(g.count, 2);
    const c = g.add({ kind: 'edge-align', out: { body: 1 }, ins: [{ body: 4 }], options: { side: 'right' } }, () => true, l => l.options.side !== 'right');
    assert.deepEqual(g.links.map(l => l.id), [a.id, c.id]);
    g.add({ kind: 'bridge-surface', out: { body: 9 }, ins: [{ body: 1 }, { body: 5 }] });
    assert.deepEqual(g.nodesOf({ body: 1 }).map(n => [n.link.kind, n.role]), [['edge-align', 'out'], ['edge-align', 'out'], ['bridge-surface', 'in']]);
    assert.deepEqual(g.nodesOf({ body: 7 }), []);
    assert.equal(b.id, 2);
});
