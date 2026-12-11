import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHADING_MODES, reflects, setShading, shadingOf, sunFrame } from '../src/app/viewportRender.js';
import { iconNames } from '../src/app/icons.js';

const view = () => ({ faces: true, edges: true, render: false, renderLevel: 'material' });

test('the five shading modes, in Blender\'s order, each with an icon', () => {
    assert.deepEqual(SHADING_MODES.map(m => m.id), ['wire', 'solid', 'material', 'rendered', 'traced']);
    const names = new Set(iconNames());
    for (const m of SHADING_MODES) assert.ok(names.has(`shade-${m.id}`), m.id);
    for (const n of ['save-image', 'studio-snapshot', 'open-studio', 'ground-shadow', 'ws-model', 'ws-studio', 'ws-render']) assert.ok(names.has(n), n);
});

test('setting a shading mode reads back as that mode', () => {
    for (const { id } of SHADING_MODES) assert.equal(shadingOf(setShading(view(), id)), id);
});

test('the old switches still say which mode is on', () => {
    // The Render toggle on its own is Material preview (Plasticity's Render mode).
    assert.equal(shadingOf({ ...view(), render: true }), 'material');
    // Faces off is Wireframe, whatever else is on.
    assert.equal(shadingOf({ ...view(), faces: false, render: true }), 'wire');
    // Render off is Solid, even if Rendered was picked before.
    assert.equal(shadingOf({ ...view(), render: false, renderLevel: 'traced' }), 'solid');
    // Turning Render back on returns to the level picked before.
    const v = setShading(view(), 'rendered');
    v.render = false; v.render = true;
    assert.equal(shadingOf(v), 'rendered');
});

test('wireframe keeps the edges on', () => {
    const v = { ...view(), edges: false };
    setShading(v, 'wire');
    assert.equal(v.edges, true);
    assert.equal(v.faces, false);
});

test('only glossy or metal faces reflect in Rendered', () => {
    assert.equal(reflects({ metalness: 1, roughness: 0.5 }), true);
    assert.equal(reflects({ metalness: 0, roughness: 0.2 }), true);
    assert.equal(reflects({ metalness: 0, roughness: 0.85 }), false); // the default clay face
    assert.equal(reflects({ metalness: 1, roughness: 0.1, visible: false }), false);
    assert.equal(reflects(null), false);
});

test('the shadow light stands above the solids and the floor at their foot', () => {
    const box = new THREE.Box3(new THREE.Vector3(-10, 5, -20), new THREE.Vector3(30, 25, 0));
    const f = sunFrame(box);
    assert.equal(f.floorY, 5);
    assert.ok(f.position.y > box.max.y + f.radius);
    assert.deepEqual(f.center.toArray(), [10, 15, -10]);
});

test('the ground shadow is drawn again only when a solid changes, not when the view moves', async () => {
    const { shadowKey } = await import('../src/app/viewportRender.js');
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    m.updateMatrixWorld();
    const k = shadowKey([m]);
    assert.equal(shadowKey([m]), k);
    m.position.x = 2; m.updateMatrixWorld();
    assert.notEqual(shadowKey([m]), k);
    const moved = shadowKey([m]);
    m.geometry.attributes.position.needsUpdate = true; // bumps the version: the shape changed
    assert.notEqual(shadowKey([m]), moved);
    assert.notEqual(shadowKey([m], false), shadowKey([m], true));
});

test('the camera key follows orbiting, zooming and resizing', async () => {
    const { cameraKey } = await import('../src/app/viewportRender.js');
    const c = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    c.updateMatrixWorld();
    const k = cameraKey(c, 800, 600);
    assert.equal(cameraKey(c, 800, 600), k);
    assert.notEqual(cameraKey(c, 801, 600), k);
    c.position.set(0, 0, 5); c.updateMatrixWorld();
    const moved = cameraKey(c, 800, 600);
    assert.notEqual(moved, k);
    c.fov = 30; c.updateProjectionMatrix();
    assert.notEqual(cameraKey(c, 800, 600), moved);
});

