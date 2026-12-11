// Viewport shading modes, drawn in the model window itself (as Blender's viewport header offers
// Wireframe, Solid, Material Preview and Rendered). Wireframe, Solid and Material preview are the
// app's own drawing (edges only, the shader/matcap modes, and Plasticity's Render mode). The two
// below are drawn here:
//  - Rendered: the solids alone through screen-space reflections, with a soft shadow on the
//    ground, then every overlay (grid, edges, curves, handles, previews) drawn on top, hidden
//    where a solid is in front of it.
//    As other WebGL viewers do (Sketchfab, Speckle, model-viewer), the costly parts run only when
//    they must: the ground shadow is drawn again only when the solids change; while the view moves
//    the reflections wait (the frame is the material preview with the shadow), and once it is
//    still the reflected frame is drawn once and kept, only the overlays being drawn over it again.
//  - Path traced: three-gpu-pathtracer (MIT, vendored) accumulates samples of the solids while the
//    view is still; while it moves, or while a command edits the model, Rendered shows instead.
// Neither mode changes the model, the selection or the materials.
import { kelvinToHex, sunPosition } from './studio/instrument-math.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Finisher } from './finish.js';
import { DECODE_HDR_GLSL } from './webgpuRender.js';
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { BouncePass, BOUNCE_DEFAULT, bounceTurn } from './bouncePass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** How long the view must be still before the reflections are drawn (ms). */
export const SETTLE_MS = 150;
/** A kept Rendered frame is drawn again at least this often, in case something unseen changed (ms). */
export const KEEP_MS = 1000;
/**
 * A still Rendered view is drawn this many times, each with the camera shifted by under a pixel,
 * and the frames averaged: clean edges and highlights (the reflections and contact shadow have
 * no multisampling of their own).
 */
