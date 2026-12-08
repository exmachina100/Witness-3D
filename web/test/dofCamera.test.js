import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PhysicalCamera } from '../src/vendor/pathtracer.js';
import { ViewportRender } from '../src/app/viewportRender.js';

test('depth of field gives the tracer a physical copy of the view with a real-size aperture', () => {
    const cam = new THREE.PerspectiveCamera(35, 1.5, 1, 4000);
    cam.position.set(100, 80, 200);
    const fake = { PhysicalCamera };
    const c = ViewportRender.prototype.tracedCamera.call(fake, cam, { fStop: 2.8, focusDistance: 240 });
    assert.ok(c instanceof PhysicalCamera);
    assert.equal(c.focusDistance, 240);
    assert.deepEqual(c.position.toArray(), [100, 80, 200]);
    // Aperture radius in the tracer: bokehSize * 0.5e-3 world units; here millimetres = focal / f / 2.
    const radius = c.bokehSize * 0.5e-3;
    assert.ok(Math.abs(radius - cam.getFocalLength() / 2.8 / 2) < 1e-9, String(radius));
    assert.equal(ViewportRender.prototype.tracedCamera.call(fake, cam, null), cam);
});
