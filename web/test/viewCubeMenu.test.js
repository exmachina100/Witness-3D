import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { quarterTurn, NAV_MENU_VIEWS } from '../src/app/ViewGizmo.js';
import { icon } from '../src/app/icons.js';

// A camera looking at the origin from the front (user −y = world +z), upright.
function basis() {
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 0, 10); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.updateMatrix();
    const col = i => new THREE.Vector3().setFromMatrixColumn(cam.matrix, i);
    return { cam, right: col(0), up: col(1), back: col(2) };
}
function apply(kind) {
    const b = basis(), t = quarterTurn(kind, b);
    const q = new THREE.Quaternion().setFromAxisAngle(t.axis.clone().normalize(), t.angle);
    return { pos: b.cam.position.clone().applyQuaternion(q).round(), up: b.up.clone().applyQuaternion(q).round() };
}
const near = (v, x, y, z) => assert.deepEqual([v.x, v.y, v.z].map(n => n + 0), [x, y, z]);

test('pad turns: left/right swing about up, up/down over the top, rolls keep the position', () => {
    near(apply('right').pos, 10, 0, 0);   // the camera moves to the model's right side
    near(apply('left').pos, -10, 0, 0);
    const up = apply('up');
    near(up.pos, 0, 10, 0); near(up.up, 0, 0, -1); // looking down; the old back is now screen-up
    near(apply('down').pos, 0, -10, 0);
    const cw = apply('roll-cw');
    near(cw.pos, 0, 0, 10); near(cw.up, -1, 0, 0);
    near(apply('roll-ccw').up, 1, 0, 0);
    near(apply('flip').pos, 0, 0, -10);
    assert.equal(quarterTurn('nope', basis()), null);
});

test('menu lists Home, the six named views with their keys, Focus and plane from view', () => {
    assert.deepEqual(NAV_MENU_VIEWS.map(v => v[0]), ['home', 'front', 'back', 'left', 'right', 'top', 'bottom', 'focus', 'plane']);
    assert.equal(NAV_MENU_VIEWS.find(v => v[0] === 'back')[2], 'Ctrl+Numpad 1');
    for (const n of ['nav-turn-up', 'nav-turn-down', 'nav-turn-left', 'nav-turn-right', 'nav-roll-cw', 'nav-roll-ccw', 'nav-flip']) assert.ok(icon(n), n);
});
