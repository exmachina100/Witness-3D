// Scanned surfaces: real PBR texture sets from Poly Haven (photographed) and ambientCG (mostly made
// in Substance),
// both CC0 (public domain, no attribution required; credited in NOTICE and docs/scanned-materials.md).
// Each set is packed by tools/pack-scans.py into three square JPEGs that tile seamlessly:
// - color: base colour, sRGB. `tint` sets are greyscale (mean linear 0.8) so the material colour leads;
// - normal: tangent-space normal, OpenGL convention (green up);
// - arm: red ambient occlusion, green roughness, blue metalness (glTF's packing), linear.
// A `holes` set's colour file is a PNG whose alpha cuts the holes out (wire mesh, perforated sheet).
// `size` is the real width one tile covers, in mm, and becomes the material's Texture scale.
// A material slot `scan: '<id>'` uses one; these replace the generated textures (materialTextures.js),
// which stay available as LEGACY PROCEDURAL.

/** The sets, in the order the editor lists them. */
export const SCANS = [
    { id: 'metal-brushed', name: 'BRUSHED METAL', source: 'ambientCG', asset: 'Metal009', size: 300, tint: false, color: new URL('./scans/metal-brushed-color.jpg', import.meta.url).href, normal: new URL('./scans/metal-brushed-normal.jpg', import.meta.url).href, arm: new URL('./scans/metal-brushed-arm.jpg', import.meta.url).href },
    { id: 'metal-brushed-fine', name: 'FINE BRUSHED METAL', source: 'ambientCG', asset: 'Metal012', size: 300, tint: false, color: new URL('./scans/metal-brushed-fine-color.jpg', import.meta.url).href, normal: new URL('./scans/metal-brushed-fine-normal.jpg', import.meta.url).href, arm: new URL('./scans/metal-brushed-fine-arm.jpg', import.meta.url).href },
    { id: 'metal-brushed-circular', name: 'CIRCULAR BRUSHED METAL', source: 'ambientCG', asset: 'Metal051A', size: 200, tint: false, color: new URL('./scans/metal-brushed-circular-color.jpg', import.meta.url).href, normal: new URL('./scans/metal-brushed-circular-normal.jpg', import.meta.url).href, arm: new URL('./scans/metal-brushed-circular-arm.jpg', import.meta.url).href },
    { id: 'metal-scratched', name: 'SCRATCHED STEEL', source: 'ambientCG', asset: 'Metal038', size: 400, tint: false, color: new URL('./scans/metal-scratched-color.jpg', import.meta.url).href, normal: new URL('./scans/metal-scratched-normal.jpg', import.meta.url).href, arm: new URL('./scans/metal-scratched-arm.jpg', import.meta.url).href },
    { id: 'metal-cast', name: 'CAST METAL', source: 'ambientCG', asset: 'Metal006', size: 400, tint: false, color: new URL('./scans/metal-cast-color.jpg', import.meta.url).href, normal: new URL('./scans/metal-cast-normal.jpg', import.meta.url).href, arm: new URL('./scans/metal-cast-arm.jpg', import.meta.url).href },
    { id: 'metal-rough', name: 'ROUGH ALUMINIUM', source: 'ambientCG', asset: 'Metal050B', size: 300, tint: false, color: new URL('./scans/metal-rough-color.jpg', import.meta.url).href, normal: new URL('./scans/metal-rough-normal.jpg', import.meta.url).href, arm: new URL('./scans/metal-rough-arm.jpg', import.meta.url).href },
    { id: 'powder-coat', name: 'POWDER COAT', source: 'ambientCG', asset: 'Metal029', size: 300, tint: false, color: new URL('./scans/powder-coat-color.jpg', import.meta.url).href, normal: new URL('./scans/powder-coat-normal.jpg', import.meta.url).href, arm: new URL('./scans/powder-coat-arm.jpg', import.meta.url).href },
    { id: 'diamond-plate', name: 'DIAMOND PLATE', source: 'ambientCG', asset: 'DiamondPlate008A', size: 400, tint: false, color: new URL('./scans/diamond-plate-color.jpg', import.meta.url).href, normal: new URL('./scans/diamond-plate-normal.jpg', import.meta.url).href, arm: new URL('./scans/diamond-plate-arm.jpg', import.meta.url).href },
    { id: 'carbon-fibre', name: 'CARBON FIBRE', source: 'ambientCG', asset: 'Fabric004', size: 60, tint: false, color: new URL('./scans/carbon-fibre-color.jpg', import.meta.url).href, normal: new URL('./scans/carbon-fibre-normal.jpg', import.meta.url).href, arm: new URL('./scans/carbon-fibre-arm.jpg', import.meta.url).href },
    { id: 'plastic-textured', name: 'TEXTURED PLASTIC', source: 'ambientCG', asset: 'Plastic018A', size: 300, tint: true, color: new URL('./scans/plastic-textured-color.jpg', import.meta.url).href, normal: new URL('./scans/plastic-textured-normal.jpg', import.meta.url).href, arm: new URL('./scans/plastic-textured-arm.jpg', import.meta.url).href },
    { id: 'plastic-smooth', name: 'SMOOTH PLASTIC', source: 'ambientCG', asset: 'Plastic012A', size: 300, tint: true, color: new URL('./scans/plastic-smooth-color.jpg', import.meta.url).href, normal: new URL('./scans/plastic-smooth-normal.jpg', import.meta.url).href, arm: new URL('./scans/plastic-smooth-arm.jpg', import.meta.url).href },
    { id: 'rubber-speckled', name: 'SPECKLED RUBBER', source: 'ambientCG', asset: 'Rubber001', size: 300, tint: false, color: new URL('./scans/rubber-speckled-color.jpg', import.meta.url).href, normal: new URL('./scans/rubber-speckled-normal.jpg', import.meta.url).href, arm: new URL('./scans/rubber-speckled-arm.jpg', import.meta.url).href },
    { id: 'rubber', name: 'RUBBER', source: 'ambientCG', asset: 'Rubber004', size: 300, tint: true, color: new URL('./scans/rubber-color.jpg', import.meta.url).href, normal: new URL('./scans/rubber-normal.jpg', import.meta.url).href, arm: new URL('./scans/rubber-arm.jpg', import.meta.url).href },
    { id: 'leather-black', name: 'BLACK LEATHER', source: 'ambientCG', asset: 'Leather032', size: 300, tint: false, color: new URL('./scans/leather-black-color.jpg', import.meta.url).href, normal: new URL('./scans/leather-black-normal.jpg', import.meta.url).href, arm: new URL('./scans/leather-black-arm.jpg', import.meta.url).href },
    { id: 'leather-smooth', name: 'SMOOTH LEATHER', source: 'ambientCG', asset: 'Leather037', size: 300, tint: false, color: new URL('./scans/leather-smooth-color.jpg', import.meta.url).href, normal: new URL('./scans/leather-smooth-normal.jpg', import.meta.url).href, arm: new URL('./scans/leather-smooth-arm.jpg', import.meta.url).href },
    { id: 'leather-brown', name: 'BROWN LEATHER', source: 'Poly Haven', asset: 'brown_leather', size: 300, tint: false, color: new URL('./scans/leather-brown-color.jpg', import.meta.url).href, normal: new URL('./scans/leather-brown-normal.jpg', import.meta.url).href, arm: new URL('./scans/leather-brown-arm.jpg', import.meta.url).href },
    { id: 'leather-tan', name: 'TAN LEATHER', source: 'Poly Haven', asset: 'fabric_leather_02', size: 400, tint: false, color: new URL('./scans/leather-tan-color.jpg', import.meta.url).href, normal: new URL('./scans/leather-tan-normal.jpg', import.meta.url).href, arm: new URL('./scans/leather-tan-arm.jpg', import.meta.url).href },
    { id: 'leather-white', name: 'GRAINED LEATHER', source: 'Poly Haven', asset: 'leather_white', size: 300, tint: true, color: new URL('./scans/leather-white-color.jpg', import.meta.url).href, normal: new URL('./scans/leather-white-normal.jpg', import.meta.url).href, arm: new URL('./scans/leather-white-arm.jpg', import.meta.url).href },
    { id: 'suede', name: 'SUEDE', source: 'Poly Haven', asset: 'scuba_suede', size: 200, tint: true, color: new URL('./scans/suede-color.jpg', import.meta.url).href, normal: new URL('./scans/suede-normal.jpg', import.meta.url).href, arm: new URL('./scans/suede-arm.jpg', import.meta.url).href },
    { id: 'linen', name: 'LINEN', source: 'Poly Haven', asset: 'rough_linen', size: 200, tint: true, color: new URL('./scans/linen-color.jpg', import.meta.url).href, normal: new URL('./scans/linen-normal.jpg', import.meta.url).href, arm: new URL('./scans/linen-arm.jpg', import.meta.url).href },
    { id: 'denim', name: 'DENIM', source: 'Poly Haven', asset: 'denim_fabric', size: 300, tint: false, color: new URL('./scans/denim-color.jpg', import.meta.url).href, normal: new URL('./scans/denim-normal.jpg', import.meta.url).href, arm: new URL('./scans/denim-arm.jpg', import.meta.url).href },
    { id: 'oak', name: 'OAK', source: 'Poly Haven', asset: 'oak_veneer_01', size: 400, tint: false, color: new URL('./scans/oak-color.jpg', import.meta.url).href, normal: new URL('./scans/oak-normal.jpg', import.meta.url).href, arm: new URL('./scans/oak-arm.jpg', import.meta.url).href },
    { id: 'walnut', name: 'WALNUT', source: 'Poly Haven', asset: 'walnut_veneer', size: 400, tint: false, color: new URL('./scans/walnut-color.jpg', import.meta.url).href, normal: new URL('./scans/walnut-normal.jpg', import.meta.url).href, arm: new URL('./scans/walnut-arm.jpg', import.meta.url).href },
    { id: 'plywood', name: 'PLYWOOD', source: 'Poly Haven', asset: 'plywood', size: 500, tint: false, color: new URL('./scans/plywood-color.jpg', import.meta.url).href, normal: new URL('./scans/plywood-normal.jpg', import.meta.url).href, arm: new URL('./scans/plywood-arm.jpg', import.meta.url).href },
    { id: 'concrete', name: 'CONCRETE', source: 'Poly Haven', asset: 'concrete_floor_02', size: 500, tint: false, color: new URL('./scans/concrete-color.jpg', import.meta.url).href, normal: new URL('./scans/concrete-normal.jpg', import.meta.url).href, arm: new URL('./scans/concrete-arm.jpg', import.meta.url).href },
    { id: 'rusty-metal', name: 'RUSTY METAL', source: 'Poly Haven', asset: 'rusty_metal_02', size: 500, tint: false, color: new URL('./scans/rusty-metal-color.jpg', import.meta.url).href, normal: new URL('./scans/rusty-metal-normal.jpg', import.meta.url).href, arm: new URL('./scans/rusty-metal-arm.jpg', import.meta.url).href },
    { id: 'marble-white', name: 'WHITE MARBLE', source: 'ambientCG', asset: 'Marble001', size: 600, tint: false, color: new URL('./scans/marble-white-color.jpg', import.meta.url).href, normal: new URL('./scans/marble-white-normal.jpg', import.meta.url).href, arm: new URL('./scans/marble-white-arm.jpg', import.meta.url).href },
    { id: 'marble-black', name: 'BLACK MARBLE', source: 'ambientCG', asset: 'Marble006', size: 600, tint: false, color: new URL('./scans/marble-black-color.jpg', import.meta.url).href, normal: new URL('./scans/marble-black-normal.jpg', import.meta.url).href, arm: new URL('./scans/marble-black-arm.jpg', import.meta.url).href },
    { id: 'granite', name: 'GRANITE', source: 'ambientCG', asset: 'Granite002A', size: 400, tint: false, color: new URL('./scans/granite-color.jpg', import.meta.url).href, normal: new URL('./scans/granite-normal.jpg', import.meta.url).href, arm: new URL('./scans/granite-arm.jpg', import.meta.url).href },
    { id: 'terrazzo', name: 'TERRAZZO', source: 'ambientCG', asset: 'Terrazzo005', size: 500, tint: false, color: new URL('./scans/terrazzo-color.jpg', import.meta.url).href, normal: new URL('./scans/terrazzo-normal.jpg', import.meta.url).href, arm: new URL('./scans/terrazzo-arm.jpg', import.meta.url).href },
    { id: 'asphalt', name: 'ASPHALT', source: 'ambientCG', asset: 'Asphalt020S', size: 1000, tint: false, color: new URL('./scans/asphalt-color.jpg', import.meta.url).href, normal: new URL('./scans/asphalt-normal.jpg', import.meta.url).href, arm: new URL('./scans/asphalt-arm.jpg', import.meta.url).href },
    { id: 'brick', name: 'BRICK', source: 'ambientCG', asset: 'Bricks059', size: 1500, tint: false, color: new URL('./scans/brick-color.jpg', import.meta.url).href, normal: new URL('./scans/brick-normal.jpg', import.meta.url).href, arm: new URL('./scans/brick-arm.jpg', import.meta.url).href },
    { id: 'clay', name: 'CLAY', source: 'ambientCG', asset: 'Clay002', size: 300, tint: false, color: new URL('./scans/clay-color.jpg', import.meta.url).href, normal: new URL('./scans/clay-normal.jpg', import.meta.url).href, arm: new URL('./scans/clay-arm.jpg', import.meta.url).href },
    { id: 'terracotta', name: 'TERRACOTTA', source: 'ambientCG', asset: 'Clay003', size: 300, tint: false, color: new URL('./scans/terracotta-color.jpg', import.meta.url).href, normal: new URL('./scans/terracotta-normal.jpg', import.meta.url).href, arm: new URL('./scans/terracotta-arm.jpg', import.meta.url).href },
    { id: 'cardboard', name: 'CARDBOARD', source: 'ambientCG', asset: 'Cardboard002', size: 300, tint: false, color: new URL('./scans/cardboard-color.jpg', import.meta.url).href, normal: new URL('./scans/cardboard-normal.jpg', import.meta.url).href, arm: new URL('./scans/cardboard-arm.jpg', import.meta.url).href },
    { id: 'paper', name: 'PAPER', source: 'ambientCG', asset: 'Paper001', size: 200, tint: false, color: new URL('./scans/paper-color.jpg', import.meta.url).href, normal: new URL('./scans/paper-normal.jpg', import.meta.url).href, arm: new URL('./scans/paper-arm.jpg', import.meta.url).href },
    { id: 'kraft-paper', name: 'KRAFT PAPER', source: 'ambientCG', asset: 'Paper006', size: 200, tint: false, color: new URL('./scans/kraft-paper-color.jpg', import.meta.url).href, normal: new URL('./scans/kraft-paper-normal.jpg', import.meta.url).href, arm: new URL('./scans/kraft-paper-arm.jpg', import.meta.url).href },
    { id: 'styrofoam', name: 'STYROFOAM', source: 'ambientCG', asset: 'Styrofoam001', size: 200, tint: false, color: new URL('./scans/styrofoam-color.jpg', import.meta.url).href, normal: new URL('./scans/styrofoam-normal.jpg', import.meta.url).href, arm: new URL('./scans/styrofoam-arm.jpg', import.meta.url).href },
    { id: 'cork', name: 'CORK', source: 'ambientCG', asset: 'Cork003', size: 300, tint: false, color: new URL('./scans/cork-color.jpg', import.meta.url).href, normal: new URL('./scans/cork-normal.jpg', import.meta.url).href, arm: new URL('./scans/cork-arm.jpg', import.meta.url).href },
    { id: 'osb', name: 'OSB BOARD', source: 'ambientCG', asset: 'Chipboard004', size: 600, tint: false, color: new URL('./scans/osb-color.jpg', import.meta.url).href, normal: new URL('./scans/osb-normal.jpg', import.meta.url).href, arm: new URL('./scans/osb-arm.jpg', import.meta.url).href },
    { id: 'chips-dark', name: 'DARK CHIPS', source: 'ambientCG', asset: 'Terrazzo003', size: 250, tint: true, color: new URL('./scans/chips-dark-color.jpg', import.meta.url).href, normal: new URL('./scans/chips-dark-normal.jpg', import.meta.url).href, arm: new URL('./scans/chips-dark-arm.jpg', import.meta.url).href },
    { id: 'perforated', name: 'PERFORATED SHEET', source: 'ambientCG', asset: 'SheetMetal002', size: 60, tint: false, holes: true, color: new URL('./scans/perforated-color.png', import.meta.url).href, normal: new URL('./scans/perforated-normal.jpg', import.meta.url).href, arm: new URL('./scans/perforated-arm.jpg', import.meta.url).href },
    { id: 'wire-mesh', name: 'WIRE MESH', source: 'ambientCG', asset: 'Fence007A', size: 40, tint: true, holes: true, color: new URL('./scans/wire-mesh-color.png', import.meta.url).href, normal: new URL('./scans/wire-mesh-normal.jpg', import.meta.url).href, arm: new URL('./scans/wire-mesh-arm.jpg', import.meta.url).href },
    { id: 'fine-mesh', name: 'FINE MESH', source: 'ambientCG', asset: 'Fence008A', size: 30, tint: true, holes: true, color: new URL('./scans/fine-mesh-color.png', import.meta.url).href, normal: new URL('./scans/fine-mesh-normal.jpg', import.meta.url).href, arm: new URL('./scans/fine-mesh-arm.jpg', import.meta.url).href },
    { id: 'expanded-metal', name: 'EXPANDED METAL', source: 'ambientCG', asset: 'MetalWalkway013', size: 100, tint: true, holes: true, color: new URL('./scans/expanded-metal-color.png', import.meta.url).href, normal: new URL('./scans/expanded-metal-normal.jpg', import.meta.url).href, arm: new URL('./scans/expanded-metal-arm.jpg', import.meta.url).href },
];

