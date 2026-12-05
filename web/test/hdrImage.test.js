import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HDR_ACCEPT, isExr, loadEnvironmentImage } from '../src/app/hdrImage.js';

const loaders = log => ({
  HDRLoader: class { loadAsync(url) { log.push(['hdr', url.startsWith('blob:')]); return Promise.resolve('hdr-texture'); } },
  EXRLoader: class { loadAsync(url) { log.push(['exr', url.startsWith('blob:')]); return Promise.resolve('exr-texture'); } },
});

test('both pickers offer .hdr and .exr', () => {
  assert.equal(HDR_ACCEPT, '.hdr,.exr');
  const studio = readFileSync(new URL('../studio-lab/index.html', import.meta.url), 'utf8');
  assert.match(studio, /id="hdri" type="file" accept="\.hdr,\.exr"/);
});

test('an .exr is read with EXRLoader, anything else as Radiance HDR', async () => {
  assert.ok(isExr('Studio Small.EXR'));
  assert.ok(!isExr('studio.hdr'));
  const log = [];
  assert.equal(await loadEnvironmentImage(new File(['x'], 'a.exr'), loaders(log)), 'exr-texture');
  assert.equal(await loadEnvironmentImage(new File(['x'], 'b.hdr'), loaders(log)), 'hdr-texture');
  assert.deepEqual(log, [['exr', true], ['hdr', true]]);
});

test('a file that will not read names itself', async () => {
  const broken = { HDRLoader: class { loadAsync() { return Promise.reject(new Error('bad')); } }, EXRLoader: class {} };
  await assert.rejects(loadEnvironmentImage(new File(['x'], 'sky.hdr'), broken), /sky\.hdr could not be read as an HDR image/);
});
