import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROC_TEXTURES, procKind, procPixels } from '../src/app/materialTextures.js';

test('every procedural texture is made at the asked size and tiles seamlessly', () => {
    const size = 64;
    for (const [kind] of PROC_TEXTURES) for (const role of ['color', 'data']) {
        const px = procPixels(kind, { size, role });
        assert.equal(px.length, size * size * 4, kind);
        // The column past the right edge is the left column again: the last column must sit as
        // close to the first as neighbouring columns sit to each other.
        let edge = 0, inner = 0;
        for (let j = 0; j < size; j++) for (let c = 0; c < 3; c++) {
            const at = i => px[(j * size + i) * 4 + c];
            edge += Math.abs(at(size - 1) - at(0));
            inner += Math.abs(at(size / 2) - at(size / 2 - 1));
        }
        assert.ok(edge <= inner * 3 + size * 6, `${kind} ${role}: edge ${edge} vs inner ${inner}`);
        let top = 0, rowInner = 0;
        for (let i = 0; i < size; i++) for (let c = 0; c < 3; c++) {
            const at = j => px[(j * size + i) * 4 + c];
            top += Math.abs(at(size - 1) - at(0));
            rowInner += Math.abs(at(size / 2) - at(size / 2 - 1));
        }
        assert.ok(top <= rowInner * 3 + size * 6, `${kind} ${role}: top ${top} vs inner ${rowInner}`);
    }
});

test('a texture is made once and shared; names parse with an optional seed', () => {
    assert.equal(procPixels('wood', { size: 32 }), procPixels('wood', { size: 32 }));
    assert.notDeepEqual(procPixels('wood', { size: 32, seed: 2 }), procPixels('wood', { size: 32 }));
    assert.deepEqual(procKind('proc:wood'), { kind: 'wood', seed: 1 });
    assert.deepEqual(procKind('proc:knurl:7'), { kind: 'knurl', seed: 7 });
    assert.equal(procKind('proc:nothing'), null);
    assert.equal(procKind('data:image/png;base64,AA'), null);
});

test('grille and mesh textures have holes in their colour picture; the rest are opaque', async () => {
    const { PROC_HOLES } = await import('../src/app/materialTextures.js');
    for (const [kind] of PROC_TEXTURES) {
        const px = procPixels(kind, { size: 64 });
        let open = 0;
        for (let i = 3; i < px.length; i += 4) if (px[i] < 128) open++;
        if (PROC_HOLES.has(kind)) assert.ok(open > 64 * 64 * 0.1 && open < 64 * 64 * 0.9, `${kind} ${open}`);
        else assert.equal(open, 0, kind);
    }
});
