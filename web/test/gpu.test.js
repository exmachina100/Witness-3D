import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GL_OPTIONS, gpuName, shortGpuName, softwareGpu } from '../src/app/gpu.js';
import { steProblems } from '../src/app/ste.js';

test('every renderer asks for the high-performance GPU', () => {
    assert.equal(GL_OPTIONS.powerPreference, 'high-performance');
});

test('software renderers are found by name', () => {
    for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)'])
        assert.ok(softwareGpu(n), n);
    for (const n of ['ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Laptop GPU (0x00002820) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Apple M2', 'AMD Radeon Pro 5500M OpenGL Engine', ''])
        assert.ok(!softwareGpu(n), n);
});

test('short names drop the ANGLE wrapper and driver details', () => {
    assert.equal(shortGpuName('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Laptop GPU (0x00002820) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'NVIDIA GeForce RTX 4070 Laptop GPU');
    assert.equal(shortGpuName('ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'Intel(R) UHD Graphics 620');
    assert.equal(shortGpuName('Apple M2'), 'Apple M2');
});

test('gpuName reads the unmasked renderer, else the masked one', () => {
    const gl = ext => ({ RENDERER: 1, getExtension: () => ext, getParameter: k => (k === 9 ? 'Real GPU' : 'WebKit WebGL') });
    assert.equal(gpuName(gl({ UNMASKED_RENDERER_WEBGL: 9 })), 'Real GPU');
    assert.equal(gpuName(gl(null)), 'WebKit WebGL');
    assert.equal(gpuName(null), '');
});

test('the no-GPU note passes the STE check', () => {
    assert.deepEqual(steProblems('No GPU. The view draws on the CPU and is slow. Turn on hardware acceleration, then restart.'), []);
});
