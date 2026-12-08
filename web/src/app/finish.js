/**
 * Finishing for Rendered and Path traced images: exposure, a tone curve, bloom, sharpen, vignette
 * and grain, applied to the linear (HDR) picture on its way to the screen. With the defaults it
 * draws exactly what OutputPass did before (linear to sRGB, no curve), so nothing changes until a
 * setting is moved. Idea from storytold/texturecraft's viewport post effects; written for three.js.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** Tone curves, in menu order. */
export const TONE_MAPS = [
    { id: 'none', name: 'None', use: 'Linear: bright parts clip, as before' },
    { id: 'aces', name: 'ACES', use: 'Filmic: rich contrast, highlights roll off' },
    { id: 'agx', name: 'AgX', use: 'Soft filmic: keeps colour in bright highlights' },
    { id: 'neutral', name: 'Neutral', use: 'Keeps material colours true, rolls off only the brightest' },
];

/** The default settings; a view's own copy lives in App.js view.finish. */
export const FINISH_DEFAULTS = { toneMap: 'none', exposure: 1, bloom: 0, sharpen: 0, vignette: 0, grain: 0 };

/** True when the settings leave the picture as it was. */
export const plainFinish = f => !f || (f.toneMap === 'none' && f.exposure === 1 && !f.bloom && !f.sharpen && !f.vignette && !f.grain);

const FRAGMENT = /* glsl */`
uniform sampler2D tDiffuse;
uniform vec2 texel;
uniform int toneMap;
uniform float exposure, sharpen, vignette, grain, opacity, seed;
varying vec2 vUv;

vec3 aces(vec3 c) { // Narkowicz's fit of the ACES curve
    c *= 0.6;
    return clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
}
vec3 agxCurve(vec3 x) { // sixth-order fit of the AgX base contrast curve
    vec3 x2 = x * x, x4 = x2 * x2;
    return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 agx(vec3 c) {
    const mat3 inset = mat3(0.842479, 0.0423282, 0.0423756, 0.0784336, 0.878468, 0.0784336, 0.0792237, 0.0791661, 0.879142);
    const mat3 outset = mat3(1.19688, -0.0528968, -0.0529716, -0.0980209, 1.15190, -0.0980435, -0.0990297, -0.0989612, 1.15107);
    c = inset * max(c, 1e-10);
    c = clamp((log2(c) + 12.47393) / 16.5, 0.0, 1.0);
    c = outset * agxCurve(c);
    return clamp(pow(max(c, 0.0), vec3(2.2)), 0.0, 1.0); // back to linear for the sRGB step
}
vec3 neutral(vec3 c) { // Khronos PBR Neutral
    float x = min(c.r, min(c.g, c.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    c -= offset;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < 0.76) return c;
    float d = 0.24, newPeak = 1.0 - d * d / (peak + d - 0.76);
    c *= newPeak / peak;
    float g = 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0);
    return mix(c, vec3(newPeak), g);
}
vec3 toSRGB(vec3 c) {
    c = max(c, 0.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }

void main() {
    vec4 px = texture2D(tDiffuse, vUv);
    vec3 c = px.rgb;
    if (sharpen > 0.0) {
        vec3 around = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb
            + texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
        c = max(c + sharpen * (4.0 * c - around), 0.0);
    }
    c *= exposure;
    if (toneMap == 1) c = aces(c);
    else if (toneMap == 2) c = agx(c);
    else if (toneMap == 3) c = neutral(c);
    c = toSRGB(c);
    if (vignette > 0.0) {
        vec2 d = vUv - 0.5;
        c *= 1.0 - vignette * smoothstep(0.25, 0.75, length(d * vec2(1.0, texel.x / texel.y)) * 1.1);
    }
    if (grain > 0.0) c += (hash(vUv / texel) - 0.5) * grain * 0.12;
    gl_FragColor = vec4(c, px.a * opacity);
}`;

/**
 * One step of an edge-aware à-trous filter for path-traced pictures: a 5×5 blur at `stepPx`
 * spacing whose weights drop across changes of colour, surface direction and depth, so noise goes
 * and edges stay. Guides (view normal in rgb, view depth in a) come from a quick raster pass, the
 * way texturecraft's tracer keeps albedo/normal/depth guides for its denoiser.
 */
const DENOISE = /* glsl */`
uniform sampler2D tColor, tGuide;
uniform vec2 texel;
uniform float stepPx, sigmaColor, sigmaNormal, sigmaDepth;
varying vec2 vUv;
vec3 squash(vec3 c) { return c / (1.0 + c); } // compare colours as the eye does, not raw HDR
void main() {
    vec4 c0 = texture2D(tColor, vUv), g0 = texture2D(tGuide, vUv);
    vec3 n0 = g0.rgb * 2.0 - 1.0;
    float d0 = g0.a;
    vec4 sum = vec4(0.0);
    float wsum = 0.0;
    const float k[3] = float[3](0.375, 0.25, 0.0625);
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        vec2 uv = vUv + vec2(float(x), float(y)) * stepPx * texel;
        vec4 c = texture2D(tColor, uv), g = texture2D(tGuide, uv);
        float wc = exp(-dot(squash(c.rgb) - squash(c0.rgb), squash(c.rgb) - squash(c0.rgb)) / max(sigmaColor * sigmaColor, 1e-6));
        float wn = pow(max(dot(g.rgb * 2.0 - 1.0, n0), 0.0), sigmaNormal);
        float wd = exp(-abs(g.a - d0) / max(sigmaDepth * max(d0, 1e-3) * stepPx, 1e-6));
        // Sky and background (no surface) only mix with themselves.
        if ((g.a <= 0.0) != (d0 <= 0.0)) wd = 0.0;
        float w = k[abs(x)] * k[abs(y)] * wc * wn * wd;
        sum += c * w;
        wsum += w;
    }
    gl_FragColor = wsum > 0.0 ? sum / wsum : c0;
}`;