/** The set called `id`, or null. */
export const scanOf = id => SCANS.find(s => s.id === id) ?? custom.get(id) ?? null;

// Sets the user brought in (Import texture set; textureSets.js): kept beside the built-in ones for
// this session and saved in the .w3d with the materials that use them. Their three pictures are
// data URLs. Ids start with `set:` so they can't shadow a built-in set.
const custom = new Map();
const PICTURE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
/** What is wrong with an imported set's record; empty when it is fine. */
export function checkScanSet(s) {
    const out = [];
    if (typeof s?.id !== 'string' || !/^set:[a-z0-9-]{1,40}$/.test(s.id)) out.push('id must be set:<name>');
    if (typeof s?.name !== 'string' || !s.name.trim() || s.name.length > 60) out.push('name must be 1 to 60 characters');
    if (!(s?.size > 0 && s.size <= 100000)) out.push('size must be 0 to 100000 mm');
    for (const k of ['color', 'normal', 'arm']) if (typeof s?.[k] !== 'string' || !PICTURE.test(s[k])) out.push(`${k} must be an image`);
    return out;
}
/** Adds (or replaces) an imported set; returns it. Throws when the record is wrong. */
export function registerScan(s) {
    const bad = checkScanSet(s);
    if (bad.length) throw new Error(bad[0]);
    const set = { id: s.id, name: s.name.trim().toUpperCase(), source: typeof s.source === 'string' ? s.source.slice(0, 40) : 'Imported', asset: typeof s.asset === 'string' ? s.asset.slice(0, 60) : '', size: s.size, tint: !!s.tint, ...(s.holes ? { holes: true } : {}), color: s.color, normal: s.normal, arm: s.arm, imported: true };
    custom.set(set.id, set);
    return set;
}
/** The imported sets, in the order they came. */
export const customScans = () => [...custom.values()];
/** Forgets the imported sets (a new or another file). */
export const clearCustomScans = () => custom.clear();
/** An id no set has yet, from a name: set:<slug>, set:<slug>-2, ... */
export function newScanId(name) {
    const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'set';
    for (let n = 1; ; n++) { const id = `set:${slug}${n > 1 ? `-${n}` : ''}`; if (!custom.has(id)) return id; }
}

