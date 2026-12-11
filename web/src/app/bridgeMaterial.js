// What the Blender and Cinema 4D bridges are told about a body's material: its physical values,
// so a render there starts close to Render mode here. Textures and wear stay behind (the bridges
// carry no images). Colours go as linear RGB 0..1, which both apps' shaders take.
const linear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const round = v => Math.round(v * 1e4) / 1e4;

/** '#rrggbb' as linear [r, g, b]; grey when it is not a colour. */
export function linearRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ''));
    if (!m) return [0.5, 0.5, 0.5];
    return [0, 2, 4].map(i => round(linear(parseInt(m[1].slice(i, i + 2), 16) / 255)));
}

const num = (v, low, high, otherwise) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : otherwise);

/** The bridge's record of material `m` (null for none). */
export function bridgeMaterial(m) {
    if (!m) return null;
    return {
        id: m.id, name: String(m.name ?? `MATERIAL ${m.id}`),
        color: linearRgb(m.color),
        metalness: num(m.metalness, 0, 1, 0), roughness: num(m.roughness, 0, 1, 0.5),
        ior: num(m.ior, 1, 4, 1.5), opacity: num(m.opacity, 0, 1, 1),
        transmission: num(m.transmission, 0, 1, 0),
        clearcoat: num(m.clearcoat, 0, 1, 0), clearcoatRoughness: num(m.clearcoatRoughness, 0, 1, 0),
        sheen: num(m.sheen, 0, 1, 0),
    };
}
