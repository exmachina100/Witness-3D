// Importing a PBR texture set someone made elsewhere: which file is which map, and packing the maps
// into the three pictures a scanned surface uses (scans.js): colour (alpha = opacity when the set
// has holes), an OpenGL tangent-space normal, and ARM (red ambient occlusion, green roughness, blue
// metalness). Pure: pixels in, pixels out; the app decodes and encodes the images.
//
// File names understood (case and separators ignored):
// - Material Maker exports: albedo, metallic, roughness, normal, ao / occlusion, depth / height,
//   emission, and its packed orm (Godot) picture;
// - ambientCG: _Color, _NormalGL, _NormalDX, _Roughness, _Metalness, _AmbientOcclusion, _Opacity,
//   _Displacement;
// - Poly Haven: _diff, _nor_gl, _nor_dx, _rough, _metal, _ao, _arm, _disp;
// - Substance / Quixel / generic: basecolor, base_color, diffuse, col, normal, nrm, nor, roughness,
//   rgh, metallic, metalness, mtl, ambientocclusion, occ, opacity, alpha, mask, height, bump.

/** The roles a set's files can play. */
export const SET_ROLES = ['color', 'normal', 'normalDX', 'roughness', 'gloss', 'metalness', 'ao', 'opacity', 'height', 'arm', 'orm', 'emission'];

// Checked in order: the packed and the DirectX names first, so `nor_dx` isn't taken for `nor`.
const NAMES = [
    ['arm', /(^|[^a-z])arm$/],
    ['orm', /(^|[^a-z])(orm|occlusionroughnessmetal(lic|ness)?|metallicroughness)$/],
    ['normalDX', /(normal[^a-z]?dx|nor[^a-z]?dx|normal[^a-z]?directx|[^a-z]ndx)$/],
    ['normal', /(normal[^a-z]?(gl|opengl|ogl)?|nor[^a-z]?gl|[^a-z]nor|[^a-z]nrm|[^a-z]nrml|[^a-z]n)$/],
    ['roughness', /(roughness|rough|[^a-z]rgh|[^a-z]r)$/],
    ['gloss', /(gloss(iness)?|smoothness)$/],
    ['metalness', /(metal(ness|lic)?|[^a-z]mtl|[^a-z]met|[^a-z]m)$/],
    ['ao', /(ambient[^a-z]?occlusion|occlusion|[^a-z]ao|[^a-z]occ)$/],
    ['opacity', /(opacity|alpha|[^a-z]mask|cutout)$/],
    ['height', /(displacement|height|depth|bump|[^a-z]disp)$/],
    ['emission', /(emissi(on|ve)|[^a-z]emit)$/],
    ['color', /(base[^a-z]?colou?r|albedo|diffuse|[^a-z]diff|colou?r|[^a-z]col)$/],
];

/** The map a file name is: one of SET_ROLES, or null when the name says nothing. */
export function classifyMap(fileName) {
    const base = String(fileName).split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i, '').toLowerCase()
        // Resolution and format tags at the end say nothing about the role: _1K, -2k-jpg, _4096.
        .replace(/([^a-z0-9]+(\d+k|\d{3,5}|jpg|jpeg|png|tif|tiff|exr|webp))+$/g, '');
    for (const [role, re] of NAMES) if (re.test(base)) return role;
    return null;
}

/**
 * Which file plays which role in a set: { roles: { role: name }, name, unknown: [names] }.
 * The first file of a role wins; a single unnamed image is taken as the colour. `name` is what the
 * files share at the start (the set's own name), tidied.
 */
export function planSet(fileNames) {
    const images = fileNames.filter(n => /\.(png|jpe?g|webp|avif|bmp|gif)$/i.test(n));
    const roles = {}, unknown = [];
    for (const n of images) {
        const role = classifyMap(n);
        if (role && !(role in roles)) roles[role] = n; else if (!role) unknown.push(n);
    }
    if (!roles.color && unknown.length === 1 && !Object.keys(roles).length) roles.color = unknown.pop();
    const bases = images.map(n => n.split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i, ''));
    let common = bases[0] ?? '';
    for (const b of bases) while (common && !b.toLowerCase().startsWith(common.toLowerCase())) common = common.slice(0, -1);
    const name = common.replace(/([_\-. ]+(\d+k|jpg|png))+[_\-. ]*$/i, '').replace(/[_\-. ]+$/, '').replace(/[_\-.]+/g, ' ').trim().slice(0, 40);
    return { roles, name: name.length >= 2 ? name : 'IMPORTED SET', unknown };
}

/** Whether a plan has enough to make a surface: a colour, a normal or a roughness of some kind. */
export const usablePlan = plan => ['color', 'normal', 'normalDX', 'roughness', 'gloss', 'arm', 'orm'].some(r => plan.roles[r]);

const at = (img, x, y, w, h, c) => {
    // Nearest sample of an image of another size (the app hands every map in at the size asked,
    // so this only matters to callers that don't).
    const sx = Math.min(img.width - 1, Math.floor(x * img.width / w)), sy = Math.min(img.height - 1, Math.floor(y * img.height / h));
    return img.data[(sy * img.width + sx) * 4 + c];
};

