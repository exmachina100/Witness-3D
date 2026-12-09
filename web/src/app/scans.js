// Scanned surfaces: real PBR texture sets from Poly Haven (photographed) and ambientCG (mostly made
// in Substance),
// both CC0 (public domain, no attribution required; credited in NOTICE and docs/scanned-materials.md).
// Each set is packed by tools/pack-scans.py into three square JPEGs that tile seamlessly:
// - color: base colour, sRGB. `tint` sets are greyscale (mean linear 0.8) so the material colour leads;
// - normal: tangent-space normal, OpenGL convention (green up);
// - arm: red ambient occlusion, green roughness, blue metalness (glTF's packing), linear.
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
];

/** The set called `id`, or null. */
export const scanOf = id => SCANS.find(s => s.id === id) ?? null;

/** How much a set's colour is scaled so a tinted (grey) map keeps the material colour's brightness. */
export const scanGain = s => (s?.tint ? 1.25 : 1);

// The sets' file bytes, for exports that embed them (GLB): fetched once, kept.
const bytes = new Map();
/** Fetches set `id`'s three files into the cache (no-op when unknown or already there). */
export async function loadScanBytes(id) {
    const s = scanOf(id);
    if (!s) return;
    await Promise.all([s.color, s.normal, s.arm].filter(u => !bytes.has(u)).map(async u => {
        const r = await fetch(u);
        if (r.ok) bytes.set(u, new Uint8Array(await r.arrayBuffer()));
    }));
}
/** A cached file's bytes, or null. */
export const scanBytes = url => bytes.get(url) ?? null;
/** Puts a file's bytes in the cache (tests, or a host that reads files itself). */
export const setScanBytes = (url, b) => bytes.set(url, b);
