// Material swatches: a lit sphere of a material, as Plasticity's library tiles show, so chrome,
// brushed steel, glass and rubber read as themselves rather than as flat colours. One small
// offscreen renderer draws them all with the same physical material and studio light as Render
// mode; each picture is cached by the material's values.
import { scanGain, scanOf } from './scans.js';
import * as THREE from 'three';
import { GL_OPTIONS } from './gpu.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { procKind, procPixels } from './materialTextures.js';

const SIZE = 96;
let kit = null;
const cache = new Map();

/** The values a swatch depends on, as a cache key. */
export function swatchKey(m) {
    const keys = ['color', 'roughness', 'metalness', 'ior', 'opacity', 'clearcoat', 'clearcoatRoughness', 'sheen', 'sheenRoughness', 'sheenColor', 'iridescence', 'transmission', 'thickness', 'texture', 'roughnessTexture', 'bumpTexture', 'bumpStrength', 'textureScale', 'scan', 'normalStrength'];
    return keys.map(k => m[k] ?? '').join('|');
}

function setup() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, ...GL_OPTIONS });
    renderer.setSize(SIZE, SIZE, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Exposure matched to Studio's calibration: the measured 18% grey card (GREY CARD preset) reads
    // about 158/255 at the sphere's centre (it read 182 at exposure 1, so every swatch looked too light).
    renderer.toneMappingExposure = 0.7;
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.02).texture;
    // Nothing behind the sphere: the picture is the sphere alone on a clear background, so it sits
    // on the panel like an object (the environment still lights and reflects in it).
    renderer.setClearColor(0x000000, 0);
    const mat = new THREE.MeshPhysicalMaterial();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), mat);
    scene.add(ball);
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    camera.position.set(0, 0.35, 4.0);
    camera.lookAt(0, 0, 0);
    const loader = new THREE.TextureLoader();
    return { canvas, renderer, scene, camera, mat, loader };
}

/** A data URL of the material on a sphere; resolves once any texture it has is loaded. */
export async function swatchOf(m) {
    const key = swatchKey(m);
    if (cache.has(key)) return cache.get(key);
    const job = (async () => {
        kit ??= setup();
        const { renderer, scene, camera, mat, loader, canvas } = kit;
        const load = async (url, color) => {
            if (!url) return null;
            const proc = procKind(url);
            const t = proc ? new THREE.DataTexture(procPixels(proc.kind, { size: 256, seed: proc.seed, role: color ? 'color' : 'data' }), 256, 256)
                : await loader.loadAsync(url).catch(() => null);
            if (proc) { t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; }
            if (t) { if (color) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; const r = Math.min(40, Math.max(0.5, 60 / (m.textureScale ?? 100))); t.repeat.set(2 * r, r); }
            return t;
        };
        // A scanned surface (scans.js): its colour, ARM (roughness in G, metalness in B) and normal.
        const sc = scanOf(m.scan);
        const [map, roughnessMap, bumpMap, normalMap] = sc
            ? await Promise.all([load(sc.color, true), load(sc.arm, false), null, load(sc.normal, false)])
            : [...await Promise.all([load(m.texture, true), load(m.roughnessTexture, false), load(m.bumpTexture, false)]), null];
        mat.color.set(m.color ?? '#9a968c');
        if (sc) mat.color.multiplyScalar(scanGain(sc));
        mat.metalnessMap = sc ? roughnessMap : null;
        mat.normalMap = normalMap;
        mat.normalScale.setScalar(m.normalStrength ?? 1);
        Object.assign(mat, {
            roughness: m.roughness ?? 0.5, metalness: m.metalness ?? 0, ior: m.ior ?? 1.5,
            clearcoat: (m.transmission ?? 0) > 0 ? Math.max(m.clearcoat ?? 0, 1 - (m.roughness ?? 0)) : m.clearcoat ?? 0, clearcoatRoughness: m.clearcoatRoughness ?? 0,
            sheen: m.sheen ?? 0, sheenRoughness: m.sheenRoughness ?? 1, iridescence: m.iridescence ?? 0,
            // With nothing behind the sphere there is nothing to refract, so glass is drawn see-through
            // instead: mostly clear, keeping its reflections and tint.
            transmission: 0, thickness: 0,
            transparent: (m.opacity ?? 1) < 1 || (m.transmission ?? 0) > 0,
            opacity: (m.opacity ?? 1) * (1 - 0.35 * (m.transmission ?? 0)),
            envMapIntensity: (m.transmission ?? 0) > 0 ? 1.8 : 1, map, roughnessMap, bumpMap, alphaTest: map && (!sc || sc.holes) ? 0.5 : 0, side: map && (!sc || sc.holes) ? THREE.DoubleSide : THREE.FrontSide, bumpScale: (m.bumpStrength ?? 1) * 2,
        });
        // Glass shows little colour of its own: mostly reflections, with a hint of its tint.
        mat.color.multiplyScalar(1 - 0.8 * (m.transmission ?? 0));
        mat.sheenColor.set(m.sheenColor ?? '#ffffff');
        mat.needsUpdate = true;
        renderer.render(scene, camera);
        const url = canvas.toDataURL('image/png');
        for (const t of [map, roughnessMap, bumpMap, normalMap]) t?.dispose();
        return url;
    })();
    cache.set(key, job);
    try { return await job; } catch (e) { cache.delete(key); throw e; }
}

/** Shows `m`'s swatch as the background of `el` once it is drawn (a flat colour until then). */
export function paintSwatch(el, m) {
    el.style.background = m.color;
    el.dataset.swatch = swatchKey(m);
    swatchOf(m).then(url => {
        if (el.dataset.swatch !== swatchKey(m)) return;
        el.style.background = `transparent url(${url}) center / contain no-repeat`;
    }).catch(() => { /* no WebGL here: the flat colour stays */ });
}
