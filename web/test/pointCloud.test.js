import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePly, parseXyz, parsePointCloud, cloudBounds, newCloud, fromBase64, checkCloud } from '../src/pointCloud.js';

test('ASCII PLY with colours and a face element', () => {
  const ply = 'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 255 0 0\n1 2 3 0 255 0\n-1 -2 -3 0 0 255\n3 0 1 2\n';
  const c = parsePly(new TextEncoder().encode(ply));
  assert.deepEqual([...c.positions], [0, 0, 0, 1, 2, 3, -1, -2, -3]);
  assert.deepEqual([...c.colors], [255, 0, 0, 0, 255, 0, 0, 0, 255]);
});

test('binary PLY both byte orders, thinned', () => {
  for (const little of [true, false]) {
    const n = 1000;
    const head = `ply\nformat binary_${little ? 'little' : 'big'}_endian 1.0\nelement vertex ${n}\nproperty double x\nproperty double y\nproperty double z\nproperty float intensity\nend_header\n`;
    const hb = new TextEncoder().encode(head);
    const buf = new ArrayBuffer(hb.length + n * 28), dv = new DataView(buf);
    new Uint8Array(buf).set(hb);
    for (let i = 0; i < n; i++) { const o = hb.length + i * 28; dv.setFloat64(o, i, little); dv.setFloat64(o + 8, 2 * i, little); dv.setFloat64(o + 16, -i, little); dv.setFloat32(o + 24, 0.5, little); }
    const c = parsePly(buf, { max: 100 });
    assert.equal(c.positions.length, 300);
    assert.equal(c.total, 1000);
    assert.equal(c.colors, null);
    assert.deepEqual([...c.positions.slice(0, 3)], [0, 0, -0]);
    assert.deepEqual([...c.positions.slice(3, 6)], [10, 20, -10]);
  }
});

test('text scans: XYZ, CSV with header, Leica PTS', () => {
  assert.deepEqual([...parseXyz('1 2 3\n4 5 6\n').positions], [1, 2, 3, 4, 5, 6]);
  const csv = parseXyz('x,y,z,r,g,b\n1,2,3,10,20,30\n');
  assert.deepEqual([...csv.colors], [10, 20, 30]);
  const pts = parseXyz('2\n0 0 0 -500 255 128 0\n1 1 1 -400 0 0 0\n');
  assert.equal(pts.total, 2);
  assert.deepEqual([...pts.colors.slice(0, 3)], [255, 128, 0]);
  assert.throws(() => parseXyz('hello'));
});

test('cloud record round-trips through base64', () => {
  const c = parsePointCloud('a.xyz', new TextEncoder().encode('0 0 0\n10 -4 2\n'));
  const rec = newCloud(1, 'a.xyz', c);
  assert.deepEqual(checkCloud(rec), []);
  assert.deepEqual([...fromBase64(rec.points, Float32Array)], [0, 0, 0, 10, -4, 2]);
  const b = cloudBounds(c.positions);
  assert.deepEqual(b.centre, [5, -2, 1]);
  assert.equal(b.size, 10);
});
