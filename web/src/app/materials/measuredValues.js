// Turns the Physically Based database's measured values (measured.js, CC0) into our material
// parameters: colour as #rrggbb sRGB, density in g/cm³.
import { MEASURED, MEASURED_SOURCE } from './measured.js';

export { MEASURED_SOURCE };

/** The measured entry called `name` (the database's own name, e.g. 'Plastic (PC)'), or null. */
export const measuredOf = name => MEASURED.find(m => m.name === name) ?? null;

/** Linear sRGB 0..1 to #rrggbb (sRGB transfer, rounded). */
export function linearToHex(rgb) {
    const s = c => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
    return `#${rgb.map(c => s(c).toString(16).padStart(2, '0')).join('')}`;
}

/** A measured density in g/cm³: one value as is, [low, high, typical] its typical, [low, high] the middle. */
export function densityOf(d) {
    if (!d?.length) return null;
    const kg = d.length === 3 ? d[2] : d.length === 2 ? (d[0] + d[1]) / 2 : d[0];
    return Math.round(kg) / 1000;
}

/** The density range of a measured entry in g/cm³, [low, high]. */
export function densityRange(d) {
    if (!d?.length) return null;
    return [Math.min(...d) / 1000, Math.max(...d) / 1000];
}

/**
 * The parameters entry `name` measures, as material keys: color, metalness, ior (dielectrics),
 * density, roughness and transmission. `keys` picks which; a key the database lacks is left out.
 */
export function measuredParams(name, keys = ['color', 'metalness', 'ior', 'density']) {
    const m = measuredOf(name);
    if (!m) throw new Error(`No measured material ${name}`);
    const all = {
        color: m.color && linearToHex(m.color),
        metalness: m.metalness,
        ior: m.metalness < 1 ? m.ior : undefined,
        density: densityOf(m.density),
        roughness: m.roughness,
        transmission: m.transmission,
    };
    return Object.fromEntries(keys.filter(k => all[k] != null).map(k => [k, all[k]]));
}
