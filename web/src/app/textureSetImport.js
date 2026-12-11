// Import texture set, the browser side: reads the files a user picks (a set's images, a .zip of
// them, or a .glb with a textured material), decodes them, and packs them (textureSets.js) into a
// set's three pictures as data URLs. Needs a canvas, so it only runs in the app.
import { armMeans, glbMaterialImages, packSet, planSet, usablePlan } from '../textureSets.js';
import { zipEntries, zipFile } from '../zipRead.js';
import { dataUrlBytes } from './scans.js';

// Maps that go into the half-size ARM picture are decoded at that size.
const SMALL = new Set(['roughness', 'gloss', 'metalness', 'ao', 'arm', 'orm']);
const IMAGE = /\.(png|jpe?g|webp|avif|bmp|gif)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', gif: 'image/gif' };

async function pixels(blob, size) {
    const img = await createImageBitmap(blob);
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, size, size);
    img.close?.();
    return g.getImageData(0, 0, size, size);
}

function dataUrl(picture, type, quality) {
    const cv = document.createElement('canvas');
    cv.width = picture.width; cv.height = picture.height;
    cv.getContext('2d').putImageData(new ImageData(picture.data, picture.width, picture.height), 0, 0);
    return cv.toDataURL(type, quality);
}

/**
 * The set in `files` (File objects): { name, color, normal, arm, holes, roles, roughness, metalness },
 * the three pictures as data URLs and `roles` the maps that were found. `size` is the colour and
 * normal size in px. Throws with a plain message when nothing usable is there.
 */
export async function importTextureSet(files, { size = 1024, flipNormal = false } = {}) {
    const named = [];   // { name, blob }
    let glb = null;
    for (const f of files) {
        const bytes = async () => new Uint8Array(await f.arrayBuffer());
        if (/\.zip$/i.test(f.name)) {
            const zip = await bytes();
            for (const e of zipEntries(zip)) {
                // Previews and thumbnails ride along in texture packs: only named maps are read.
                if (!IMAGE.test(e.name) || e.size > 64e6) continue;
                named.push({ name: e.name, entry: e, zip });
            }
        } else if (/\.glb$/i.test(f.name)) {
            glb = glbMaterialImages(await bytes());
            if (!glb) throw new Error('That GLB has no textured material');
        } else if (IMAGE.test(f.name) || f.type?.startsWith('image/')) named.push({ name: f.name, blob: f });
    }
    const maps = {};
    let name, roles;
    if (glb) {
        name = glb.name; roles = Object.keys(glb.roles).filter(k => k !== 'noAo');
        for (const k of roles) maps[k] = await pixels(new Blob([glb.roles[k].bytes], { type: glb.roles[k].mime }), SMALL.has(k) ? size >> 1 : size);
        if (glb.roles.noAo) maps.noAo = true;
    } else {
        const plan = planSet(named.map(n => n.name));
        if (!usablePlan(plan)) throw new Error('No colour, normal or roughness map was found in those files');
        name = plan.name; roles = Object.keys(plan.roles).filter(r => !['height', 'emission'].includes(r));
        for (const r of roles) {
            const src = named.find(n => n.name === plan.roles[r]);
            const blob = src.blob ?? new Blob([await zipFile(src.zip, src.entry)], { type: MIME[src.name.split('.').pop().toLowerCase()] ?? 'image/png' });
            maps[r] = await pixels(blob, SMALL.has(r) ? size >> 1 : size);
        }
    }
    // A colour picture with no alpha of its own decodes fully opaque, so only real cut-outs make holes.
    const packed = packSet(maps, { size, flipNormal });
    const means = armMeans(packed.arm);
    return {
        name, roles, holes: packed.holes, ...means,
        color: packed.holes ? dataUrl(packed.color, 'image/png') : dataUrl(packed.color, 'image/jpeg', 0.86),
        normal: dataUrl(packed.normal, 'image/jpeg', 0.92),
        arm: dataUrl(packed.arm, 'image/jpeg', 0.9),
    };
}

/** A normal picture (data URL) with its green flipped: DirectX to OpenGL or back. */
export async function flipNormalGreen(url) {
    const img = await createImageBitmap(new Blob([dataUrlBytes(url)], { type: /^data:([^;,]+)/.exec(url)?.[1] ?? 'image/jpeg' }));
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height);
    for (let i = 1; i < d.data.length; i += 4) d.data[i] = 255 - d.data[i];
    g.putImageData(d, 0, 0);
    return cv.toDataURL('image/jpeg', 0.92);
}