/** How much a set's colour is scaled so a tinted (grey) map keeps the material colour's brightness. */
export const scanGain = s => (s?.tint ? 1.25 : 1);

// The sets' file bytes, for exports that embed them (GLB): fetched once, kept.
const bytes = new Map();
/** Fetches set `id`'s three files into the cache (no-op when unknown or already there). */
/** The bytes of a base64 data URL, or null when `url` isn't one. */
export function dataUrlBytes(url) {
    const m = /^data:[^;,]+;base64,(.*)$/.exec(url ?? '');
    return m ? Uint8Array.from(atob(m[1]), ch => ch.charCodeAt(0)) : null;
}
export async function loadScanBytes(id) {
    const s = scanOf(id);
    if (!s) return;
    await Promise.all([s.color, s.normal, s.arm].filter(u => !bytes.has(u)).map(async u => {
        // An imported set's pictures are data URLs: decoded here, as the desktop app's content
        // policy doesn't let fetch() read them.
        const data = dataUrlBytes(u);
        if (data) { bytes.set(u, data); return; }
        const r = await fetch(u);
        if (r.ok) bytes.set(u, new Uint8Array(await r.arrayBuffer()));
    }));
}
/** A cached file's bytes, or null. */
export const scanBytes = url => bytes.get(url) ?? null;
/** Puts a file's bytes in the cache (tests, or a host that reads files itself). */
export const setScanBytes = (url, b) => bytes.set(url, b);
