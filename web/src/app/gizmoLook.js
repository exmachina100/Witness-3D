// Plasticity's transform gizmo look over three.js's TransformControls (behaviour unchanged): a
// smaller gizmo, each axis a thin line to a small cube on its positive side only, the plane
// handles small see-through squares in each plane's positive quarter, and a wide white ring at
// the centre. Drawn from Plasticity's screenshots (2025.1 overview, Scale with a box selected):
// each axis ends in a small cube, the ring reaches about two fifths of the way along the axes and
// the three plane squares sit beside the axes at 0.6 of their length; the shapes are ours.

import * as THREE from 'three';

const cube = new THREE.BoxGeometry(0.05, 0.05, 0.05);
/** Move's arrow tip, pointing along +Y: a cone a fifth of its length wide (Plasticity's tip is
 *  a cone 0.1 across and 0.2 long on a unit axis; ours a little slimmer for the shorter axis). */
const ARROW = { radius: 0.03, length: 0.1 };
function cone(axis, sign, at) {
    const g = new THREE.CylinderGeometry(0, ARROW.radius, ARROW.length, 16);
    if (axis === 'X') g.rotateZ(-Math.PI / 2 * sign);
    else if (axis === 'Z') g.rotateX(Math.PI / 2 * sign);
    else if (sign < 0) g.rotateX(Math.PI);
    return g.translate(at.x, at.y, at.z);
}
/** A handle's colour lit: its own colour, lighter, fully opaque (Plasticity: [400] over [600]). */
const lit = color => color.clone().lerp(new THREE.Color(0xffffff), 0.4);
const ring = new THREE.TorusGeometry(0.19, 0.009, 6, 64);
/** The Focus layout's centre handle (mockup l4): a dashed ring in the accent round a solid pivot
 *  dot, one geometry so it billboards and picks as the ring does. */
function dashedRing(r = 0.19, dashes = 28) {
    const parts = [], step = Math.PI * 2 / dashes;
    for (let i = 0; i < dashes; i++) parts.push(new THREE.TorusGeometry(r, 0.006, 4, 4, step * 0.5).rotateZ(i * step));
    parts.push(new THREE.SphereGeometry(0.03, 16, 12));
    // Merge by hand (positions and normals; index offsets), so no extra import is needed.
    let count = 0;
    for (const g of parts) count += g.attributes.position.count;
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), idx = [];
    let at = 0;
    for (const g of parts) {
        pos.set(g.attributes.position.array, at * 3);
        nor.set(g.attributes.normal.array, at * 3);
        for (const i of g.index.array) idx.push(i + at);
        at += g.attributes.position.count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setIndex(idx);
    return out;
}
/** Plane handle side and how far along each of its two axes it sits (the axes are 0.5 long). */
const PLANE_SIDE = 0.085, PLANE_AT = 0.3;
const none = new THREE.BufferGeometry();
/** Plane handle colours by the model plane they move in. */
const PLANE_COLORS = { XZ: 0xffd23f, YZ: 0x3fd0e0, XY: 0xb05cff };

/** A square in model plane `axis` ('XY', 'YZ' or 'XZ') in the user's positive quarter: the model's
 *  -Z is the user's +Y. `thick` gives a thin box (for picking) instead of a flat square. */
function planeSquare(axis, side, thick = 0) {
    const g = thick ? new THREE.BoxGeometry(side, side, thick) : new THREE.PlaneGeometry(side, side);
    if (axis === 'YZ') g.rotateY(Math.PI / 2);
    if (axis === 'XZ') g.rotateX(-Math.PI / 2);
    const at = { XY: [1, 1, 0], YZ: [0, 1, -1], XZ: [1, 0, -1] }[axis];
    return g.translate(at[0] * PLANE_AT, at[1] * PLANE_AT, at[2] * PLANE_AT);
}

