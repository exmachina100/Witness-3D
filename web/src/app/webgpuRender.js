// Rendered mode on WebGPU (a preference, WebGL stays the default). three.js's WebGPU renderer draws the
// solids with screen-space global illumination (bounce light and contact shadows in one pass) and
// smooth edges (FXAA), into a canvas of its own. The WebGL viewport then copies that picture in and
// draws the overlays (edges, grid, gizmos) over it, so selection, overlays and every other mode stay
// on WebGL.
//
// The solids are drawn through a scene of their own: copies of the meshes that share geometry and
// material, a key light of its own and an environment made by this renderer. The two renderers must
// not share a light (each keeps its shadow map on the light) or an environment texture (a texture
// drawn by one GPU context can't be read by the other).
import * as THREE from 'three';
import { GL_OPTIONS } from './gpu.js';

export const WEBGPU_STATES = ['none', 'loading', 'ready', 'failed'];

/** Why WebGPU can't be used here, or '' when it can be tried. */
export function webgpuBlocker(nav = globalThis.navigator) {
    if (!nav?.gpu) return 'This browser or app has no WebGPU.';
    return '';
}

/**
 * The WebGPU picture reaches WebGL through an 8-bit canvas. To keep the bright parts (bloom and the
 * tone curve need them), linear colour c is sent as e = (c / (1 + c))^(1/2.2) and read back with
 * decodeHdr. WebGL then finishes it with the same Finisher as the WebGL picture.
 */
export const HDR_GAMMA = 2.2;
export const encodeHdr = c => Math.pow(c / (1 + c), 1 / HDR_GAMMA);
export const decodeHdr = e => { const x = Math.min(Math.pow(e, HDR_GAMMA), 0.9995); return x / (1 - x); };
export const DECODE_HDR_GLSL = `vec3 decodeHdr(vec3 e) { vec3 x = min(pow(e, vec3(${HDR_GAMMA.toFixed(1)})), vec3(0.9995)); return x / (1.0 - x); }`;

export class WebGPURendered {
    constructor() {
        // How much of the screen-space reflection is laid over the lit colour (1 = all of it).
        this.reflectStrength = 1;
        this.state = 'none';
        this.reason = '';
        this.canvas = null;
        this.renderer = null;
        this.pipeline = null;
        this.scene = new THREE.Scene();
        this.copies = new Map();      // source mesh -> its copy in this.scene
        this.key = new THREE.DirectionalLight(0xffffff, 0);
        this.key.castShadow = true;
        this.scene.add(this.key, this.key.target);
        this.floor = null;
        this.envs = new Map();        // environment id -> texture made by this renderer
        this.texture = null;          // the picture, for the WebGL viewport
        this.camera = null;
    }

    /** Loads three's WebGPU renderer. Resolves to true when it can draw. */
    async load() {
        if (this.state !== 'none') return this.state === 'ready';
        const blocker = webgpuBlocker();
        if (blocker) { this.fail(blocker); return false; }
        this.state = 'loading';
        try {
            const [GPU, TSL, { ssgi }, { fxaa }, { ssr }] = await Promise.all([
                import('three/webgpu'), import('three/tsl'),
                import('three/addons/tsl/display/SSGINode.js'), import('three/addons/tsl/display/FXAANode.js'),
                import('three/addons/tsl/display/SSRNode.js'),
            ]);
            this.GPU = GPU; this.TSL = TSL; this.ssgi = ssgi; this.fxaa = fxaa; this.ssr = ssr;
            this.canvas = document.createElement('canvas');
            const r = new GPU.WebGPURenderer({ canvas: this.canvas, antialias: false, alpha: false, ...GL_OPTIONS });
            await r.init();
            if (r.backend?.isWebGLBackend) throw new Error('WebGPU is not available, only its WebGL stand-in.');
            r.setPixelRatio(1);
            r.shadowMap.enabled = true;
            // The tone curve and exposure are applied by the WebGL finish, as for the WebGL picture.
            r.toneMapping = THREE.NoToneMapping;
            // A lost GPU (driver reset, sleep, a crash) ends WebGPU for this session: Rendered goes back to WebGL.
            r.onDeviceLost = info => this.fail(`The GPU device was lost (${info?.message ?? 'no reason given'}).`);
            this.renderer = r;
            this.texture = new THREE.CanvasTexture(this.canvas);
            // The canvas already holds screen colours: copy them as they are.
            this.texture.colorSpace = THREE.NoColorSpace;
            this.texture.generateMipmaps = false;
            this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
            this.state = 'ready';
            return true;
        } catch (e) {
            this.fail(String(e?.message ?? e));
            return false;
        }
    }

