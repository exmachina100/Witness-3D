import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webgpuBlocker, WebGPURendered } from '../src/app/webgpuRender.js';
import { pureBlack } from '../src/app/viewportRender.js';
import { PREF_FIELDS, readPrefs } from '../src/app/prefs.js';

test('WebGPU is only tried where the browser has it', async () => {
    assert.match(webgpuBlocker({}), /no WebGPU/);
    assert.equal(webgpuBlocker({ gpu: {} }), '');
    const g = new WebGPURendered();
    assert.equal(await g.load(), false, 'node has no navigator.gpu');
    assert.equal(g.state, 'failed');
    assert.equal(g.render(null, [], 1, 1, {}), null, 'a failed renderer draws nothing');
});

test('a copy that came through pure black is seen; any colour is not', () => {
    const gl = colour => ({ RGBA: 0, UNSIGNED_BYTE: 0, readPixels: (x, y, w, h, f, t, px) => px.set(colour(x, y)) });
    const r = colour => ({ getContext: () => gl(colour) });
    assert.equal(pureBlack(r(() => [0, 0, 0, 255]), 100, 100), true);
    assert.equal(pureBlack(r((x, y) => (x > 60 && y > 60 ? [37, 39, 45, 255] : [0, 0, 0, 255])), 100, 100), false);
});

test('WebGL stays the default renderer for Rendered', () => {
    const f = PREF_FIELDS.performance.find(x => x.key === 'renderer');
    assert.deepEqual(f.options, ['webgl', 'webgpu']);
    assert.equal(readPrefs(null).performance.renderer, 'webgl');
});

test('the WebGPU picture keeps bright colours through the 8-bit hand-over', async () => {
    const { encodeHdr, decodeHdr, DECODE_HDR_GLSL } = await import('../src/app/webgpuRender.js');
    // What an 8-bit canvas does to the encoded value.
    const via8bit = c => decodeHdr(Math.round(encodeHdr(c) * 255) / 255);
    assert.equal(decodeHdr(encodeHdr(0)), 0);
    for (const c of [0.02, 0.18, 0.5, 1, 2, 4, 8]) {
        const back = via8bit(c);
        assert.ok(Math.abs(back - c) / c < 0.06, `${c} -> ${back}`);
    }
    // Brighter stays brighter (bloom needs values above 1).
    assert.ok(via8bit(4) > via8bit(2) && via8bit(2) > 1);
    assert.match(DECODE_HDR_GLSL, /vec3 decodeHdr\(vec3 e\)/);
});