export const STILL_FRAMES = 16;
/** Sub-pixel shifts in -0.5..0.5, spread evenly (Halton 2, 3). */
export function jitter(n) {
    const h = (i, b) => { let f = 1, r = 0; for (i += 1; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
    return [h(n, 2) - 0.5, h(n, 3) - 0.5];
}

/** A key that changes when the ground shadow must be drawn again: the solids' shapes and places. */
export function shadowKey(meshes, groundShadow = true) {
    let k = groundShadow ? 'g' : 'n';
    for (const m of meshes) k += `|${m.uuid}:${m.geometry?.uuid}:${m.geometry?.attributes?.position?.version ?? 0}:${m.matrixWorld.elements.join(',')}`;
    return k;
}

/** A key of what the camera sees from: changes when the view moves, turns, zooms or resizes. */
export function cameraKey(camera, width = 0, height = 0) {
    return `${camera.uuid}:${width}x${height}:${camera.matrixWorld.elements.join(',')}:${camera.projectionMatrix.elements.join(',')}`;
}

/** While the view moves the solids are drawn no smaller than this share of the canvas (each way). */
export const MIN_SCALE = 0.4;

/** True when a 4×4 grid of the canvas's pixels is all pure black (used to see a failed copy). */
export function pureBlack(renderer, w, h) {
    const gl = renderer.getContext(), px = new Uint8Array(4);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        gl.readPixels(Math.floor(w * (i + 0.5) / 4), Math.floor(h * (j + 0.5) / 4), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (px[0] || px[1] || px[2]) return false;
    }
    return true;
}

/**
 * Multisample count for the moving view at a share `scale` of the canvas. Full size gets 4. A reduced
 * view gets 2, because its pixels are larger and stair-steps show more. The lowest scale gets none:
 * that GPU has no time to spare.
 */
export function moveSamples(scale) {
    if (scale >= 1) return 4;
    return scale > MIN_SCALE + 0.05 ? 2 : 0;
}
/**
 * The next moving-frame scale from the last one and the time the last frame took: down when a frame
 * runs past 36 ms (under about 28 a second), back up when it has room (under 20 ms), in steps that
 * settle instead of hunting; a long gap (the first frame after a pause) is not a slow frame.
 */
export function nextScale(scale, ms) {
    if (!(ms > 0) || ms > 400) return scale;
    if (ms > 36) return Math.max(MIN_SCALE, +(scale * Math.max(0.7, Math.sqrt(30 / ms))).toFixed(3));
    if (ms < 20 && scale < 1) return Math.min(1, +(scale * 1.08).toFixed(3));
    return scale;
}

/**
 * The real-time depth of field's strength for an f-number: the blur grows with the distance from
 * the focus plane and reaches about 1% of the picture's width one model radius away at f/2.8
 * (half that at f/5.6), so a product shot has a soft background without losing the subject.
 */
export const bokehAperture = (fStop, radius) => 0.01 * (2.8 / Math.max(0.5, fStop)) / Math.max(1e-6, radius);

/** Witness Studio's key light: from the front right and above ((3, 6, 4) from the model), white. */
export const KEY_DEFAULTS = { azimuth: 36.9, elevation: 50.2, intensity: 2, kelvin: 6600 };
/** The key light's colour for a temperature: white at the default, warmer below, cooler above. */
export const keyColor = kelvin => (kelvin === KEY_DEFAULTS.kelvin ? '#ffffff' : kelvinToHex(kelvin));

export const SHADING_MODES = [
    { id: 'wire', name: 'Wireframe', key: 'Shift+Z', use: 'edges only, faces hidden' },
    { id: 'solid', name: 'Solid', use: 'the shader and matcap colours, for modelling and surface checks' },
    { id: 'material', name: 'Material preview', use: 'lit by the environment with the materials (Plasticity\'s Render mode)' },
    { id: 'rendered', name: 'Rendered', use: 'material preview with reflections and a soft ground shadow, in real time' },
    { id: 'traced', name: 'Path traced', use: 'path-traced light, shadows and reflections that fill in while the view is still' },
];

/** The shading mode the view's switches add up to. */
export function shadingOf(view) {
    if (!view.faces) return 'wire';
    if (!view.render) return 'solid';
    return view.renderLevel === 'rendered' || view.renderLevel === 'traced' ? view.renderLevel : 'material';
}

/** Sets the view's switches for a shading mode (the edge, face and render toggles keep working). */
export function setShading(view, id) {
    if (id === 'wire') { view.faces = false; view.edges = true; view.render = false; return view; }
    view.faces = true;
    if (id === 'solid') { view.render = false; return view; }
    view.render = true;
    view.renderLevel = id === 'rendered' || id === 'traced' ? id : 'material';
    return view;
}

/** A material reflects in Rendered when it is glossy or metal; matte ones keep their own colour. */
export const reflects = m => !!m && m.visible !== false && ((m.metalness ?? 0) > 0.4 || (m.roughness ?? 1) < 0.45);

/** The shadow-casting light's box: wraps the solids' bounds, looking down the model's up (+y). */
export function sunFrame(box) {
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(1e-3, box.getSize(new THREE.Vector3()).length() / 2);
    return { center: c, radius: r, floorY: box.min.y, position: new THREE.Vector3(c.x - 0.9 * r, c.y + 3 * r, c.z - 0.6 * r) };
}

const SIZE = new THREE.Vector2();

/** A white disc fading to clear at its rim: the studio floor's alpha, so it has no horizon edge. */
function fadeTexture() {
    const n = 256, data = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const d = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
        const a = Math.round(255 * Math.max(0, Math.min(1, (1 - d) / 0.7)) ** 1.5);
        data.set([a, a, a, 255], (y * n + x) * 4);
    }
    const t = new THREE.DataTexture(data, n, n);
    t.needsUpdate = true;
    return t;
}

export class ViewportRender {
    /**
     * @param {object} o
     * @param {THREE.WebGLRenderer} o.renderer
     * @param {THREE.Scene} o.scene
     * @param {THREE.Object3D[]} o.solids groups whose meshes are the model (bodies, instances)
     * @param {(msg: string) => void} [o.say] short status messages (sample count, fallbacks)
     * @param {() => Promise<object>} [o.loadTracer] imports the path tracer (for tests)
     */
    constructor({ renderer, scene, solids, say = () => {}, loadTracer, traceLook = () => null }) {
        // traceLook(mesh): what the tracer should use for a textured mesh ({ key, geometry, material }
        // with UVs and standard maps, since the viewport lays its maps on in its own shader), or null.
        Object.assign(this, { renderer, scene, solids, say, traceLook });
        this.loadTracer = loadTracer ?? (() => import('../vendor/pathtracer.js'));
        this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.55, depthWrite: false }));
        this.floor.rotation.x = -Math.PI / 2;
        this.floor.receiveShadow = true;
        this.floor.renderOrder = -1;
        this.floor.visible = false;
        this.floor.userData.viewportRender = true;
        this.sun = new THREE.DirectionalLight(0xffffff, 0);
        this.sun.castShadow = true;
        this.sun.shadow.mapSize.set(2048, 2048); // drawn only when the solids change, so it can be sharp
        this.sun.shadow.radius = 18;
        this.sun.shadow.blurSamples = 24;
        this.sun.visible = false;
        this.sun.userData.viewportRender = true;
        scene.add(this.floor, this.sun, this.sun.target);
        this.groundShadow = true;
        // Stage: 'studio' (Witness Studio's look: a soft grey floor that fades out, a key light from
        // the front right casting the shadow) or 'shadow' (only a shadow on an invisible ground).
        this.stage = 'studio';
        // The Studio stage's key light, as Witness Studio's panel and light ball set it: where it comes
        // from (degrees round the model and above the floor), how strong, and its colour temperature.
        this.key = { ...KEY_DEFAULTS };
        // Diffuse bounce light between near surfaces (0 = off), see bouncePass.js.
        this.bounceStrength = BOUNCE_DEFAULT;
        this.shadowFloor = this.floor.material;
        this.studioFloor = new THREE.MeshStandardMaterial({ color: 0x55575c, roughness: 0.45, transparent: true, depthWrite: false, alphaMap: fadeTexture() });
        this.maxSamples = 256;
        // The moving view's buffer and its share of the canvas (dynamic resolution, see renderMoving).
        this.moveTarget = null;
        this.moveScale = 1;
        this.lastMoving = 0;
        this.composer = null;
        this.ssr = null;
        this.ssrCamera = null;
        this.tracer = null;
        this.tracerState = 'none'; // none · loading · ready · failed
        this.traceKey = '';
        this.camKey = '';
        this.lastMove = 0;
        this.active = null;
        this.depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
        this.shadowState = '';
        this.frame = null;
        this.kept = { key: '', at: 0 };
        // Exposure, tone curve, bloom and the rest on the way to the screen (finish.js).
        this.finish = new Finisher(renderer);
        // Path traced noise is filtered while the picture builds up, guided by the surfaces' normals
        // and depths from a quick raster pass (drawn again when the view or solids change).
        this.denoise = true;
        this.guide = null;
        this.guideKey = '';
        this.guideMat = new THREE.ShaderMaterial({
            vertexShader: 'varying vec3 vN; varying float vD; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
            fragmentShader: 'varying vec3 vN; varying float vD; void main() { vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; gl_FragColor = vec4(n * 0.5 + 0.5, vD); }',
            side: THREE.DoubleSide,
        });
        // Copies a kept frame to the canvas as it is (already in screen colours).
        this.blit = new FullScreenQuad(new THREE.ShaderMaterial({
            uniforms: { tDiffuse: { value: null } },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
            depthTest: false, depthWrite: false,
        }));
    }

    /** True while the view moves (or a command or drag edits the model), and for a moment after. */
    moving(camera, busy = false) {
        const w = this.renderer.domElement.width, h = this.renderer.domElement.height;
        const key = cameraKey(camera, w, h), now = performance.now();
        if (key !== this.camKey) { this.camKey = key; this.lastMove = now; }
        if (busy) this.lastMove = now;
        return now - this.lastMove <= SETTLE_MS;
    }

    /** Draws the ground shadow again only when the solids changed (it doesn't depend on the view). */
    updateShadow(meshes) {
        if (this.stage === 'studio') { this.sun.intensity = this.key.intensity; this.sun.color.set(keyColor(this.key.kelvin)); }
        const key = `${shadowKey(meshes, this.groundShadow)}:${this.stage}:${this.key.azimuth}:${this.key.elevation}`;
        if (key === this.shadowState) return this.frame;
        this.shadowState = key;
        this.frame = this.fitShadow(meshes);
        // On the Studio stage the key light's shadow falls on the solids too (on themselves and on
        // each other), with a defined edge, as in Witness Studio; Shadow only keeps the soft blob
        // under the model and leaves the solids as Material preview lights them.
        const studio = this.stage === 'studio';
        const type = studio ? THREE.PCFShadowMap : THREE.VSMShadowMap;
        if (this.renderer.shadowMap.type !== type) {
            this.renderer.shadowMap.type = type;
            this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
            this.scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
        }
        for (const m of meshes) { m.castShadow = true; m.receiveShadow = studio; }
        this.renderer.shadowMap.needsUpdate = true;
        return this.frame;
    }

    /** What a kept Rendered frame depends on besides the view: the looks, lights and surroundings. */
    looksKey(meshes) {
        const s = this.scene, bg = s.background;
        const look = x => `${x.uuid}:${x.version}:${x.visible}:${x.color?.getHexString()}:${x.emissive?.getHexString()}:${x.roughness}:${x.metalness}:${x.opacity}`;
        return meshes.map(m => `${m.visible}:${[].concat(m.material).map(look).join(',')}`).join('|')
            + `|${this.sun.intensity}:${this.sun.color.getHexString()}|${s.environment?.uuid}:${s.environmentIntensity}:${s.environmentRotation.y}:${bg?.isColor ? bg.getHexString() : `${bg?.uuid}:${bg?.version}`}:${s.backgroundBlurriness}`;
    }

    /** Meshes of the model as shown now. */
    meshes() {
        const out = [];
        for (const g of this.solids) g?.traverseVisible(o => { if (o.isMesh && !o.userData.viewportRender) out.push(o); });
        return out;
    }

    /** Turn the shadow light and floor on for Rendered and Path traced, off otherwise. */
    setMode(mode) {
        const on = mode === 'rendered' || mode === 'traced';
        if (on === !!this.active) { this.active = on ? mode : null; return; }
        this.active = on ? mode : null;
        this.sun.visible = on;
        this.renderer.shadowMap.enabled = on;
        this.renderer.shadowMap.type = this.stage === 'studio' ? THREE.PCFShadowMap : THREE.VSMShadowMap;
        this.renderer.shadowMap.autoUpdate = false;
        this.shadowState = '';
        this.kept.key = '';
        this.scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
        if (!on) { this.floor.visible = false; this.disposeComposer(); for (const m of this.meshes()) m.receiveShadow = false; }
    }

    disposeComposer() {
        if (!this.composer) return;
        this.composer.passes.forEach(p => p.dispose?.());
        this.composer.renderTarget1.dispose();
        this.composer.renderTarget2.dispose();
        this.composer = null; this.ssr = null; this.ao = null; this.bounce = null; this.bokeh = null; this.ssrCamera = null;
        this.acc?.target.dispose(); this.acc = null;
        this.moveTarget?.dispose(); this.moveTarget = null;
    }

    /** Hides everything but the solids (and the floor and lights) while fn runs. */
    solidsOnly(fn, { floor = true } = {}) {
        const hidden = [];
        const hide = o => { if (o.visible) { o.visible = false; hidden.push(o); } };
        for (const c of this.scene.children) if (!this.solids.includes(c) && !c.isLight && c !== this.floor && c !== this.sun.target) hide(c);
        for (const g of this.solids) g?.traverse(o => { if ((o.isLine || o.isLineSegments || o.isPoints) && o.visible) hide(o); });
        if (!floor) hide(this.floor);
        try { return fn(); } finally { for (const o of hidden) o.visible = true; }
    }

    /** Fits the floor and the shadow light to the solids. */
    fitShadow(meshes) {
        const box = new THREE.Box3();
        for (const m of meshes) box.expandByObject(m);
        if (box.isEmpty()) { this.floor.visible = false; return null; }
        const f = sunFrame(box), studio = this.stage === 'studio';
        this.floor.visible = this.groundShadow;
        this.floor.material = studio ? this.studioFloor : this.shadowFloor;
        this.floor.position.set(f.center.x, f.floorY - 1e-3 * f.radius, f.center.z);
        this.floor.scale.setScalar(f.radius * (studio ? 30 : 8));
        // Studio's key light: up and to the front right (its (3, 6, 4) from a model of size 1).
        if (studio) f.position.copy(f.center).add(new THREE.Vector3(...sunPosition(this.key.azimuth, this.key.elevation, 1)).multiplyScalar(3.5 * f.radius));
        this.sun.intensity = studio ? this.key.intensity : 0;
        this.sun.color.set(studio ? keyColor(this.key.kelvin) : '#ffffff');
        this.sun.position.copy(f.position);
        this.sun.target.position.copy(f.center);
        this.sun.target.updateMatrixWorld();
        const cam = this.sun.shadow.camera;
        cam.left = cam.bottom = -2 * f.radius; cam.right = cam.top = 2 * f.radius;
        cam.near = 0.1 * f.radius; cam.far = 8 * f.radius;
        cam.updateProjectionMatrix();
        this.sun.shadow.radius = studio ? 2.5 : 18;
        this.sun.shadow.bias = studio ? -4e-4 : -1e-4;
        this.sun.shadow.normalBias = (studio ? 0.004 : 0.01) * f.radius;
        return f;
    }

    /** Draws the overlays over a frame already drawn: hidden where the solids are in front. */
    overlays(camera) {
        const r = this.renderer, s = this.scene, bg = s.background, auto = r.autoClear;
        r.autoClear = false;
        try {
            r.clearDepth();
            // The solids' depth only, so the grid and edges behind them stay hidden.
            this.solidsOnly(() => { s.overrideMaterial = this.depthOnly; s.background = null; r.render(s, camera); }, { floor: false });
            s.overrideMaterial = null;
            // Everything else in its own colours (the solids' faces turned off for this pass).
            const faces = new Set();
            for (const m of this.meshes()) for (const mat of [].concat(m.material)) if (mat.visible) faces.add(mat);
            for (const mat of faces) mat.visible = false;
            const floor = this.floor.visible;
            this.floor.visible = false;
            try { r.render(s, camera); } finally { for (const mat of faces) mat.visible = true; this.floor.visible = floor; }
        } finally { s.overrideMaterial = null; s.background = bg; r.autoClear = auto; }
    }

    /**
     * One Rendered frame of the solids (reflections and ground shadow), without the overlays.
     * fast: the view is moving, so the reflections wait (the shadow is kept from before).
     */
    beauty(camera, meshes, { fast = false, dof = null } = {}) {
        const r = this.renderer;
        const f = this.updateShadow(meshes);
        const w = r.domElement.width, h = r.domElement.height;
        if (fast || !camera.isPerspectiveCamera) {
            // Moving, or orthographic (screen-space reflections are built for perspective views).
            this.kept.key = '';
            this.solidsOnly(() => r.render(this.scene, camera));
            return;
        }
        if (this.composer && this.ssrCamera !== camera) this.disposeComposer();
        if (!this.composer) {
            this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType }));
            this.composer.setPixelRatio(1);
            // Left in the composer's buffer and copied to the canvas, so a still view draws it once.
            this.composer.renderToScreen = false;
            this.ssr = new SSRPass({ renderer: r, scene: this.scene, camera, width: w, height: h, selects: [] });
            this.ssr.blur = true;
            this.composer.addPass(this.ssr);
            // Contact shadows: ambient occlusion where parts meet each other and the floor.
            this.ao = new GTAOPass(this.scene, camera, w, h);
            this.ao.blendIntensity = 1;
            this.composer.addPass(this.ao);
            this.aoRadius = 0;
            // Bounce light: near surfaces light each other with their colour.
            this.bounce = new BouncePass(camera, this.ao);
            this.composer.addPass(this.bounce);
            // Depth of field in real time: what is nearer or farther than the focus distance blurs.
            this.bokeh = new BokehPass(this.scene, camera, { focus: 1, aperture: 0, maxblur: 0.012 });
            this.bokeh.enabled = false;
            this.composer.addPass(this.bokeh);
            // Left linear: the finish draws it to the screen.
            this.ssrCamera = camera;
            this.kept.key = '';
        }
        if (this.composer.renderTarget1.width !== w || this.composer.renderTarget1.height !== h) { this.composer.setSize(w, h); this.kept.key = ''; }
        const now = performance.now();
        const key = `${this.camKey}#${this.shadowState.length}:${this.shadowState === this.kept.shadow}#${this.looksKey(meshes)}#${dof ? `${dof.fStop}:${dof.focusDistance.toFixed(3)}` : ''}#${this.bounceStrength}`;
        if (!this.acc || this.acc.target.width !== w || this.acc.target.height !== h) {
            this.acc?.target.dispose();
            this.acc = { target: new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType }), n: 0, quad: this.acc?.quad ?? new FullScreenQuad(new THREE.ShaderMaterial({
                uniforms: { tex: { value: null }, weight: { value: 1 } },
                vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
                fragmentShader: 'uniform sampler2D tex; uniform float weight; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(tex, vUv).rgb, weight); }',
                transparent: true, depthTest: false, depthWrite: false,
            })) };
        }
        const changed = key !== this.kept.key || this.kept.shadow !== this.shadowState;
        if (changed) this.acc.n = 0;
        // Still and not yet smooth: one more shifted frame; a finished frame is refreshed now and then.
        if (this.acc.n < STILL_FRAMES || now - this.kept.at > KEEP_MS) {
            // Only glossy and metal faces reflect: matte ones were washed out by reflections of everything.
            this.ssr.selects = meshes.filter(m => reflects(m.material));
            const across = Math.max(1e-3, camera.position.length() + (f?.radius ?? 1));
            this.ssr.maxDistance = across;
            // Thin enough that rays don't smear across a surface they pass behind (streaks).
            this.ssr.thickness = (f?.radius ?? across) * 0.015;
            this.ssr.fresnel = true;
            this.ssr.distanceAttenuation = true;
            this.ssr.opacity = 0.6;
            this.ssr.depthRenderMaterial.uniforms.cameraNear.value = camera.near;
            this.ssr.depthRenderMaterial.uniforms.cameraFar.value = camera.far;
            // Contact shadow reach: a few percent of the model's size.
            const radius = Math.max(1e-3, (f?.radius ?? 1) * 0.25);
            if (Math.abs(radius - this.aoRadius) > 0.01 * radius) { this.ao.updateGtaoMaterial({ radius, thickness: radius, distanceExponent: 1, distanceFallOff: 0.6, scale: 1.2 }); this.aoRadius = radius; }
            const n = this.acc.n, [jx, jy] = jitter(n % STILL_FRAMES);
            // The viewport camera's near and far span the whole drawing space, which leaves the
            // depth buffer too coarse for contact shadows and reflections: hug the model for this draw.
            const keep = [camera.near, camera.far];
            if (f) {
                const d = camera.position.distanceTo(f.center);
                camera.near = Math.max(keep[0], d - 2 * f.radius, f.radius * 1e-3);
                camera.far = Math.min(keep[1], d + 32 * f.radius);
                // An ortho camera has no depth to hug safely, a perspective one does.
                if (!camera.isPerspectiveCamera || camera.far <= camera.near) [camera.near, camera.far] = keep;
                this.ssr.depthRenderMaterial.uniforms.cameraNear.value = camera.near;
                this.ssr.depthRenderMaterial.uniforms.cameraFar.value = camera.far;
            }
            this.bounce.enabled = this.bounceStrength > 0;
            this.bounce.strength = this.bounceStrength;
            this.bounce.radius = Math.max(1e-3, (f?.radius ?? 1) * 0.6);
            this.bounce.turn = bounceTurn(n);
            this.bokeh.enabled = !!dof;
            if (dof) {
                const u = this.bokeh.uniforms;
                u.focus.value = dof.focusDistance;
                u.aperture.value = bokehAperture(dof.fStop, f?.radius ?? dof.focusDistance);
                u.aspect.value = camera.aspect;
                u.nearClip.value = camera.near;
                u.farClip.value = camera.far;
            }
            if (n > 0) camera.setViewOffset(w, h, jx, jy, w, h);
            else camera.updateProjectionMatrix();
            try { this.solidsOnly(() => this.composer.render()); } finally {
                [camera.near, camera.far] = keep;
                if (n > 0) camera.clearViewOffset(); else camera.updateProjectionMatrix();
            }
            // Running average into the still frame (later refreshes count as one frame in sixteen).
            const q = this.acc.quad;
            q.material.uniforms.tex.value = this.composer.readBuffer.texture;
            q.material.uniforms.weight.value = 1 / Math.min(n + 1, STILL_FRAMES);
            const target = r.getRenderTarget(), auto = r.autoClear;
            r.setRenderTarget(this.acc.target);
            r.autoClear = false;
            if (n === 0) r.clear();
            q.render(r);
            r.autoClear = auto;
            r.setRenderTarget(target);
            this.acc.n = n + 1;
            this.kept = { key, shadow: this.shadowState, at: now };
        }
        // The kept frame to the canvas, finished.
        const target = r.getRenderTarget();
        r.setRenderTarget(null);
        this.finish.render(this.acc.target.texture, w, h);
        r.setRenderTarget(target);
    }

    /**
     * One frame of a moving view. The solids go to a buffer whose size follows the frame rate
     * (dynamic resolution: full size on a GPU that keeps up, down to MIN_SCALE on one that doesn't),
     * then to the screen through the finish, so the tone curve, exposure and bloom are the still
     * picture's; the overlays are drawn over it at the canvas's own resolution.
     */
    renderMoving(camera) {
        const r = this.renderer, now = performance.now();
        const w = r.domElement.width, h = r.domElement.height;
        if (this.lastMoving) this.moveScale = nextScale(this.moveScale, now - this.lastMoving);
        this.lastMoving = now;
        const k = this.moveScale;
        const mw = Math.max(1, Math.round(w * k)), mh = Math.max(1, Math.round(h * k));
        // Edges stay smooth while the view moves (multisampled); see moveSamples.
        const samples = moveSamples(k);
        if (!this.moveTarget || this.moveTarget.width !== mw || this.moveTarget.height !== mh || this.moveTarget.samples !== samples) {
            this.moveTarget?.dispose();
            this.moveTarget = new THREE.WebGLRenderTarget(mw, mh, { type: THREE.HalfFloatType, samples });
        }
        const target = r.getRenderTarget();
        r.setRenderTarget(this.moveTarget);
        r.clear();
        this.solidsOnly(() => r.render(this.scene, camera));
        r.setRenderTarget(null);
        this.finish.render(this.moveTarget.texture, mw, mh);
        r.setRenderTarget(target);
        this.overlays(camera);
    }

    /**
     * Draws a Rendered frame on WebGPU (see webgpuRender.js) and the overlays over it. `gpu` is the
     * loaded WebGPURendered, `look` its environment, background, exposure and bounce. Returns false
     * when WebGPU can't draw (the caller draws Rendered on WebGL).
     */
    renderGpu(camera, gpu, look) {
        if (gpu?.state !== 'ready') return false;
        const meshes = this.meshes();
        this.updateShadow(meshes);
        const r = this.renderer, w = r.domElement.width, h = r.domElement.height;
        const tex = gpu.render(camera, meshes, w, h, { ...look, sun: this.sun, floor: this.floor, giStrength: this.bounceStrength, textured: m => this.traceLook(m) });
        if (!tex) { this.say(`WEBGPU STOPPED · ${gpu.reason} · RENDERED USES WEBGL`); return false; }
        const target = r.getRenderTarget();
        r.setRenderTarget(null);
        // The WebGPU picture comes encoded (webgpuRender.js encodeHdr): decoded to linear colours in a
        // picture of its own, then finished like the WebGL picture (tone curve, exposure, bloom, vignette).
        this.gpuBlit ??= new FullScreenQuad(new THREE.ShaderMaterial({
            uniforms: { tDiffuse: { value: null } },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; ${DECODE_HDR_GLSL} void main() { gl_FragColor = vec4(decodeHdr(texture2D(tDiffuse, vUv).rgb), 1.0); }`,
            depthTest: false, depthWrite: false,
        }));
        if (!this.gpuLinear || this.gpuLinear.width !== w || this.gpuLinear.height !== h) {
            this.gpuLinear?.dispose();
            this.gpuLinear = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
        }
        this.gpuBlit.material.uniforms.tDiffuse.value = tex;
        r.setRenderTarget(this.gpuLinear);
        this.gpuBlit.render(r);
        r.setRenderTarget(null);
        this.finish.render(this.gpuLinear.texture, w, h);
        // The first frames are checked: a copy that comes through as pure black (the backdrop never is)
        // means this browser can't hand the WebGPU picture to WebGL, so Rendered goes back to WebGL.
        if ((gpu.checked ?? 0) < 6) {
            gpu.checked = (gpu.checked ?? 0) + 1;
            if (gpu.checked > 3 && pureBlack(r, w, h)) { gpu.fail('The WebGPU picture could not be shown in the viewport.'); r.setRenderTarget(target); return false; }
        }
        r.setRenderTarget(target);
        this.kept.key = '';
        this.overlays(camera);
        return true;
    }

    /** Draws a Rendered frame with overlays. Returns false when it couldn't (the caller draws as usual). */
    renderRendered(camera, { busy = false, dof = null } = {}) {
        try {
            const meshes = this.meshes();
            if (this.moving(camera, busy)) {
                // Moving: no reflections (they wait for a still view); the solids are drawn with the
                // kept shadow at a resolution that holds the frame rate, through the same finish as
                // the still picture, and the overlays go over them at full sharpness.
                this.kept.key = '';
                this.updateShadow(meshes);
                this.renderMoving(camera);
                return true;
            }
            this.lastMoving = 0;
            this.beauty(camera, meshes, { dof });
            this.overlays(camera);
            return true;
        } catch (e) {
            this.disposeComposer();
            this.say(`RENDERED FELL BACK TO MATERIAL PREVIEW · ${e.message ?? e}`);
            this.active = null;
            return false;
        }
    }

    /** A key that changes when the traced scene must be built again (geometry, placement, floor, light). */
    sceneKey(meshes, env) {
        return meshes.map(m => `${m.uuid}:${m.geometry.uuid}:${m.matrixWorld.elements.map(v => v.toFixed(4)).join(',')}:${this.traceLook(m)?.key ?? ''}`).join('|') + `|${env?.uuid}|${this.groundShadow}|${this.stage}|${Object.values(this.key).join(':')}`;
    }

    /** A key that changes when only the materials' looks change (no new BVH needed). */
    materialKey(meshes) {
        const look = x => `${x.uuid}:${x.color?.getHexString()}:${x.roughness}:${x.metalness}:${x.opacity}:${x.transmission}:${x.clearcoat}:${x.ior}:${x.map?.uuid}`;
        return meshes.map(m => [].concat(m.material).map(look).join(',')).join('|');
    }

    async startTracer() {
        this.tracerState = 'loading';
        try {
            const { WebGLPathTracer, PhysicalCamera } = await this.loadTracer();
            this.PhysicalCamera = PhysicalCamera ?? null;
            const t = new WebGLPathTracer(this.renderer);
            t.tiles.set(2, 2);
            t.minSamples = 1;
            t.renderDelay = 0;
            t.fadeDuration = 300;
            t.bounces = 5;
            t.filterGlossyFactor = 0.5;
            t.renderToCanvas = true;
            t.rasterizeScene = false;
            // The traced sum (linear) goes to the screen through the finish, faded in as the tracer does.
            t.renderToCanvasCallback = (target, renderer, quad) => {
                const auto = renderer.autoClear;
                renderer.autoClear = false;
                const denoise = this.denoise && this.guide && t.samples < this.maxSamples * 4 ? { guide: this.guide.texture, samples: t.samples, key: this.guideKey } : null;
                this.finish.render(target.texture, target.width, target.height, { opacity: quad.material.opacity, denoise });
                renderer.autoClear = auto;
            };
            this.tracer = t;
            this.tracerState = 'ready';
        } catch (e) {
            this.tracerState = 'failed';
            this.say(`PATH TRACER UNAVAILABLE · ${e.message ?? e} · SHOWING RENDERED`);
        }
    }

    /** The scene the tracer sees: copies of the solids (sharing geometry and materials) and a floor. */
    traceScene(meshes, env, envIntensity, envRotation, background = this.scene.background, backgroundBlur = 0) {
        const s = new THREE.Scene();
        for (const m of meshes) {
            const look = this.traceLook(m);
            const c = new THREE.Mesh(look?.geometry ?? m.geometry, look?.material ?? m.material);
            c.matrixAutoUpdate = false;
            c.matrix.copy(m.matrixWorld);
            c.matrixWorld.copy(m.matrixWorld);
            s.add(c);
        }
        const f = this.fitShadow(meshes);
        if (f && this.groundShadow) {
            const studio = this.stage === 'studio';
            const floor = new THREE.Mesh(new THREE.PlaneGeometry(f.radius * (studio ? 400 : 40), f.radius * (studio ? 400 : 40)).rotateX(-Math.PI / 2), studio
                ? new THREE.MeshStandardMaterial({ color: 0x55575c, roughness: 0.45 })
                : new THREE.MeshStandardMaterial({ color: this.scene.background?.isColor ? this.scene.background.clone().multiplyScalar(0.35) : 0x141416, roughness: 1 }));
            floor.position.set(f.center.x, f.floorY - 1e-3 * f.radius, f.center.z);
            s.add(floor);
            if (studio) {
                // The same key light as Rendered, so the traced shadow falls the same way.
                const sun = new THREE.DirectionalLight(this.sun.color, this.sun.intensity);
                sun.position.copy(this.sun.position);
                sun.target.position.copy(f.center);
                s.add(sun, sun.target);
            }
        }
        s.environment = env;
        s.environmentIntensity = envIntensity;
        s.environmentRotation.copy(envRotation);
        s.background = background;
        s.backgroundBlurriness = backgroundBlur;
        s.backgroundRotation.copy(envRotation);
        s.updateMatrixWorld(true);
        return s;
    }

    /**
     * Draws a Path traced frame. moving: the camera or a command changed the view this frame.
     * env: an equirectangular or cube texture to light by.
     */
    /**
     * The camera the tracer sees: the view's own, or with depth of field (dof: { fStop, focusDistance },
     * a real lens's f-number at the model's millimetre scale) a physical copy of it.
     */
    tracedCamera(camera, dof) {
        if (!dof || !this.PhysicalCamera || !camera.isPerspectiveCamera) return camera;
        const c = (this.physCam ??= new this.PhysicalCamera());
        c.copy(camera);
        // The tracer reads the aperture as millimetres in a scene of metres; ours is in millimetres.
        c.fStop = dof.fStop / 1000;
        c.focusDistance = dof.focusDistance;
        c.apertureBlades = 6;
        c.updateMatrixWorld();
        return c;
    }

    /**
     * Gives the tracer the scene, materials, light and camera that changed since the last call.
     * Returns the scene key.
     */
    prepareTrace(view, meshes, { env = null, envIntensity = 1, envRotation = new THREE.Euler(), background = this.scene.background, backgroundBlur = 0, camKey = this.camKey } = {}) {
        const t = this.tracer;
        const key = this.sceneKey(meshes, env), looks = this.materialKey(meshes);
        const lightKey = `${envIntensity}:${envRotation.y}:${background?.isColor ? background.getHexString() : `${background?.uuid}:${background?.version}`}:${backgroundBlur}`;
        if (key !== this.traceKey || t.camera !== view) {
            this.traceKey = key; this.traceLooks = looks; this.lightKey = lightKey;
            t.setScene(this.traceScene(meshes, env, envIntensity, envRotation, background, backgroundBlur), view);
            this.traceCam = camKey;
        } else if (looks !== this.traceLooks) {
            this.traceLooks = looks;
            t.updateMaterials();
        } else if (lightKey !== this.lightKey) {
            this.lightKey = lightKey;
            t.scene.environmentIntensity = envIntensity;
            t.scene.environmentRotation.copy(envRotation);
            t.scene.background = background;
            t.scene.backgroundBlurriness = backgroundBlur;
            t.scene.backgroundRotation.copy(envRotation);
            t.updateEnvironment();
        } else if (this.traceCam !== camKey) {
            this.traceCam = camKey;
            t.updateCamera();
        }
        return key;
    }

    /** How long the view has been still, in ms. */
    stillFor(now = performance.now()) { return now - (this.lastMove ?? now); }

    /**
     * Gets Path traced ready before it is chosen: loads the tracer, gives it the scene and starts
     * the shader compile in the background (on most GPUs the longest part of the wait).
     * Call it only while the view is still; it draws nothing.
     */
    warmTracer(camera, { env = null, envIntensity = 1, envRotation = new THREE.Euler(), background = this.scene.background, backgroundBlur = 0, dof = null } = {}) {
        if (this.tracerState === 'none') { this.startTracer(); return false; }
        if (this.tracerState !== 'ready' || this.tracer.isCompiling) return false;
        const meshes = this.meshes();
        if (!meshes.length) return false;
        const camKey = `${this.camKey}|${dof ? `${dof.fStop}:${dof.focusDistance.toFixed(3)}` : ''}`;
        const key = this.prepareTrace(this.tracedCamera(camera, dof), meshes, { env, envIntensity, envRotation, background, backgroundBlur, camKey });
        if (key === this.warmKey) return false;
        this.warmKey = key;
        // The tracer compiles on the GPU's own threads (compileAsync) when its material asks for it.
        const m = this.tracer._pathTracer?.material;
        if (m) { m.onBeforeRender?.(); m.needsUpdate = true; }
        return true;
    }

    renderTraced(camera, { busy = false, env = null, envIntensity = 1, envRotation = new THREE.Euler(), background = this.scene.background, backgroundBlur = 0, dof = null } = {}) {
        if (this.tracerState === 'none') this.startTracer();
        const meshes = this.meshes();
        const settled = !this.moving(camera, busy) && !busy;
        const camKey = `${this.camKey}|${dof ? `${dof.fStop}:${dof.focusDistance.toFixed(3)}` : ''}`;
        const view = this.tracedCamera(camera, dof);
        if (this.tracerState !== 'ready' || !settled || !meshes.length) {
            if (this.tracer && this.tracer.samples) this.tracer.reset();
            return this.renderRendered(camera, { busy });
        }
        try {
            const t = this.tracer;
            const key = this.prepareTrace(view, meshes, { env, envIntensity, envRotation, background, backgroundBlur, camKey });
            if (this.denoise) this.drawGuide(view, meshes, `${camKey}#${key}`);
            if (t.samples < this.maxSamples) {
                if (t.samples < 1) this.renderRendered(camera, { busy: true });
                t.renderSample();
                // Show the overlays (grid, edges, handles) on top of the traced image.
                this.overlays(camera);
            } else {
                // Done: the last image stays; only the overlays are drawn again over it.
                t.pausePathTracing = true;
                t.renderSample();
                t.pausePathTracing = false;
                this.overlays(camera);
            }
            this.samples = Math.floor(t.samples);
            return true;
        } catch (e) {
            this.tracerState = 'failed';
            this.say(`PATH TRACING STOPPED · ${e.message ?? e} · SHOWING RENDERED`);
            return this.renderRendered(camera);
        }
    }

    /** The denoiser's guide: view normal (rgb) and view depth (a) of the solids and floor, 0 where empty. */
    drawGuide(camera, meshes, key) {
        const r = this.renderer;
        r.getDrawingBufferSize(SIZE);
        const w = Math.max(1, Math.floor(SIZE.x)), h = Math.max(1, Math.floor(SIZE.y));
        if (!this.guide || this.guide.width !== w || this.guide.height !== h) {
            this.guide?.dispose();
            this.guide = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
            this.guideKey = '';
        }
        if (key === this.guideKey) return;
        this.guideKey = key;
        const old = r.getRenderTarget(), clear = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha(), bg = this.scene.background;
        r.setRenderTarget(this.guide);
        r.setClearColor(0x000000, 0);
        r.clear();
        this.solidsOnly(() => { this.scene.overrideMaterial = this.guideMat; this.scene.background = null; r.render(this.scene, camera); });
        this.scene.overrideMaterial = null;
        this.scene.background = bg;
        r.setClearColor(clear, alpha);
        r.setRenderTarget(old);
    }

    /** Start the samples again (materials, environment or quality changed). */
    restart() { this.traceKey = ''; this.tracer?.reset(); }

    dispose() {
        this.disposeComposer();
        this.blit.dispose(); this.blit.material.dispose(); this.gpuBlit?.dispose(); this.gpuBlit?.material.dispose(); this.gpuLinear?.dispose();
        this.finish.dispose();
        this.guide?.dispose(); this.guideMat.dispose();
        this.tracer?.dispose();
        this.scene.remove(this.floor, this.sun, this.sun.target);
        this.floor.geometry.dispose(); this.shadowFloor.dispose(); this.studioFloor.alphaMap.dispose(); this.studioFloor.dispose();
        this.sun.dispose();
    }
}