    fail(reason) { this.state = 'failed'; this.reason = reason; }

    /** The post-processing chain for `camera` (made again when the camera object changes). */
    build(camera) {
        const { GPU, TSL } = this;
        const { pass, mrt, output, normalView, diffuseColor, metalness, roughness, add, vec2, vec3, vec4, pow, max, mix, packNormalToRGB, unpackRGBToNormal, sample } = TSL;
        this.pipeline?.dispose?.();
        const pipeline = new GPU.RenderPipeline(this.renderer);
        const scenePass = pass(this.scene, camera);
        scenePass.setMRT(mrt({ output, diffuseColor, normal: packNormalToRGB(normalView), metalRough: vec2(metalness, roughness) }));
        const color = scenePass.getTextureNode('output');
        const diffuse = scenePass.getTextureNode('diffuseColor');
        const depth = scenePass.getTextureNode('depth');
        const normals = scenePass.getTextureNode('normal');
        scenePass.getTexture('diffuseColor').type = THREE.UnsignedByteType;
        scenePass.getTexture('normal').type = THREE.UnsignedByteType;
        const metalRough = scenePass.getTextureNode('metalRough');
        scenePass.getTexture('metalRough').type = THREE.UnsignedByteType;
        const normal = sample(uv => unpackRGBToNormal(normals.sample(uv)));
        const gi = this.ssgi(color, depth, normal, camera);
        // No temporal filter here (it drew black on our test GPU), so the 'medium, without temporal' preset.
        gi.sliceCount.value = 3;
        gi.stepCount.value = 8;
        const lit0 = add(color.rgb.mul(gi.getAONode().r), diffuse.rgb.mul(gi.getGINode().rgb));
        // Reflections of the solids in glossy and metal faces, as SSRPass gives WebGL Rendered.
        // Rough faces blur theirs; matte ones (roughness near 1) show next to none.
        const refl = this.ssr ? this.ssr(color, depth, normal, { metalnessNode: metalRough.r, roughnessNode: metalRough.g, reflectNonMetals: true, camera }) : null;
        const lit = refl ? vec4(mix(lit0, refl.rgb, refl.a.mul(this.reflectStrength)), color.a) : vec4(lit0, color.a);
        // Linear colour encoded for the 8-bit hand-over (encodeHdr), then smooth edges: FXAA wants
        // colours spaced like screen colours, which the encoding gives.
        const c = max(lit.rgb, vec3(0));
        pipeline.outputColorTransform = false;
        pipeline.outputNode = this.fxaa(vec4(pow(c.div(c.add(1)), vec3(1 / HDR_GAMMA)), 1));
        this.pipeline = pipeline;
        this.gi = gi;
        this.reflection = refl;
        this.camera = camera;
    }

    /**
     * Copies, adds and drops mesh copies so this scene holds the solids as they are now. `textured(mesh)`
     * gives a textured body's stand-in ({ geometry, material } with UVs and standard maps, the one
     * Path traced uses), because the WebGL box-mapping shader does not run on WebGPU.
     */
    sync(meshes, textured = () => null) {
        const keep = new Set(meshes);
        for (const [src, copy] of this.copies) if (!keep.has(src)) { this.scene.remove(copy); this.copies.delete(src); }
        for (const src of meshes) {
            let copy = this.copies.get(src);
            const look = textured(src);
            const geometry = look?.geometry ?? src.geometry;
            if (!copy || copy.geometry !== geometry) {
                if (copy) this.scene.remove(copy);
                copy = new THREE.Mesh(geometry, src.material);
                copy.matrixAutoUpdate = false;
                this.copies.set(src, copy);
                this.scene.add(copy);
            }
            copy.material = look?.material ?? src.material;
            copy.matrix.copy(src.matrixWorld);
            copy.matrixWorldNeedsUpdate = true;
            copy.visible = src.visible && [].concat(src.material).some(m => m.visible);
            copy.castShadow = true;
            copy.receiveShadow = src.receiveShadow;
        }
    }

