import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PointsMaterial, ShaderLib } from 'three';
import { roundPoint, pointPixel, updateRoundPoints, dotScale } from '../src/app/roundPoints.js';

test('a round point covers its disc, fades over one pixel at the rim and is clear outside', () => {
    const p = { size: 8, rim: 1 };
    assert.equal(pointPixel(0, 0, p).alpha, 1);
    assert.equal(pointPixel(0, 0, p).fill, 1);
    assert.equal(pointPixel(4, 0, p).alpha, 0.5); // on the rim: half a pixel covered
    assert.equal(pointPixel(5, 0, p).alpha, 0);
    assert.equal(pointPixel(3.5, 0, p).fill, 0); // the outer pixel is the dark rim
    assert.equal(pointPixel(3.5, 0, p).alpha, 1);
    // A disc's corners are cut; a square's are not.
    assert.equal(pointPixel(3.5, 3.5, p).alpha, 0);
    assert.equal(pointPixel(3.5, 3.5, { ...p, shape: 'square' }).alpha, 1);
    // A ring is open in the middle.
    assert.equal(pointPixel(0, 0, { size: 12, shape: 'ring' }).alpha, 0);
    assert.equal(pointPixel(5, 0, { size: 12, shape: 'ring' }).alpha, 1);
});

test('the patch reaches the points shader and sizes points in CSS pixels', () => {
    const m = roundPoint(new PointsMaterial({ size: 6, sizeAttenuation: false }));
    assert.equal(m.transparent, true);
    const shader = { uniforms: {}, vertexShader: ShaderLib.points.vertexShader, fragmentShader: ShaderLib.points.fragmentShader };
    m.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /gl_PointSize = size \* dotScale;/);
    assert.match(shader.vertexShader, /vDotSize = gl_PointSize;/);
    assert.match(shader.fragmentShader, /#define DOT_SHAPE 0/);
    assert.match(shader.fragmentShader, /diffuseColor\.a \*= alpha;/);
    assert.equal(shader.uniforms.dotScale, dotScale);
    // Patching twice does nothing more; the scene pass patches every points material once.
    assert.equal(roundPoint(m), m);
    const other = new PointsMaterial();
    const scene = { traverse: f => [{ isPoints: true, material: other }, { isPoints: false, material: new PointsMaterial() }].forEach(f) };
    updateRoundPoints(scene, 2);
    assert.equal(dotScale.value, 2);
    assert.equal(other.transparent, true);
    assert.notEqual(other.customProgramCacheKey(), new PointsMaterial().customProgramCacheKey());
});