/**
 * Packs decoded maps ({ role: { data: RGBA bytes, width, height } }) into the three pictures:
 * { color, normal, arm, holes }, each { data, width, height } RGBA. `size` is the colour and
 * normal size, the ARM picture is half that. Missing maps get neutral values: white colour, a
 * flat normal, full ambient light, roughness 1 and metalness 1, so the material's own roughness
 * and metalness apply (they multiply the picture).
 * - a DirectX normal has its green flipped; `flipNormal` flips an unnamed one;
 * - gloss is inverted into roughness; arm and orm pictures are read as red AO, green roughness,
 *   blue metalness (glTF's packing), and separate maps win over them;
 * - `noAo: true` beside a packed picture says its red isn't ambient occlusion (a glTF without an
 *   occlusion texture);
 * - opacity (or a colour picture's own alpha) under 50% anywhere makes a `holes` set.
 */
export function packSet(maps, { size = 1024, flipNormal = false } = {}) {
    const half = Math.max(1, size >> 1);
    const color = new Uint8ClampedArray(size * size * 4), normal = new Uint8ClampedArray(size * size * 4), arm = new Uint8ClampedArray(half * half * 4);
    const nrm = maps.normal ?? maps.normalDX;
    const flipGreen = maps.normal ? flipNormal : maps.normalDX ? !flipNormal : false;
    let holes = false;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        for (let c = 0; c < 3; c++) color[i + c] = maps.color ? at(maps.color, x, y, size, size, c) : 255;
        const a = maps.opacity ? at(maps.opacity, x, y, size, size, 0) : maps.color ? at(maps.color, x, y, size, size, 3) : 255;
        color[i + 3] = a >= 128 ? 255 : 0;
        if (a < 128) holes = true;
        normal[i] = nrm ? at(nrm, x, y, size, size, 0) : 128;
        const g = nrm ? at(nrm, x, y, size, size, 1) : 128;
        normal[i + 1] = flipGreen ? 255 - g : g;
        normal[i + 2] = nrm ? at(nrm, x, y, size, size, 2) : 255;
        normal[i + 3] = 255;
    }
    const packed = maps.arm ?? maps.orm;
    for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
        const i = (y * half + x) * 4;
        arm[i] = maps.ao ? at(maps.ao, x, y, half, half, 0) : packed && !maps.noAo ? at(packed, x, y, half, half, 0) : 255;
        arm[i + 1] = maps.roughness ? at(maps.roughness, x, y, half, half, 1) : maps.gloss ? 255 - at(maps.gloss, x, y, half, half, 1) : packed ? at(packed, x, y, half, half, 1) : 255;
        arm[i + 2] = maps.metalness ? at(maps.metalness, x, y, half, half, 2) : packed ? at(packed, x, y, half, half, 2) : 255;
        arm[i + 3] = 255;
    }
    return { color: { data: color, width: size, height: size }, normal: { data: normal, width: size, height: size }, arm: { data: arm, width: half, height: half }, holes };
}

/** Mean roughness and metalness (0..1) of a packed ARM picture, for the material's readout. */
export function armMeans(arm) {
    let r = 0, m = 0;
    const n = arm.width * arm.height;
    for (let i = 0; i < n; i++) { r += arm.data[i * 4 + 1]; m += arm.data[i * 4 + 2]; }
    return { roughness: r / n / 255, metalness: m / n / 255 };
}

/**
 * The pictures of the first textured material in a .glb, as { role: { bytes, mime } }:
 * color (baseColorTexture), normal, and orm (metallicRoughnessTexture; its red is only ambient
 * occlusion when the occlusion texture is the same picture, else `ao` is given apart).
 * Returns null when the file isn't a GLB or has no textured material.
 */
export function glbMaterialImages(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 20 || dv.getUint32(0, true) !== 0x46546c67) return null;
    let json = null, bin = null;
    for (let o = 12; o + 8 <= bytes.length;) {
        const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true), body = bytes.subarray(o + 8, o + 8 + len);
        if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body)); else if (type === 0x004e4942) bin = body;
        o += 8 + len;
    }
    if (!json || !bin) return null;
    const image = tex => {
        const src = json.textures?.[tex?.index]?.source, im = json.images?.[src], view = json.bufferViews?.[im?.bufferView];
        if (!view) return null;
        const start = view.byteOffset ?? 0;
        return { bytes: bin.subarray(start, start + view.byteLength), mime: im.mimeType ?? 'image/png' };
    };
    for (const m of json.materials ?? []) {
        const pbr = m.pbrMetallicRoughness ?? {};
        const out = { color: image(pbr.baseColorTexture), normal: image(m.normalTexture), orm: image(pbr.metallicRoughnessTexture) };
        const occ = image(m.occlusionTexture);
        if (occ && m.occlusionTexture.index !== pbr.metallicRoughnessTexture?.index) out.ao = occ;
        // Without an occlusion texture the packed picture's red means nothing: full ambient light.
        if (out.orm && !occ) out.noAo = true;
        for (const k of Object.keys(out)) if (!out[k]) delete out[k];
        if (out.color || out.normal || out.orm) return { roles: out, name: (m.name ?? 'GLB MATERIAL').slice(0, 40) };
    }
    return null;
}
