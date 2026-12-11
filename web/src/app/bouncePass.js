// Diffuse bounce light in screen space for Rendered: a surface picks up the colour of lit surfaces near
// it (a red part tints the white part next to it, the floor lifts the underside of a body). It reads the
// picture, the depth and the normals that the contact shadow pass already drew, so it costs one
// full-screen draw. The sample pattern turns each frame, and the still view's running average smooths it.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const BOUNCE_DEFAULT = 0.5;
export const BOUNCE_SAMPLES = 8;

/** The turn of the sample pattern for still frame `n`, in radians (golden angle steps, never repeats soon). */
export const bounceTurn = n => (n * 2.399963229728653) % (2 * Math.PI);

const fragment = /* glsl */`
uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform sampler2D tNormal;
uniform mat4 projInv; uniform mat4 proj; uniform vec2 resolution;
uniform float radius; uniform float strength; uniform float turn; uniform float gain;
varying vec2 vUv;
vec3 viewPos(vec2 uv, float d) { vec4 v = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
    vec4 c = texture2D(tDiffuse, vUv);
    float d = texture2D(tDepth, vUv).x;
    if (d >= 1.0 || strength <= 0.0) { gl_FragColor = c; return; }
    vec3 P = viewPos(vUv, d);
    vec3 N = normalize(texture2D(tNormal, vUv).xyz * 2.0 - 1.0);
    // The reach on screen, as a share of the picture's height.
    float reach = min(0.25, 0.5 * radius * proj[1][1] / max(1e-6, -P.z));
    float aspect = resolution.x / resolution.y;
    float a0 = turn + 6.2831853 * hash(gl_FragCoord.xy);
    vec3 sum = vec3(0.0);
    for (int i = 0; i < ${BOUNCE_SAMPLES}; i++) {
        float r = sqrt((float(i) + 0.5) / float(${BOUNCE_SAMPLES})), a = a0 + float(i) * 2.3999632;
        vec2 uv = vUv + r * reach * vec2(cos(a) / aspect, sin(a));
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
        float ds = texture2D(tDepth, uv).x;
        if (ds >= 1.0) continue;
        vec3 v = viewPos(uv, ds) - P;
        float d2 = dot(v, v);
        if (d2 < 1e-12) continue;
        vec3 dir = v * inversesqrt(d2);
        vec3 Ns = normalize(texture2D(tNormal, uv).xyz * 2.0 - 1.0);
        // The sender must face the receiver and the receiver the sender; light fades with distance.
        // The small offset keeps a flat face from lighting itself through depth rounding (stripes).
        float w = max(dot(N, dir) - 0.15, 0.0) * max(dot(Ns, -dir) - 0.15, 0.0) * max(0.0, 1.0 - sqrt(d2) / radius);
        sum += min(texture2D(tDiffuse, uv).rgb, vec3(4.0)) * w;
    }
    vec3 bounce = sum * (gain / float(${BOUNCE_SAMPLES}));
    // The receiver's own colour stands in for its base colour, so a dark part takes less light.
    vec3 tint = c.rgb / max(max(c.r, max(c.g, c.b)), 1e-3);
    gl_FragColor = vec4(c.rgb + strength * bounce * tint, c.a);
}`;

export class BouncePass extends Pass {
    /** `ao` is the GTAOPass before this one: its depth and normal buffers are read, not drawn again. */
    constructor(camera, ao) {
        super();
        this.camera = camera;
        this.ao = ao;
        this.strength = BOUNCE_DEFAULT;
        this.radius = 1;
        this.turn = 0;
        this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
            uniforms: {
                tDiffuse: { value: null }, tDepth: { value: null }, tNormal: { value: null },
                projInv: { value: new THREE.Matrix4() }, proj: { value: new THREE.Matrix4() }, resolution: { value: new THREE.Vector2(1, 1) },
                radius: { value: 1 }, strength: { value: BOUNCE_DEFAULT }, turn: { value: 0 }, gain: { value: 10 },
            },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: fragment,
            depthTest: false, depthWrite: false,
        }));
    }

    render(renderer, writeBuffer, readBuffer) {
        const u = this.quad.material.uniforms;
        u.tDiffuse.value = readBuffer.texture;
        u.tDepth.value = this.ao.depthTexture;
        u.tNormal.value = this.ao.normalTexture;
        u.projInv.value.copy(this.camera.projectionMatrixInverse);
        u.proj.value.copy(this.camera.projectionMatrix);
        u.resolution.value.set(readBuffer.width, readBuffer.height);
        u.radius.value = this.radius;
        u.strength.value = this.strength;
        u.turn.value = this.turn;
        renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
        this.quad.render(renderer);
    }

    dispose() { this.quad.material.dispose(); this.quad.dispose(); }
}