/** Restyle `tc` (a TransformControls) in place; returns it. */
export function plasticityGizmo(tc, { size = 0.75, focus = null } = {}) {
    tc.size = size;
    // The model is y-up and the user's Z is up: the model's Y axis is the user's Z (blue) and its
    // Z the user's Y (green), as Plasticity colours them.
    tc.setColors?.(0xff3b3b, 0x3d7bff, 0x2fd35a, 0xffd23f);
    const gizmo = tc._gizmo?.gizmo;
    if (!gizmo) return tc;
    for (const mode of ['translate', 'scale']) {
        const group = gizmo[mode];
        if (!group) continue;
        for (const m of group.children) {
            if (!m.isMesh) continue;
            // three.js bakes each handle's place into its geometry: read it back from the bounds.
            m.geometry.computeBoundingBox();
            const c = m.geometry.boundingBox.getCenter(new THREE.Vector3()), axis = m.name;
            if (axis === 'X' || axis === 'Y' || axis === 'Z') {
                const k = { X: 'x', Y: 'y', Z: 'z' }[axis];
                // The user's +Y is the model's -Z: that axis is drawn on its minus side.
                const plus = axis === 'Z' ? -1 : 1;
                if (axis === 'Z') { m.geometry = m.geometry.clone().scale(1, 1, -1); m.geometry.computeBoundingBox(); }
                // The axis line stays; arrow heads and scale boxes become a cube on the plus side.
                const long = m.geometry.boundingBox.getSize(new THREE.Vector3())[k] > 0.3;
                // Move's tip is an arrow, Scale's a cube (Plasticity: the "gizmo Y arrow" of Move).
                if (!long && Math.abs(c[k]) > 0.2) m.geometry = c[k] * plus > 0 ? (mode === 'translate' ? cone(axis, Math.sign(c[k]), c) : cube.clone().translate(c.x, c.y, c.z)) : none;
                if (long) m.userData.line = k;
            } else if (axis === 'XY' || axis === 'YZ' || axis === 'XZ') {
                m.geometry = planeSquare(axis, PLANE_SIDE);
                m.material = m.material.clone();
                m.material.side = THREE.DoubleSide;
                m.material.opacity = m.material._opacity = 0.75;
                // Plasticity's plane squares: yellow for the ground (the user's XY), cyan and
                // purple for the upright planes (which is which is inferred).
                m.material.color.set(PLANE_COLORS[axis]);
                m.material._color = m.material.color.clone();
            } else if (axis === 'XYZ') {
                m.geometry = focus ? dashedRing() : ring;
                m.material = m.material.clone();
                m.material.color.set(focus ? focus.accent : 0xffffff);
                m.material.opacity = m.material._opacity = 1;
                m.userData.billboard = true;
            }
        }
    }
    // Rotate (from the open-source Plasticity's rotate gizmo): a ring per axis whose back half the
    // pivot hides (three.js already draws the front half, turned to the eye), and a white ring a
    // little larger (0.8 against the axis rings' 0.7) that turns about the view; no trackball.
    const ROTATE_SCREEN = 0.5 * 0.8 / 0.7;
    for (const m of gizmo.rotate?.children ?? []) {
        if (!m.isMesh) continue;
        if (m.name === 'XYZE') m.visible = false, m.geometry = none;
        else if (m.name === 'E') {
            m.geometry = m.geometry.clone().scale(ROTATE_SCREEN / 0.75, ROTATE_SCREEN / 0.75, ROTATE_SCREEN / 0.75);
            m.material = m.material.clone();
            m.material.color.set(0xffffff);
            m.material.opacity = m.material._opacity = 1;
            m.material._color = m.material.color.clone();
        }
    }
    for (const m of tc._gizmo.picker?.rotate?.children ?? []) {
        if (m.name === 'XYZE') m.geometry = none;
        if (m.name === 'E') m.geometry = m.geometry.clone().scale(ROTATE_SCREEN / 0.75, ROTATE_SCREEN / 0.75, ROTATE_SCREEN / 0.75);
    }
    // The invisible pick targets follow the plane squares to their new places.
    for (const mode of ['translate', 'scale']) for (const m of tc._gizmo.picker?.[mode]?.children ?? []) {
        if (m.isMesh && (m.name === 'XY' || m.name === 'YZ' || m.name === 'XZ')) m.geometry = planeSquare(m.name, PLANE_SIDE * 1.5, 0.01);
    }
    // The active handle (hovered, dragged, or locked from the keyboard: tc.lockedAxis, in three's
    // names) lights in its own colour, lighter and opaque, and its line draws thicker, as
    // Plasticity's do (line width 2 to 3), in place of three.js's one yellow.
    const THICK = 1.6;
    for (const group of [gizmo.translate, gizmo.scale]) for (const m of group?.children ?? []) {
        if (!m.isMesh || !m.name) continue;
        const before = m.onBeforeRender;
        m.onBeforeRender = (...args) => {
            before.apply(m, args);
            const active = tc.dragging ? tc.axis : (tc.lockedAxis ?? tc.axis), mat = m.material;
            if (!mat._color) return;
            const on = !!active && (m.name === active || active.split('').includes(m.name));
            mat.color.copy(on ? lit(mat._color) : mat._color);
            mat.opacity = on ? 1 : mat._opacity;
            if (on && m.userData.line) {
                m.scale.multiply(new THREE.Vector3(THICK, THICK, THICK).setComponent('xyz'.indexOf(m.userData.line), 1));
                m.updateMatrixWorld(true);
            }
        };
    }
    // The centre ring faces the camera, as Plasticity's does.
    for (const group of [gizmo.translate, gizmo.scale]) for (const m of group?.children ?? []) {
        if (!m.userData.billboard) continue;
        m.onBeforeRender = (renderer, scene, camera) => {
            m.quaternion.copy(camera.quaternion);
            m.parent && m.quaternion.premultiply(m.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
            m.updateMatrixWorld(true);
        };
    }
    return tc;
}
