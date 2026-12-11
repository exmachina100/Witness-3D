/**
 * Studio lighting presets shared by the model window (Material preview, Rendered, Path traced),
 * Studio and Render. Each preset is a small scene of glowing panels that a PMREM or cube camera
 * turns into an environment, so no image files ship with the app. Plus the background choices
 * (plain colour, two-colour gradient, or the environment itself, blurred).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/** The presets, in menu order. `aliases` keeps older ids (Studio's rig names) working. */
export const LIGHTING_PRESETS = [
    { id: 'studio', name: 'Studio', use: 'Default: a photo studio, light sweep floor, big soft key, top light, strip and rim lights under a dark ceiling, so paint and metal show real highlights', aliases: ['neutral'] },
    { id: 'room', name: 'Even room', use: 'An evenly lit light-grey room: flat, low-contrast reflections' },
    { id: 'softbox', name: 'Softbox', use: 'Two large soft boxes, gentle product light' },
    { id: 'three-point', name: 'Three point', use: 'Key, fill and rim lights' },
    { id: 'strip', name: 'Strip lights', use: 'Long thin highlights along curved surfaces' },
    { id: 'rim', name: 'Rim', use: 'Dark room, bright edges from behind: shows silhouettes' },
    { id: 'stripes', name: 'Vertical stripes', use: 'Highlight checker: stripe reflections show surface flow' },
    { id: 'overcast', name: 'Overcast', use: 'Bright even dome, almost no shadows' },
    { id: 'sky', name: 'Sky', use: 'Ambient gradient, outdoors' },
    { id: 'sunset', name: 'Sunset', use: 'Warm low sun and an orange horizon' },
];

/** The preset id for `id`, following aliases; unknown ids fall back to studio. */
export function presetId(id) {
    const p = LIGHTING_PRESETS.find(p => p.id === id || p.aliases?.includes(id));
    return p ? p.id : 'studio';
}

/** Background choices behind the model in the lit modes. */
export const BACKGROUNDS = [
    { id: 'plain', name: 'Plain', use: 'The viewport colour' },
    { id: 'gradient', name: 'Gradient', use: 'Top colour fading to the bottom colour' },
    { id: 'environment', name: 'Environment', use: 'The lighting itself, blurred by Background blur' },
];

/** A glowing panel of brightness k (rgb multiplier) facing `at`. */
function panel(scene, { w, h, x, y, z, k = 6, color = 0xffffff, at = [0, 0, 0], sphere = false }) {
    const c = new THREE.Color(color).multiplyScalar(k);
    const geo = sphere ? new THREE.SphereGeometry(w, 16, 8) : new THREE.PlaneGeometry(w, h);
    const p = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    p.position.set(x, y, z);
    p.lookAt(...at);
    scene.add(p);
    return p;
}

/** A big inside-out sphere painted with a vertical gradient (stops: [height -1..1, colour, k]). */
function dome(scene, stops) {
    const geo = new THREE.SphereGeometry(40, 32, 16);
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
        const t = pos.getY(i) / 40;
        let j = 0;
        while (j < stops.length - 2 && t > stops[j + 1][0]) j++;
        const [t0, c0, k0] = stops[j], [t1, c1, k1] = stops[j + 1];
        const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)));
        c.set(c0).multiplyScalar(k0).lerp(new THREE.Color(c1).multiplyScalar(k1), f);
        col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
}

