import { SCANS, scanOf } from './scans.js';
import { MEASURED_SOURCE, measuredParams } from './materials/measuredValues.js';
// Shader modes, render mode and materials, after Plasticity's manual (Shader Mode, Render Mode,
// Set / Fork / Remove Material). Plasticity's matcaps are images; these are drawn in the shader from
// the face normal instead, so nothing of theirs is used. The order and names follow the manual's
// list; `mode` is the number the face shader switches on (App.js), `swatch` a CSS look for the button.

export const SHADERS = [
    { id: 'ceramic-dark', name: 'Ceramic dark', use: 'Default appearance', mode: 0, swatch: 'radial-gradient(circle at 35% 30%, #717379, #26272a 70%)' },
    { id: 'metal-carpaint', name: 'Metal carpaint', use: 'Glossy', mode: 1, swatch: 'radial-gradient(circle at 35% 30%, #fff 0 6%, #6a7f99 14%, #1c2635 72%)' },
    { id: 'dark-shiny', name: 'Dark shiny', use: 'Glossy', mode: 2, swatch: 'radial-gradient(circle at 35% 30%, #fff 0 5%, #3a3a3a 12%, #0b0b0b 70%)' },
    { id: 'gradient', name: 'Gradient', use: 'Ambient gradient', mode: 3, swatch: 'linear-gradient(#d9d4c7, #4a4844)' },
    { id: 'ceramic-light', name: 'Ceramic lightbulb', use: 'Highlight checker; shows material colours', mode: 4, color: true, swatch: 'radial-gradient(circle at 35% 30%, #fff 0 8%, #d8d2c4 20%, #6b675e 75%)' },
    { id: 'color', name: 'Color matcap', use: 'Matte; shows material colours', mode: 5, color: true, swatch: 'radial-gradient(circle at 40% 35%, #c9c4b8, #5d5a53 80%)' },
    { id: 'silhouette', name: 'Black silhouette', use: 'Silhouette checker', mode: 6, swatch: '#000' },
    { id: 'color-silhouette', name: 'Color silhouette', use: 'Silhouette checker; shows material colours', mode: 7, color: true, swatch: '#9a968c' },
    { id: 'isophote', name: 'Isophote / isoangle', use: 'Surface continuity; follows the view', mode: 8, option: 'stripes', swatch: 'repeating-radial-gradient(circle at 50% 50%, #eee 0 3px, #222 3px 6px)' },
    { id: 'draft', name: 'Draft angle', use: 'Draft against the construction plane normal', mode: 9, option: 'draft', swatch: 'linear-gradient(#4db86b 0 40%, #ecad38 40% 60%, #db4c42 60%)' },
    { id: 'zebra-h', name: 'Horizontal zebra', use: 'Surface continuity', mode: 10, option: 'stripes', swatch: 'repeating-linear-gradient(#eee 0 3px, #111 3px 6px)' },
    { id: 'zebra-v', name: 'Vertical zebra', use: 'Surface continuity', mode: 11, option: 'stripes', swatch: 'repeating-linear-gradient(90deg, #eee 0 3px, #111 3px 6px)' },
    { id: 'zebra-ref', name: 'Reflection zebra', use: 'Reflection checker with environment', mode: 18, option: 'stripes', swatch: 'repeating-linear-gradient(45deg, #eee 0 3px, #111 3px 6px)' },
    { id: 'topography', name: 'Topography', use: 'Height lines along the construction plane normal', mode: 12, option: 'spacing', swatch: 'repeating-linear-gradient(#2a2926 0 4px, #ff4d00 4px 5px)' },
    { id: 'face-direction', name: 'Normal checker', use: 'Blue faces out, red faces in', mode: 13, swatch: 'linear-gradient(90deg, #3d6fd9 50%, #d94a3d 50%)' },
    { id: 'reflection', name: 'Reflection check', use: 'Environment reflection map', mode: 19, option: 'stripes', swatch: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 25%, #0f3460 50%, #e94560 75%, #fff 100%)' },
    { id: 'isophote-ref', name: 'Reflection isophote', use: 'Isophotes with reflection vector', mode: 20, option: 'stripes', swatch: 'repeating-radial-gradient(circle at 30% 30%, #fff 0 3px, #000 3px 6px)' },
    // Plasticity 2026.2's curvature shaders: red where a face bends outward, blue inward, green flat,
    // full colour at the curvature of the Radius option.
    { id: 'gaussian', name: 'Gaussian curvature', use: 'Red domes, blue saddles, green flat or developable', mode: 15, option: 'radius', swatch: 'linear-gradient(90deg, #3d6fd9, #4db86b, #db4c42)' },
    { id: 'mean', name: 'Mean curvature', use: 'Red bulging out, blue in, green flat or balanced', mode: 16, option: 'radius', swatch: 'linear-gradient(90deg, #3d6fd9, #4db86b 50%, #db4c42)' },
    { id: 'max-curvature', name: 'Max curvature', use: 'How sharply each point bends, green flat to red tight', mode: 17, option: 'radius', swatch: 'linear-gradient(90deg, #4db86b, #ecad38, #db4c42)' },
];
export const shader = id => SHADERS.find(s => s.id === id) ?? SHADERS[0];

/** Material Options: stripe count for zebra and isophotes, draft threshold in degrees, topography spacing in mm, and the radius whose curvature shows at full colour. */
export const SHADER_OPTIONS = {
    stripes: { label: 'STRIPES', value: 24, min: 4, max: 96, step: 4 },
    draft: { label: 'DRAFT °', value: 1, min: 0.25, max: 15, step: 0.25 },
    spacing: { label: 'SPACING', value: 2, min: 0.25, max: 50, step: 0.25 },
    radius: { label: 'RADIUS', value: 10, min: 1, max: 200, step: 1 },
};

/** Render mode lighting presets, built in the viewport from simple scenes (no HDR files): lighting.js. */
export { LIGHTING_PRESETS as ENVIRONMENTS } from './lighting.js';

/**
 * A new material with Plasticity's base parameters, and its advanced ones (clearcoat, sheen,
 * iridescence, transmission) off; density in g/cm³ (steel is 7.85), thickness in mm.
 */
export function newMaterial(n, base = {}) {
    return {
        id: n, name: `MATERIAL ${n}`, color: '#9a968c', roughness: 0.5, metalness: 0, ior: 1.5, opacity: 1, density: 1,
        clearcoat: 0, clearcoatRoughness: 0, sheen: 0, sheenRoughness: 1, sheenColor: '#ffffff', iridescence: 0, transmission: 0, thickness: 0,
        ...TEXTURE_DEFAULTS, ...WEAR_DEFAULTS,
        ...base,
    };
}

/**
 * The material library: common workshop materials as physical parameters (nothing taken from
 * Plasticity's library), with densities in g/cm³ for Mass. Where the Physically Based database
 * measured the material, its values are used (see `measured` below). Picking one
 * sets every parameter, so the advanced ones not named go back to their defaults.
 */
/**
 * A scanned surface (scans.js): colour, normal, ambient occlusion, roughness and metalness maps laid
 * on at the set's real size. Roughness becomes a multiplier of the scan's own (1 keeps it as scanned).
 */
const scan = (id, extra = {}) => ({ scan: id, textureScale: scanOf(id).size, roughness: 1, ...extra });
/** All three map slots on one of our own textures (materialTextures.js), one repeat over `scale` mm. */
const maps = (kind, scale, bump = 1, only = ['texture', 'roughnessTexture', 'bumpTexture']) => ({
    ...Object.fromEntries(only.map(k => [k, `proc:${kind}`])), textureScale: scale, bumpStrength: bump,
});
/**
 * Real-world measured values from the Physically Based database (physicallybased.info, CC0 1.0;
 * materials/measured.js): the keys named, taken from the database entry `name` (its own name).
 * The preset records the entry in `measured`, shown in the library tooltips. What a preset sets
 * after the spread is our own choice: usually the finish (roughness), since the database measures
 * polished samples, and the colour of dyed plastics and tinted glass.
 */
const measured = (name, keys) => ({ measured: name, ...measuredParams(name, keys) });
/** Colour, metalness, IOR (dielectrics only) and density. */
const FULL = ['color', 'metalness', 'ior', 'density'];
/** The bulk properties only, where the colour and finish are a choice: IOR and density. */
const PHYS = ['ior', 'density'];
/** Density only, for scanned surfaces whose colour comes from the scan. */
const DENS = ['density'];
/** Anodised aluminium: dyed colour, metalness, density and the measured roughness. */
const ANOD = ['color', 'metalness', 'density', 'roughness'];
/** Where measured values come from, for the About box and tooltips. */
export { MEASURED_SOURCE };
/** Library categories, in the order the Materials tab lists them. */
export const MATERIAL_CATEGORIES = ['AUTOMOTIVE', 'METAL', 'PLASTIC', 'RUBBER', 'GLASS', 'PAINT', 'WOOD', 'FABRIC', 'STONE', 'PAPER', 'MESH', 'AGED', 'REFERENCE'];
/**
 * The presets: physical values (densities in g/cm³ for Mass), measured ones where the database has
 * the material (`measured`), and, where the surface has a grain, a CC0 scan or one of our own
 * generated textures. Nothing here comes from another app's library.
 */
export const MATERIAL_LIBRARY = [
    // Automotive
    { category: 'AUTOMOTIVE', name: 'METALLIC SILVER', color: '#b9bcc0', metalness: 0.7, roughness: 0.35, density: 1.50, clearcoat: 1, clearcoatRoughness: 0.02, ...maps('flake', 4, 0.15) },
    { category: 'AUTOMOTIVE', name: 'METALLIC GRAPHITE', color: '#4a4d52', metalness: 0.7, roughness: 0.35, density: 1.50, clearcoat: 1, clearcoatRoughness: 0.02, ...maps('flake', 4, 0.15) },
    { category: 'AUTOMOTIVE', name: 'PEARL WHITE', color: '#f1efe9', metalness: 0.15, roughness: 0.3, density: 1.50, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 0.45, ...maps('flake', 4, 0.05, ['roughnessTexture']) },
    { category: 'AUTOMOTIVE', name: 'CANDY RED', color: '#8e0d14', metalness: 0.6, roughness: 0.25, density: 1.50, clearcoat: 1, clearcoatRoughness: 0.01, ...maps('flake', 4, 0.1) },
    { category: 'AUTOMOTIVE', name: 'RACING BLUE', color: '#1d3f8a', metalness: 0.5, roughness: 0.3, density: 1.50, clearcoat: 1, clearcoatRoughness: 0.02, ...maps('flake', 4, 0.1) },
    { category: 'AUTOMOTIVE', name: 'SOLID WHITE PAINT', color: '#ecebe7', roughness: 0.3, density: 1.50, clearcoat: 1, clearcoatRoughness: 0.03 },
    { category: 'AUTOMOTIVE', name: 'MATTE BLACK WRAP', color: '#1a1b1d', roughness: 0.62, density: 1.30, clearcoat: 0.2, clearcoatRoughness: 0.6 },
    { category: 'AUTOMOTIVE', name: 'SATIN CHROME', color: '#d2d4d6', metalness: 1, roughness: 0.22, density: 7.19 },
    { category: 'AUTOMOTIVE', name: 'BLACK CHROME', color: '#3b3d40', metalness: 1, roughness: 0.08, density: 7.19 },
    { category: 'AUTOMOTIVE', name: 'TYRE RUBBER', ...measured('Tire', ['color']), density: 1.15, sheen: 0.1, sheenRoughness: 0.8, ...scan('rubber', { textureScale: 150 }) },
    { category: 'AUTOMOTIVE', name: 'HEADLIGHT GLASS', ...measured('Plastic (PC)', PHYS), color: '#ffffff', roughness: 0, transmission: 1, thickness: 3 },
    { category: 'AUTOMOTIVE', name: 'TINTED GLASS', ...measured('Glass (Soda-lime)', PHYS), color: '#2d3236', roughness: 0.02, transmission: 0.75, thickness: 4 },
    { category: 'AUTOMOTIVE', name: 'TAIL LIGHT RED', ...measured('Plastic (Acrylic)', PHYS), color: '#b3121b', roughness: 0.05, transmission: 0.85, thickness: 3 },
    { category: 'AUTOMOTIVE', name: 'INTERIOR PLASTIC', color: '#2f3033', density: 1.05, ...scan('plastic-textured', { textureScale: 150 }) },
    { category: 'AUTOMOTIVE', name: 'ALCANTARA', color: '#2a2b2e', density: 0.30, sheen: 0.6, sheenRoughness: 0.4, sheenColor: '#8a8c92', ...scan('suede', { textureScale: 120 }) },
    { category: 'AUTOMOTIVE', name: 'NAPPA LEATHER', color: '#ffffff', density: 0.86, sheen: 0.15, sheenRoughness: 0.5, ...scan('leather-smooth') },
    // No CC0 scan of forged carbon exists: a dark stone-chip scan under clearcoat stands in for its chopped-fibre flakes.
    { category: 'AUTOMOTIVE', name: 'FORGED CARBON', color: '#4a4a50', density: 1.60, clearcoat: 1, clearcoatRoughness: 0.03, ...scan('chips-dark', { textureScale: 60, roughness: 0.6, normalStrength: 0.3 }) },
    // Metals
    { category: 'METAL', name: 'ALUMINIUM', ...measured('Aluminum', FULL), roughness: 0.35 },
    { category: 'METAL', name: 'POLISHED ALUMINIUM', ...measured('Aluminum', FULL), roughness: 0.08 },
    { category: 'METAL', name: 'BRUSHED ALUMINIUM', ...measured('Aluminum', DENS), color: '#ffffff', metalness: 1, ...scan('metal-brushed-fine') },
    { category: 'METAL', name: 'BRUSHED STEEL', ...measured('Stainless Steel', DENS), color: '#ffffff', metalness: 1, ...scan('metal-brushed') },
    { category: 'METAL', name: 'CHROME', ...measured('Chromium', FULL), roughness: 0.05 },
    { category: 'METAL', name: 'TITANIUM', ...measured('Titanium', FULL), roughness: 0.4 },
    { category: 'METAL', name: 'GOLD', ...measured('Gold', FULL), roughness: 0.2 },
    { category: 'METAL', name: 'COPPER', ...measured('Copper', FULL), roughness: 0.3 },
    { category: 'METAL', name: 'BRASS', ...measured('Brass', FULL), roughness: 0.3 },
    { category: 'METAL', name: 'ANODISED BLUE', ...measured('Aluminum (Anodized Blue)', ANOD) },
    { category: 'METAL', name: 'ANODISED BLACK', ...measured('Aluminum (Anodized Black)', ANOD) },
    { category: 'METAL', name: 'ANODISED SILVER', ...measured('Aluminum', DENS), color: '#d9dbde', metalness: 1, ...scan('metal-rough', { normalStrength: 0.5 }) },
    { category: 'METAL', name: 'ANODISED RED', ...measured('Aluminum (Anodized Red)', ANOD) },
    { category: 'METAL', name: 'ANODISED GOLD', ...measured('Aluminum', DENS), color: '#c9a45c', metalness: 1, roughness: 0.35 },
    { category: 'METAL', name: 'SPACE GREY', ...measured('Aluminum', DENS), color: '#6a6c70', metalness: 1, roughness: 0.4 },
    { category: 'METAL', name: 'BEAD-BLASTED STEEL', ...measured('Stainless Steel', DENS), color: '#ffffff', metalness: 1, ...scan('metal-cast', { textureScale: 200 }) },
    { category: 'METAL', name: 'CAST IRON', ...measured('Cast Iron', DENS), color: '#ffffff', metalness: 1, ...scan('metal-scratched') },
    { category: 'METAL', name: 'KNURLED STEEL', color: '#9da0a4', metalness: 1, roughness: 0.4, density: 7.85, ...maps('knurl', 12, 2) },
    { category: 'METAL', name: 'DIAMOND PLATE', ...measured('Aluminum', DENS), color: '#ffffff', metalness: 1, ...scan('diamond-plate') },
    { category: 'METAL', name: 'CIRCULAR BRUSHED', ...measured('Aluminum', DENS), color: '#ffffff', metalness: 1, ...scan('metal-brushed-circular') },
    { category: 'METAL', name: 'RUSTY STEEL', color: '#ffffff', metalness: 1, density: 7.85, ...scan('rusty-metal') },
    { category: 'METAL', name: 'STAINLESS STEEL', ...measured('Stainless Steel', FULL), roughness: 0.2 },
    { category: 'METAL', name: 'SILVER', ...measured('Silver', FULL), roughness: 0.15 },
    { category: 'METAL', name: 'NICKEL', ...measured('Nickel', FULL), roughness: 0.2 },
    { category: 'METAL', name: 'ZINC', ...measured('Zinc', FULL), roughness: 0.35 },
    { category: 'METAL', name: 'IRON', ...measured('Iron', FULL), roughness: 0.35 },
    { category: 'METAL', name: 'PLATINUM', ...measured('Platinum', FULL), roughness: 0.15 },
    { category: 'METAL', name: 'TUNGSTEN', ...measured('Tungsten', FULL), roughness: 0.3 },
    { category: 'METAL', name: 'MAGNESIUM', ...measured('Magnesium', FULL), roughness: 0.35 },
    { category: 'METAL', name: 'ANODISED GREEN', ...measured('Aluminum (Anodized Green)', ANOD) },
    { category: 'METAL', name: 'ANODISED ORANGE', ...measured('Aluminum (Anodized Orange)', ANOD) },
    { category: 'METAL', name: 'ANODISED PURPLE', ...measured('Aluminum (Anodized Purple)', ANOD) },
    { category: 'METAL', name: 'ANODISED YELLOW', ...measured('Aluminum (Anodized Yellow)', ANOD) },
    // Plastics
    { category: 'PLASTIC', name: 'ABS WHITE', color: '#ecebe6', roughness: 0.45, density: 1.05 },
    { category: 'PLASTIC', name: 'ABS BLACK', color: '#1d1d1f', roughness: 0.5, density: 1.05 },
    { category: 'PLASTIC', name: 'TEXTURED ABS', color: '#2b2c2e', density: 1.05, ...scan('plastic-textured') },
    { category: 'PLASTIC', name: 'GLOSS PLASTIC', color: '#d8d4cc', roughness: 0.12, density: 1.05, clearcoat: 0.4, clearcoatRoughness: 0.05 },
    { category: 'PLASTIC', name: 'MATTE PLASTIC', color: '#9a968c', roughness: 0.85, density: 1.05 },
    { category: 'PLASTIC', name: 'PLA ORANGE', ...measured('Plastic (PLA)', PHYS), color: '#ff4d00', roughness: 0.55 },
    { category: 'PLASTIC', name: 'NYLON', color: '#d9d4c7', roughness: 0.75, density: 1.14 },
    { category: 'PLASTIC', name: 'CERAMIC', ...measured('Porcelain', PHYS), color: '#f2f0ea', roughness: 0.15, clearcoat: 0.6, clearcoatRoughness: 0.05 },
    { category: 'PLASTIC', name: 'SOFT-TOUCH BLACK', color: '#222325', roughness: 0.88, density: 1.10, sheen: 0.15, sheenRoughness: 0.7 },
    { category: 'PLASTIC', name: 'SOFT-TOUCH GREY', color: '#8b8d90', roughness: 0.88, density: 1.10, sheen: 0.15, sheenRoughness: 0.7 },
    { category: 'PLASTIC', name: 'GLOSS PIANO BLACK', color: '#0d0d0e', roughness: 0.05, density: 1.05, clearcoat: 1, clearcoatRoughness: 0.01 },
    { category: 'PLASTIC', name: 'POLYPROPYLENE', ...measured('Plastic (PP)', PHYS), color: '#e4e2dc', roughness: 0.55, transmission: 0.15, thickness: 2 },
    { category: 'PLASTIC', name: 'CARBON FIBRE', color: '#ffffff', density: 1.60, clearcoat: 1, clearcoatRoughness: 0.04, ...scan('carbon-fibre') },
    { category: 'PLASTIC', name: 'PVC GREY', ...measured('Plastic (PVC)', PHYS), color: '#7d8084', roughness: 0.45 },
    { category: 'PLASTIC', name: 'POLYSTYRENE FOAM', ...measured('Polystyrene (Foam)', FULL), color: '#ffffff', ...scan('styrofoam') },
    // Rubber and silicone
    { category: 'RUBBER', name: 'RUBBER', ...measured('Tire', ['color', 'roughness']), density: 1.15, sheen: 0.2, sheenRoughness: 0.8 },
    { category: 'RUBBER', name: 'SPECKLED RUBBER', color: '#ffffff', density: 1.15, sheen: 0.1, sheenRoughness: 0.8, ...scan('rubber-speckled') },
    { category: 'RUBBER', name: 'STIPPLED RUBBER', color: '#262626', roughness: 0.85, density: 1.15, sheen: 0.2, sheenRoughness: 0.8, ...maps('stipple', 10, 1.5, ['roughnessTexture', 'bumpTexture']) },
    { category: 'RUBBER', name: 'TRANSLUCENT SILICONE', color: '#e8e4da', roughness: 0.4, density: 1.10, transmission: 0.55, thickness: 4, sheen: 0.2, sheenRoughness: 0.5 },
    { category: 'RUBBER', name: 'SILICONE', color: '#c7c3ba', roughness: 0.6, density: 1.10, sheen: 0.3, sheenRoughness: 0.5 },
    // Glass and acrylic
    { category: 'GLASS', name: 'GLASS', ...measured('Glass (Soda-lime)', [...PHYS, 'color', 'transmission']), roughness: 0, thickness: 2 },
    { category: 'GLASS', name: 'FROSTED GLASS', ...measured('Glass (Soda-lime)', PHYS), color: '#f4f6f8', roughness: 0.45, transmission: 1, thickness: 2 },
    { category: 'GLASS', name: 'CLEAR POLYCARBONATE', ...measured('Plastic (PC)', [...PHYS, 'color']), roughness: 0.05, transmission: 0.95, thickness: 3 },
    { category: 'GLASS', name: 'FROSTED ACRYLIC', ...measured('Plastic (Acrylic)', PHYS), color: '#f2f4f6', roughness: 0.5, transmission: 0.9, thickness: 3 },
    { category: 'GLASS', name: 'TINTED ACRYLIC BLUE', ...measured('Plastic (Acrylic)', PHYS), color: '#5a86c2', roughness: 0.05, transmission: 0.85, thickness: 3 },
    { category: 'GLASS', name: 'SAPPHIRE CRYSTAL', ...measured('Sapphire', PHYS), color: '#ffffff', roughness: 0, transmission: 1, thickness: 1 },
    { category: 'GLASS', name: 'SMOKED ACRYLIC', ...measured('Plastic (Acrylic)', PHYS), color: '#5b5e66', roughness: 0.05, transmission: 0.7, thickness: 3 },
    { category: 'GLASS', name: 'CLEAR ACRYLIC', ...measured('Plastic (Acrylic)', [...FULL, 'transmission']), roughness: 0, thickness: 3 },
    { category: 'GLASS', name: 'CLEAR PET', ...measured('Plastic (PET)', [...FULL, 'transmission']), roughness: 0, thickness: 0.5 },
    { category: 'GLASS', name: 'BOROSILICATE GLASS', ...measured('Glass (Borosilicate)', [...FULL, 'transmission']), roughness: 0, thickness: 2 },
    // Paint
    { category: 'PAINT', name: 'CAR PAINT', color: '#9c1b1b', roughness: 0.35, metalness: 0.3, density: 1.50, clearcoat: 1, clearcoatRoughness: 0.03 },
    { category: 'PAINT', name: 'METALLIC FLAKE', color: '#3d4f6b', roughness: 0.4, metalness: 0.6, density: 1.50, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 0.1 },
    { category: 'PAINT', name: 'GLOSS PAINT', color: '#e7e3da', roughness: 0.15, density: 1.40, clearcoat: 0.8, clearcoatRoughness: 0.05 },
    { category: 'PAINT', name: 'MATTE PAINT', color: '#3a3d40', roughness: 0.9, density: 1.40 },
    { category: 'PAINT', name: 'POWDER COAT', color: '#ffffff', density: 1.40, ...scan('powder-coat') },
    // Wood
    { category: 'WOOD', name: 'OAK', color: '#ffffff', density: 0.75, ...scan('oak') },
    { category: 'WOOD', name: 'WALNUT', color: '#ffffff', density: 0.64, ...scan('walnut') },
    { category: 'WOOD', name: 'PLYWOOD', color: '#ffffff', density: 0.60, ...scan('plywood') },
    { category: 'WOOD', name: 'OSB BOARD', color: '#ffffff', density: 0.62, ...scan('osb') },
    { category: 'WOOD', name: 'CORK', color: '#ffffff', density: 0.24, ...scan('cork') },
    // Fabric and leather
    { category: 'FABRIC', name: 'FABRIC', color: '#4a5a73', roughness: 1, density: 0.30, sheen: 1, sheenRoughness: 0.6, sheenColor: '#c9d2e6' },
    { category: 'FABRIC', name: 'LEATHER', color: '#ffffff', density: 0.86, sheen: 0.3, sheenRoughness: 0.5, ...scan('leather-brown') },
    { category: 'FABRIC', name: 'BLACK LEATHER', color: '#ffffff', density: 0.86, sheen: 0.08, sheenRoughness: 0.5, ...scan('leather-black') },
    { category: 'FABRIC', name: 'TAN LEATHER', color: '#ffffff', density: 0.86, sheen: 0.2, sheenRoughness: 0.5, ...scan('leather-tan') },
    { category: 'FABRIC', name: 'WHITE LEATHER', color: '#e8e4dc', density: 0.86, sheen: 0.2, sheenRoughness: 0.5, ...scan('leather-white') },
    { category: 'FABRIC', name: 'LINEN', color: '#c9c1b2', density: 0.30, sheen: 0.5, sheenRoughness: 0.6, ...scan('linen') },
    { category: 'FABRIC', name: 'DENIM', color: '#ffffff', density: 0.30, sheen: 0.3, sheenRoughness: 0.6, ...scan('denim') },
    // Stone and concrete
    { category: 'STONE', name: 'CONCRETE', ...measured('Concrete', DENS), color: '#ffffff', ...scan('concrete', { textureScale: 500 }) },
    { category: 'STONE', name: 'POLISHED STONE', color: '#ffffff', density: 2.70, clearcoat: 0.5, clearcoatRoughness: 0.05, ...scan('granite') },
    { category: 'STONE', name: 'BLACK MARBLE', ...measured('Marble', PHYS), color: '#ffffff', clearcoat: 0.5, clearcoatRoughness: 0.03, ...scan('marble-black') },
    { category: 'STONE', name: 'TERRAZZO', color: '#ffffff', density: 2.40, ...scan('terrazzo') },
    { category: 'STONE', name: 'MARBLE', ...measured('Marble', FULL), color: '#ffffff', ...scan('marble-white') },
    { category: 'STONE', name: 'PORCELAIN', ...measured('Porcelain', [...FULL, 'roughness']) },
    { category: 'STONE', name: 'BRICK', ...measured('Brick', FULL), color: '#ffffff', ...scan('brick') },
    { category: 'STONE', name: 'TERRACOTTA', ...measured('Terracotta', FULL), color: '#ffffff', ...scan('terracotta') },
    { category: 'STONE', name: 'CLAY', ...measured('Clay', FULL), color: '#ffffff', ...scan('clay') },
    { category: 'STONE', name: 'ASPHALT', ...measured('Asphalt (Fresh)', FULL), density: 2.30, color: '#ffffff', ...scan('asphalt') },
    // Paper
    { category: 'PAPER', name: 'CARDBOARD', ...measured('Cardboard', FULL), color: '#ffffff', ...scan('cardboard') },
    { category: 'PAPER', name: 'OFFICE PAPER', ...measured('Office Paper', FULL), color: '#ffffff', ...scan('paper') },
    { category: 'PAPER', name: 'KRAFT PAPER', color: '#ffffff', density: 0.80, ...scan('kraft-paper') },
    // Grilles and meshes: see-through, the holes cut out of the body's faces.
    { category: 'MESH', name: 'HEX GRILLE', color: '#1d1e20', metalness: 0.4, roughness: 0.45, density: 1.10, ...maps('hex-mesh', 40, 1) },
    { category: 'MESH', name: 'PERFORATED ALUMINIUM', ...measured('Aluminum', DENS), color: '#ffffff', metalness: 1, ...scan('perforated') },
    { category: 'MESH', name: 'SPEAKER MESH', color: '#4a4c50', metalness: 0.3, density: 1.20, ...scan('fine-mesh') },
    { category: 'MESH', name: 'STAINLESS WIRE MESH', ...measured('Stainless Steel', DENS), color: '#d6d1cb', metalness: 1, ...scan('wire-mesh') },
    { category: 'MESH', name: 'EXPANDED METAL', ...measured('Stainless Steel', DENS), color: '#d6d1cb', metalness: 1, ...scan('expanded-metal') },
    // Aged: worn paint showing metal on the sharp edges, dirt settled in the inside corners (wearMask.js).
    { category: 'AGED', name: 'WORN RED PAINT', color: '#9b1f1a', roughness: 0.45, density: 7.85, clearcoat: 0.3, clearcoatRoughness: 0.2, wear: 0.7, wearWidth: 1.5, wearColor: '#a7a9ac', dirt: 0.5, dirtWidth: 4, dirtColor: '#3b3328' },
    { category: 'AGED', name: 'WORN BLACK POWDER COAT', color: '#1c1c1e', roughness: 0.6, density: 7.85, wear: 0.6, wearWidth: 1, wearColor: '#9fa2a6', dirt: 0.4, dirtWidth: 3, dirtColor: '#4a4234' },
    { category: 'AGED', name: 'CHIPPED YELLOW ENAMEL', color: '#d9a21b', roughness: 0.35, density: 7.85, wear: 0.85, wearWidth: 2.5, wearColor: '#8d9094', dirt: 0.6, dirtWidth: 5, dirtColor: '#352c22' },
    { category: 'AGED', name: 'WORN ANODISED BLUE', color: '#24508a', metalness: 1, roughness: 0.35, density: 2.70, wear: 0.5, wearWidth: 0.8, wearColor: '#c9ccd0', dirt: 0.3, dirtWidth: 2, dirtColor: '#3a362f' },
    { category: 'AGED', name: 'DUSTY GREY PLASTIC', color: '#6e7074', roughness: 0.7, density: 1.05, wear: 0.3, wearWidth: 0.6, wearColor: '#8e9094', dirt: 0.8, dirtWidth: 6, dirtColor: '#8a7d68' },
    // Reference: a measured 18% grey card, to check lighting and exposure against.
    { category: 'REFERENCE', name: 'GREY CARD', ...measured('Gray Card', [...FULL, 'roughness']), density: 0.70 },
];

/**
 * Where a preset's values and surface come from, for its tooltip: the measured entry
 * (physicallybased.info), the scan's source and asset id, or our own generated texture.
 * Empty for a preset that is wholly our own choice.
 */
export function presetCredit(p) {
    const out = [];
    if (p.measured) out.push(`measured values: ${p.measured} (physicallybased.info)`);
    const sc = scanOf(p.scan);
    if (sc) out.push(`scan: ${sc.source} ${sc.asset} (CC0)`);
    else if (MAP_SLOTS.some(([k]) => /^proc:/.test(p[k] ?? ''))) out.push('generated texture');
    return out.join(' · ');
}

/** The advanced parameters as [key, label, low, high, step]; a colour where low is null. */
export const ADVANCED_MATERIAL = [
    ['clearcoat', 'CLEARCOAT', 0, 1, 0.05], ['clearcoatRoughness', 'COAT ROUGHNESS', 0, 1, 0.05],
    ['sheen', 'SHEEN', 0, 1, 0.05], ['sheenRoughness', 'SHEEN ROUGHNESS', 0, 1, 0.05], ['sheenColor', 'SHEEN COLOR', null],
    ['iridescence', 'IRIDESCENCE', 0, 1, 0.05], ['transmission', 'TRANSMISSION', 0, 1, 0.05], ['thickness', 'THICKNESS MM', 0, 1000, 0.5],
];
/**
 * Plasticity's TEXTURE section [Basics of Plasticity 10:53-12:37]: an image laid on the body from
 * three sides (box mapping), Texture scale as the mm one repeat covers, Blending how softly the
 * three sides merge where they meet (0 sharp, 1 soft), and Rotate X/Y/Z turning the mapping. The
 * mapping is inferred; Plasticity's manual doesn't describe it.
 */
export const TEXTURE_DEFAULTS = { scan: null, normalStrength: 1, texture: null, roughnessTexture: null, bumpTexture: null, bumpStrength: 1, textureScale: 100, textureBlend: 0.5, textureRotX: 0, textureRotY: 0, textureRotZ: 0, textureOffsetX: 0, textureOffsetY: 0, textureOffsetZ: 0, textureProjection: 'box' };
/**
 * The texture maps a material can carry, laid on with the same box mapping: colour (multiplies the
 * material colour), roughness (its green channel scales roughness) and bump (its red channel is a
 * height; Bump strength scales it). Each holds an image as a data URL, or `proc:<kind>` for one of
 * our own generated textures (materialTextures.js).
 */
export const MAP_SLOTS = [['texture', 'COLOR'], ['roughnessTexture', 'ROUGHNESS'], ['bumpTexture', 'BUMP']];
export const TEXTURE_FIELDS = [['textureScale', 'TEXTURE SCALE MM', 0.01, 100000, 1], ['textureBlend', 'BLENDING', 0, 1, 0.05], ['bumpStrength', 'BUMP STRENGTH', 0, 20, 0.1], ['normalStrength', 'NORMAL STRENGTH', 0, 4, 0.05]];
/**
 * Edge wear and dirt (wearMask.js), seen in Material preview and Rendered: Wear shows the wear
 * colour as bare metal on sharp convex edges and tight fillets within Wear width mm, broken up by
 * noise; Dirt darkens inside corners within Dirt width mm. 0 turns each off.
 */
export const WEAR_DEFAULTS = { wear: 0, wearWidth: 1.5, wearColor: '#a7a9ac', dirt: 0, dirtWidth: 4, dirtColor: '#3b3328' };
/** The wear parameters as [key, label, low, high, step]; a colour where low is null. */
export const WEAR_FIELDS = [
    ['wear', 'EDGE WEAR', 0, 1, 0.05], ['wearWidth', 'WEAR WIDTH MM', 0.01, 1000, 0.1], ['wearColor', 'WEAR COLOR', null],
    ['dirt', 'DIRT', 0, 1, 0.05], ['dirtWidth', 'DIRT WIDTH MM', 0.01, 1000, 0.5], ['dirtColor', 'DIRT COLOR', null],
];
/** Material keys holding a colour. */
export const isColorKey = k => k === 'color' || k === 'sheenColor' || k === 'wearColor' || k === 'dirtColor';

/** Checks a material's values; returns the problems, empty when it is fine. */
export function checkMaterial(m) {
    m = { ...WEAR_DEFAULTS, ...m };
    const out = [];
    for (const k of ['color', 'sheenColor', 'wearColor', 'dirtColor']) if (!/^#[0-9a-f]{6}$/i.test(m[k])) out.push(`${k} must be #rrggbb`);
    const ranges = [['roughness', 0, 1], ['metalness', 0, 1], ['opacity', 0, 1], ['ior', 1, 2.333], ...ADVANCED_MATERIAL.filter(r => r[2] !== null).map(([k, , lo, hi]) => [k, lo, hi]),
        ...TEXTURE_FIELDS.map(([k, , lo, hi]) => [k, lo, hi]), ['textureRotX', -360, 360], ['textureRotY', -360, 360], ['textureRotZ', -360, 360],
        ['textureOffsetX', -1e6, 1e6], ['textureOffsetY', -1e6, 1e6], ['textureOffsetZ', -1e6, 1e6],
        ...WEAR_FIELDS.filter(r => r[2] !== null).map(([k, , lo, hi]) => [k, lo, hi])];
    for (const [k, lo, hi] of ranges) if (!(m[k] >= lo && m[k] <= hi)) out.push(`${k} must be ${lo} to ${hi}`);
    if (!(m.density > 0)) out.push('density must be above 0');
    if (!['box', 'planar', 'cylindrical', 'spherical'].includes(m.textureProjection ?? 'box')) out.push('textureProjection must be box, planar, cylindrical or spherical');
    if (m.scan != null && !scanOf(m.scan)) out.push(`scan must be one of ${SCANS.map(s => s.id).join(', ')}, or an imported set`);
    for (const [k] of MAP_SLOTS) if (m[k] != null && !/^(data:image\/|proc:[a-z-]+)/.test(m[k])) out.push(`${k} must be an image`);
    return out;
}

/** Mass in grams of `volume` mm³ at `density` g/cm³. */
export const massOf = (volume, density) => volume * density / 1000;
export const formatMass = g => g >= 1000 ? `${(g / 1000).toFixed(3)} KG` : `${g.toFixed(2)} G`;