/** Draws a linear picture to the screen (or the current target) with the finishing settings. */
export class Finisher {
    constructor(renderer) {
        this.renderer = renderer;
        this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
            uniforms: {
                tDiffuse: { value: null }, texel: { value: new THREE.Vector2() }, toneMap: { value: 0 },
                exposure: { value: 1 }, sharpen: { value: 0 }, vignette: { value: 0 }, grain: { value: 0 }, opacity: { value: 1 }, seed: { value: 0 },
            },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: FRAGMENT,
            depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
        }));
        this.copy = null;
        this.bloom = null;
        this.settings = { ...FINISH_DEFAULTS };
    }

    set(settings) { this.settings = { ...FINISH_DEFAULTS, ...settings }; }

    /** A key for kept frames: changes when the finished look would. */
    key() { const f = this.settings; return `${f.toneMap}:${f.exposure}:${f.bloom}:${f.sharpen}:${f.vignette}:${f.grain}`; }

    /**
     * Draws `texture` (linear colours, w×h pixels) finished. opacity fades it over what is there.
     * Bloom works on a copy, so the source (the tracer's running sum) is never changed.
     */
    render(texture, w, h, { opacity = 1, denoise = null } = {}) {
        const r = this.renderer, f = this.settings, u = this.quad.material.uniforms;
        let src = denoise ? this.denoise(texture, w, h, denoise) : texture;
        if (f.bloom > 0) {
            if (!this.copy || this.copy.width !== w || this.copy.height !== h) {
                this.copy?.dispose();
                this.copy = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
                this.bloom?.dispose();
                this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 1, 0.4, 0.85);
            }
            this.bloom.strength = f.bloom * 1.5;
            this.bloom.radius = 0.5;
            this.bloom.threshold = 0.8;
            // Copy the picture across untouched (a plain pass, no curve), then bloom adds onto it.
            const target = r.getRenderTarget();
            this.plain(src, this.copy);
            this.bloom.render(r, null, this.copy, 0, false);
            r.setRenderTarget(target);
            src = this.copy.texture;
        }
        u.tDiffuse.value = src;
        u.texel.value.set(1 / w, 1 / h);
        u.toneMap.value = Math.max(0, TONE_MAPS.findIndex(t => t.id === f.toneMap));
        u.exposure.value = f.exposure;
        u.sharpen.value = f.sharpen;
        u.vignette.value = f.vignette;
        u.grain.value = f.grain;
        u.opacity.value = opacity;
        this.quad.render(r);
    }

    /**
     * The picture with path-tracing noise filtered out, guided by `guide` (view normal and depth).
     * `samples` so far set how hard: the filter eases off as the picture converges.
     */
    denoise(texture, w, h, { guide, samples = 1, key = '' }) {
        const r = this.renderer;
        if (!this.dn || this.dn[0].width !== w || this.dn[0].height !== h) {
            this.dn?.forEach(t => t.dispose());
            this.dn = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }));
            this.dnAt = '';
        }
        // Filtered again at 1, 2, 4, 8… samples (and whenever the scene or view changes), not every
        // frame: the filter costs more than a sample on slow GPUs.
        const at = `${key}#${Math.floor(Math.log2(Math.max(1, samples)))}`;
        if (at === this.dnAt) return this.dnOut;
        this.dnAt = at;
        this.dnQuad ??= new FullScreenQuad(new THREE.ShaderMaterial({
            uniforms: { tColor: { value: null }, tGuide: { value: null }, texel: { value: new THREE.Vector2() }, stepPx: { value: 1 }, sigmaColor: { value: 1 }, sigmaNormal: { value: 64 }, sigmaDepth: { value: 0.02 } },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: DENOISE,
            depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
        }));
        const u = this.dnQuad.material.uniforms, old = r.getRenderTarget();
        u.tGuide.value = guide;
        u.texel.value.set(1 / w, 1 / h);
        // Noise falls as 1/sqrt(samples); so does how much colour difference counts as noise.
        u.sigmaColor.value = Math.min(1, 0.9 / Math.sqrt(Math.max(1, samples)));
        let src = texture;
        [1, 2, 4].forEach((step, i) => {
            u.tColor.value = src;
            u.stepPx.value = step;
            r.setRenderTarget(this.dn[(i + 1) % 2]);
            this.dnQuad.render(r);
            src = this.dn[(i + 1) % 2].texture;
        });
        r.setRenderTarget(old);
        this.dnOut = src;
        return src;
    }

    /** Copies a texture into a target as it is. */
    plain(texture, target) {
        this.copyQuad ??= new FullScreenQuad(new THREE.ShaderMaterial({
            uniforms: { tDiffuse: { value: null } },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
            depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
        }));
        this.copyQuad.material.uniforms.tDiffuse.value = texture;
        const old = this.renderer.getRenderTarget();
        this.renderer.setRenderTarget(target);
        this.copyQuad.render(this.renderer);
        this.renderer.setRenderTarget(old);
    }

    dispose() {
        this.quad.dispose(); this.quad.material.dispose();
        this.copyQuad?.dispose(); this.copyQuad?.material.dispose();
        this.copy?.dispose(); this.bloom?.dispose();
        this.dn?.forEach(t => t.dispose()); this.dnQuad?.dispose(); this.dnQuad?.material.dispose();
    }
}