/** The scene for preset `id` (any alias); the caller disposes it after baking. */
export function lightingScene(id) {
    id = presetId(id);
    if (id === 'room') return new RoomEnvironment();
    if (id === 'studio') {
        // Product photography: soft boxes against a dim room. Metals and clear coats need dark areas
        // to reflect as much as bright ones, or they read as flat grey.
        const room = new THREE.Scene();
        // Calibrated (2026-12) so an 18% grey card facing the key reads as photographic mid grey
        // (about 120-165 in sRGB under ACES) instead of near white, while chrome still has a bright
        // surround to reflect: most of the light is a soft, fairly bright room (what metal mirrors),
        // the panels add shape and highlights. The earlier rig lit mostly with very bright panels,
        // which washed every material's colour out. S is the panels' exposure.
        const S = 0.2;
        // A mid-grey sweep below, a bright band at the horizon, a soft light ceiling.
        dome(room, [[-1, 0x75787d, 0.75], [-0.12, 0x8e9196, 0.85], [0.02, 0xb4b7bc, 1.05], [0.25, 0x9a9da2, 0.95], [1, 0xa4a7ab, 0.9]]);
        panel(room, { w: 6, h: 7, x: -7, y: 4, z: 6, k: 16 * S });          // key, front left
        panel(room, { w: 10, h: 10, x: 0, y: 12, z: 0, k: 6 * S });          // overhead
        panel(room, { w: 2, h: 12, x: 8, y: 2, z: -1, k: 18 * S });         // strip, right
        panel(room, { w: 2, h: 12, x: -8, y: 2, z: -3, k: 10 * S });        // strip, left back
        panel(room, { w: 12, h: 1.6, x: 0, y: 3, z: -9, k: 14 * S });       // rim, behind
        panel(room, { w: 7, h: 4, x: 4, y: 2, z: 9, k: 4 * S });            // fill, front right
        return room;
    }
    if (id === 'softbox' || id === 'strip') {
        const room = new RoomEnvironment();
        const panels = id === 'strip'
            ? [{ w: 1, h: 6, x: 0, y: 4, z: 1, k: 4 }, { w: 5, h: 0.4, x: 0, y: 2, z: -4, k: 4 }, { w: 0.5, h: 6, x: -5, y: 2, z: 2, k: 3 }]
            : [{ w: 3, h: 3, x: -3, y: 3, z: 2, k: 4 }, { w: 2, h: 3, x: 3, y: 2, z: -2, k: 4 }];
        for (const p of panels) panel(room, { ...p, at: [0, 1, 0] });
        return room;
    }
    const room = new THREE.Scene();
    if (id === 'three-point') {
        room.background = new THREE.Color(0x101012);
        panel(room, { w: 4, h: 4, x: -5, y: 4, z: 5, k: 9 });
        panel(room, { w: 6, h: 6, x: 6, y: 1, z: 4, k: 3 });
        panel(room, { w: 3, h: 6, x: 0, y: 3, z: -6, k: 7 });
    } else if (id === 'rim') {
        room.background = new THREE.Color(0x060607);
        panel(room, { w: 1.2, h: 10, x: -5, y: 2, z: -5, k: 14 });
        panel(room, { w: 1.2, h: 10, x: 5, y: 2, z: -5, k: 14 });
        panel(room, { w: 8, h: 8, x: 0, y: 2, z: 8, k: 0.6 });
    } else if (id === 'stripes') {
        room.background = new THREE.Color(0x101012);
        for (let i = -4; i <= 4; i++) panel(room, { w: 0.6, h: 14, x: 6 * Math.sin(i * 0.35), y: 0, z: 6 * Math.cos(i * 0.35), k: 8 });
    } else if (id === 'overcast') {
        dome(room, [[-1, 0x3a3a3a, 1], [0, 0xd8dce0, 1.6], [1, 0xffffff, 2.4]]);
    } else if (id === 'sky') {
        room.background = new THREE.Color(0x8fb4d9);
        panel(room, { w: 40, h: 40, x: 0, y: 12, z: 0, k: 3 });
        panel(room, { w: 60, h: 6, x: 0, y: -8, z: 0, k: 0.4 });
    } else if (id === 'sunset') {
        dome(room, [[-1, 0x1a1210, 1], [0, 0xff8a3d, 1.6], [0.25, 0xc46a6a, 0.9], [1, 0x2a3a66, 0.7]]);
        panel(room, { w: 1.2, x: -18, y: 3, z: -24, k: 60, color: 0xffb070, sphere: true });
    }
    return room;
}

/**
 * A vertical two-colour gradient as a texture for scene.background (top at the top of the view).
 * Pass the texture back as `old` to repaint it in place.
 */
export function gradientTexture(top, bottom, old = null) {
    const canvas = old?.image ?? (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 256) : Object.assign(document.createElement('canvas'), { width: 2, height: 256 }));
    const g = canvas.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, top);
    grad.addColorStop(1, bottom);
    g.fillStyle = grad;
    g.fillRect(0, 0, 2, 256);
    const t = old ?? new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
}

/** Fills a <select> with the presets (keeping `value` when it is one, or its alias). */
export function fillPresetSelect(select, value = select.value) {
    select.replaceChildren(...LIGHTING_PRESETS.map(p => Object.assign(new Option(p.name, p.id), { title: p.use })));
    select.value = presetId(value);
}

/** Fills a <select> with the background choices. */
export function fillBackgroundSelect(select, value = 'plain') {
    select.replaceChildren(...BACKGROUNDS.map(b => Object.assign(new Option(b.name, b.id), { title: b.use })));
    select.value = value;
}
