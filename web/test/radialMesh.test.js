// Export Mesh's Simplify Radial Surfaces (src/radialMesh.js, Kernel.js tessellate radial).
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { loadKernel, primitive } from '../src/Kernel.js';
import { dropUnused, rulingStrips } from '../src/radialMesh.js';
import { LocalBackend } from '../src/app/LocalBackend.js';

before(async () => { await loadKernel() });

test('a band with rims at the same angles becomes quads along its rulings', () => {
    // Rim points at u = 0, 1, 2 on v = 0 and v = 1, with a stray point inside.
    const uv = [0, 0, 1, 0, 2, 0, 2, 1, 1, 1, 0, 1, 1, 0.5];
    const tris = [0, 1, 6, 1, 2, 6, 2, 3, 6, 3, 4, 6, 4, 5, 6, 5, 0, 6];
    const out = rulingStrips(uv, tris);
    assert.equal(out.length / 3, 4);
    assert.ok(!out.includes(6));
    // Every new triangle joins the two rims: two corners on one, one on the other.
    for (let t = 0; t < out.length; t += 3) { const vs = out.slice(t, t + 3).map(k => uv[2 * k + 1]); assert.ok(vs.includes(0) && vs.includes(1)); }
});

test('a face with a hole keeps its facets', () => {
    const uv = [0, 0, 3, 0, 3, 3, 0, 3, 1, 1, 2, 1, 2, 2, 1, 2];
    const tris = [0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
    assert.equal(rulingStrips(uv, tris), null);
});

test('dropUnused renumbers what is left', () => {
    const r = dropUnused([0, 0, 0, 1, 1, 1, 2, 2, 2], [2, 0, 2]);
    assert.deepEqual(r.positions, [2, 2, 2, 0, 0, 0]);
    assert.deepEqual(r.indices, [0, 1, 0]);
});

test("a cylinder exported with Simplify Radial Surfaces has strips from rim to rim and stays closed", async () => {
    const be = new LocalBackend({ seed: 'empty' });
    const c = primitive({ kind: 'cylinder', radius: 10, height: 30, frame: { origin: [0, 0, 0], x: [1, 0, 0], normal: [0, 1, 0] } });
    be.shapes.set(77, c);
    const [plain] = await be.meshBodies([77], { tolerance: 0.05, angle: 0.3 });
    const [radial] = await be.meshBodies([77], { tolerance: 0.05, angle: 0.3, radial: true });
    // Each side triangle spans the full height.
    const p = radial.positions, ix = radial.indices;
    let side = 0;
    for (let t = 0; t < ix.length; t += 3) {
        const ys = [0, 1, 2].map(k => p[3 * ix[t + k] + 1]);
        const r = [0, 1, 2].map(k => Math.hypot(p[3 * ix[t + k]], p[3 * ix[t + k] + 2]));
        if (r.every(x => Math.abs(x - 10) < 1e-6) && Math.max(...ys) - Math.min(...ys) > 1e-6) { side++; assert.ok(Math.min(...ys) < 1e-6 && Math.max(...ys) > 30 - 1e-6); }
    }
    assert.ok(side > 0);
    assert.ok(ix.length <= plain.indices.length);
    // Closed: every edge, by position, is used twice.
    const key = k => p.slice(3 * k, 3 * k + 3).map(x => x.toFixed(5)).join(',');
    const count = new Map();
    for (let t = 0; t < ix.length; t += 3) for (let k = 0; k < 3; k++) { const a = key(ix[t + k]), b = key(ix[t + (k + 1) % 3]); const e = a < b ? a + '|' + b : b + '|' + a; count.set(e, (count.get(e) ?? 0) + 1); }
    assert.ok([...count.values()].every(n => n === 2), 'open edges');
});