    /** The environment `id` drawn by this renderer from `room` (a small lit scene, or a function that makes one) or `image` (an HDR). */
    environment(id, { room = null, image = null } = {}) {
        if (image) return image;
        if (this.envs.has(id)) return this.envs.get(id);
        if (!room) return null;
        const tex = new this.GPU.PMREMGenerator(this.renderer).fromScene(typeof room === 'function' ? room() : room, 0.02).texture;
        this.envs.set(id, tex);
        return tex;
    }

    /**
     * Draws one frame of the solids at `width`×`height` and returns the picture as a texture for the
     * WebGL viewport, or null when it can't draw.
     * `look`: { sun, floor, environment, envIntensity, envRotation, background, backgroundBlur, giStrength, textured }.
     */
    render(camera, meshes, width, height, look, { keepTarget = false } = {}) {
        if (this.state !== 'ready') return null;
        try {
            const r = this.renderer;
            if (!keepTarget && (this.canvas.width !== width || this.canvas.height !== height)) r.setSize(width, height, false);
            if (this.camera !== camera || !this.pipeline) this.build(camera);
            this.sync(meshes, look.textured);
            const s = this.scene, sun = look.sun;
            // The key light as the viewport's (direction, power, colour, shadow box).
            this.key.position.copy(sun.position); this.key.target.position.copy(sun.target.position);
            this.key.intensity = sun.intensity; this.key.color.copy(sun.color);
            this.key.shadow.camera.copy(sun.shadow.camera);
            this.key.shadow.mapSize.copy(sun.shadow.mapSize);
            this.key.shadow.bias = sun.shadow.bias; this.key.shadow.normalBias = sun.shadow.normalBias; this.key.shadow.radius = sun.shadow.radius;
            this.key.updateMatrixWorld(); this.key.target.updateMatrixWorld();
            if (look.floor) {
                if (!this.floor || this.floor.geometry !== look.floor.geometry) { if (this.floor) s.remove(this.floor); this.floor = new THREE.Mesh(look.floor.geometry, look.floor.material); this.floor.matrixAutoUpdate = false; s.add(this.floor); }
                this.floor.material = look.floor.material;
                this.floor.matrix.copy(look.floor.matrixWorld);
                this.floor.matrixWorldNeedsUpdate = true;
                this.floor.visible = look.floor.visible;
                this.floor.receiveShadow = true;
            } else if (this.floor) this.floor.visible = false;
            s.environment = look.environment ?? null;
            s.environmentIntensity = look.envIntensity ?? 1;
            if (look.envRotation) s.environmentRotation.copy(look.envRotation);
            s.background = look.background ?? null;
            s.backgroundBlurriness = look.backgroundBlur ?? 0;
            if (this.gi) this.gi.giIntensity.value = 10 * (look.giStrength ?? 0.5);
            this.pipeline.render();
            this.texture.needsUpdate = true;
            return this.texture;
        } catch (e) {
            this.fail(String(e?.message ?? e));
            this.stack = e?.stack;
            return null;
        }
    }

    /**
     * Draws one frame into a picture of its own and reads it back: { width, height, data } (RGBA bytes,
     * rows from the bottom). For tests and still images; too slow for every frame.
     */
    async snapshot(camera, meshes, width, height, look, frames = 1) {
        if (this.state !== 'ready') return null;
        const r = this.renderer;
        const target = new this.GPU.RenderTarget(width, height);
        try {
            if (this.canvas.width !== width || this.canvas.height !== height) r.setSize(width, height, false);
            r.setRenderTarget(target);
            for (let i = 0; i < frames; i++) this.render(camera, meshes, width, height, look, { keepTarget: true });
            r.setRenderTarget(null);
            const data = await r.readRenderTargetPixelsAsync(target, 0, 0, width, height);
            return { width, height, data };
        } finally { r.setRenderTarget(null); target.dispose(); }
    }

    dispose() {
        this.pipeline?.dispose?.();
        this.renderer?.dispose();
        this.texture?.dispose();
        for (const t of this.envs.values()) t.dispose?.();
        this.envs.clear();
        this.copies.clear();
        this.state = 'none';
    }
}
