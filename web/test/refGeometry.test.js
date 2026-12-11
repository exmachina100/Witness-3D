import test from 'node:test';
import assert from 'node:assert/strict';
import { edgeSig, faceSig, matchEdge, matchFace } from '../src/app/refGeometry.js';

// A unit square plate in z=0 as two triangles (face 0) and one in x=0 (face 1); four edges.
const body = {
    positions: [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 5, 0, 10, 5],
    indices: [0, 1, 2, 0, 2, 3, 0, 3, 5, 0, 5, 4],
    faceIds: [0, 0, 1, 1],
    facePlanes: [{}, {}],
    edges: [[0, 0, 0, 10, 0, 0], [10, 0, 0, 10, 10, 0], [10, 10, 0, 0, 10, 0], [0, 10, 0, 0, 0, 0]],
};

test('edge signatures find the same edge after renumbering, either way round', () => {
    const sig = edgeSig(body.edges[1]);
    assert.deepEqual(sig.mid, [10, 5, 0]);
    assert.equal(sig.len, 10);
    const renumbered = { ...body, edges: [body.edges[3], [10, 10, 0, 10, 0, 0], body.edges[0], body.edges[2]] };
    assert.equal(matchEdge(renumbered, sig), 1);
    assert.equal(matchEdge({ ...body, edges: [[50, 50, 50, 60, 50, 50]] }, sig), -1);
});

test('face signatures find the same face by centre and normal', () => {
    const sig = faceSig(body, 0);
    assert.deepEqual(sig.c, [5, 5, 0]);
    assert.equal(sig.area, 100);
    const swapped = { ...body, faceIds: [1, 1, 0, 0] };
    assert.equal(matchFace(swapped, sig), 1);
    assert.equal(matchFace(swapped, faceSig(body, 1)), 0);
});