test('the stage key light starts as Witness Studio\'s (3, 6, 4) white light and warms with kelvin', async () => {
    const { KEY_DEFAULTS, keyColor } = await import('../src/app/viewportRender.js');
    const { sunPosition } = await import('../src/app/studio/instrument-math.js');
    const p = sunPosition(KEY_DEFAULTS.azimuth, KEY_DEFAULTS.elevation, Math.hypot(3, 6, 4));
    for (const [i, v] of [3, 6, 4].entries()) assert.ok(Math.abs(p[i] - v) < 0.02, `${p}`);
    assert.equal(keyColor(KEY_DEFAULTS.kelvin), '#ffffff');
    assert.match(keyColor(3200), /^#ff[0-9a-f]{4}$/);
});

test('the moving view\'s resolution follows the frame rate and settles', async () => {
    const { nextScale, MIN_SCALE } = await import('../src/app/viewportRender.js');
    assert.equal(nextScale(1, 16), 1, 'a GPU that keeps up stays at full size');
    assert.ok(nextScale(1, 120) < 1, 'a slow frame lowers it');
    assert.equal(nextScale(MIN_SCALE, 500), MIN_SCALE, 'a pause is not a slow frame');
    let k = 1;
    for (let i = 0; i < 40; i++) k = nextScale(k, 200);
    assert.equal(k, MIN_SCALE, 'never below the floor');
    for (let i = 0; i < 40; i++) k = nextScale(k, 10);
    assert.equal(k, 1, 'and back to full size when there is room');
    assert.equal(nextScale(0.7, 28), 0.7, 'steady between the two thresholds');
});

test('real-time depth of field blurs more at a lower f-number and the same at any model size', async () => {
    const { bokehAperture } = await import('../src/app/viewportRender.js');
    assert.ok(bokehAperture(1.4, 50) > bokehAperture(2.8, 50) && bokehAperture(2.8, 50) > bokehAperture(8, 50));
    assert.ok(Math.abs(bokehAperture(2.8, 50) * 50 - bokehAperture(2.8, 5000) * 5000) < 1e-12);
});

test('moving view: smooth edges unless the GPU is at its lowest scale', async () => {
    const { moveSamples, MIN_SCALE } = await import('../src/app/viewportRender.js');
    assert.equal(moveSamples(1), 4);
    assert.equal(moveSamples(0.7), 2);
    assert.equal(moveSamples(MIN_SCALE), 0);
});

test('bounce light: the sample pattern turns every still frame', async () => {
    const { bounceTurn, BOUNCE_DEFAULT, BouncePass } = await import('../src/app/bouncePass.js');
    const turns = new Set(Array.from({ length: 16 }, (_, n) => bounceTurn(n).toFixed(4)));
    assert.equal(turns.size, 16);
    assert.ok([...turns].every(t => t >= 0 && t < 2 * Math.PI));
    const pass = new BouncePass(new THREE.PerspectiveCamera(), { depthTexture: null, normalTexture: null });
    assert.equal(pass.strength, BOUNCE_DEFAULT);
});

test('Path traced is prepared while the view is still: loaded first, then scene and compile once per scene', async () => {
    const { ViewportRender } = await import('../src/app/viewportRender.js');
    const warm = ViewportRender.prototype.warmTracer;
    let started = 0, prepared = 0, compiles = 0, key = 'a';
    const material = { onBeforeRender() {}, set needsUpdate(v) { if (v) compiles++; } };
    const self = {
        tracerState: 'none', scene: new THREE.Scene(), camKey: 'c',
        startTracer() { started++; this.tracerState = 'loading'; },
        meshes: () => [new THREE.Mesh()],
        tracedCamera: c => c,
        prepareTrace() { prepared++; return key; },
    };
    const cam = new THREE.PerspectiveCamera();
    assert.equal(warm.call(self, cam), false);
    assert.equal(started, 1);
    assert.equal(warm.call(self, cam), false); // still loading
    self.tracerState = 'ready';
    self.tracer = { isCompiling: false, _pathTracer: { material } };
    assert.equal(warm.call(self, cam), true);
    assert.equal(warm.call(self, cam), false); // same scene: no second compile
    assert.equal(compiles, 1);
    key = 'b';
    assert.equal(warm.call(self, cam), true);
    assert.equal(compiles, 2);
    self.tracer.isCompiling = true;
    key = 'c';
    assert.equal(warm.call(self, cam), false); // waits for the compile in progress
    assert.equal(prepared, 3);
});

test('handing a scene to the tracer leaves Rendered\'s own methods alone (back to Rendered works)', async () => {
    const { ViewportRender } = await import('../src/app/viewportRender.js');
    const self = Object.create(ViewportRender.prototype);
    Object.assign(self, { traceLook: () => null, scene: new THREE.Scene(), groundShadow: false, stage: 'plain', key: {}, camKey: 'c', fitShadow: () => null });
    const cam = new THREE.PerspectiveCamera();
    self.tracer = { camera: cam, setScene() {}, updateMaterials() {}, updateEnvironment() {}, updateCamera() {}, scene: new THREE.Scene() };
    const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    m.updateMatrixWorld();
    self.prepareTrace(cam, [m]);
    m.material.color.set(0xff0000);
    self.prepareTrace(cam, [m]);
    assert.equal(typeof self.looksKey, 'function');
    assert.equal(typeof self.sceneKey, 'function');
    assert.equal(typeof self.materialKey, 'function');
});
