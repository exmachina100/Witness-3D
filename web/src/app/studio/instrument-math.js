// Pure helpers for the Studio instruments (lens dial, light ball, material arcs). No DOM.

const TAU = Math.PI * 2;
/** Full-frame sensor height in mm: a vertical field of view as a focal length and back. */
export const SENSOR_H = 24;
export const fovToFocal = fov => SENSOR_H / 2 / Math.tan(fov * Math.PI / 360);
export const focalToFov = f => 360 / Math.PI * Math.atan(SENSOR_H / 2 / f);
/** Prime lenses a focal ring clicks at. */
export const PRIMES = [20, 24, 28, 35, 50, 85];

/**
 * An arc from angle a0 to a1 (radians, clockwise on screen from 12 o'clock) carrying min..max.
 * valueAt(angle) clamps to the arc; angleOf(value) is its inverse.
 */
export function arcScale(a0, a1, min, max) {
    const span = a1 - a0;
    const angleOf = v => a0 + (Math.min(max, Math.max(min, v)) - min) / (max - min) * span;
    const valueAt = a => {
        // Bring the angle near the arc, then clamp to whichever end is closer.
        let t = (((a - a0) % TAU) + TAU) % TAU / span;
        if (t > 1) t = (t - 1) * span < TAU - t * span ? 1 : 0;
        return min + t * (max - min);
    };
    return { angleOf, valueAt };
}

/** The screen angle (radians, clockwise from 12 o'clock) of point x, y about cx, cy. */
export const screenAngle = (x, y, cx, cy) => ((Math.atan2(x - cx, cy - y) % TAU) + TAU) % TAU;
/** A point on a circle at a screen angle. */
export const polar = (cx, cy, r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
/** SVG path of an arc on a circle between two screen angles (clockwise). */
export function arcPath(cx, cy, r, a0, a1) {
    const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/** The detent a value is held by: the nearest of `stops` within `pull` (or null). */
export function detent(value, stops, pull) {
    let best = null;
    for (const s of stops) if (Math.abs(s - value) <= pull && (best === null || Math.abs(s - value) < Math.abs(best - value))) best = s;
    return best;
}

/** A colour temperature in kelvin as an sRGB hex (Tanner Helland's fit, 1000-40000 K). */
export function kelvinToHex(k) {
    const t = Math.min(400, Math.max(10, k / 100));
    const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
    const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
    const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    const c = v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
    return `#${c(r)}${c(g)}${c(b)}`;
}

/**
 * The sun on the light ball: a point x, y in the ball's unit disc (y up) as azimuth (degrees,
 * 0..360, clockwise from the viewer's back) and elevation (degrees, 0 at the rim, 90 at the centre).
 */
export function discToSun(x, y) {
    const r = Math.min(1, Math.hypot(x, y));
    const az = ((Math.atan2(x, y) * 180 / Math.PI) % 360 + 360) % 360;
    return { azimuth: az, elevation: 90 * (1 - r) };
}
export function sunToDisc(azimuth, elevation) {
    const r = 1 - Math.min(90, Math.max(0, elevation)) / 90, a = azimuth * Math.PI / 180;
    return [r * Math.sin(a), r * Math.cos(a)];
}
/** A direction (y up) from the sun's azimuth and elevation, `dist` long. */
export function sunPosition(azimuth, elevation, dist = 8) {
    const a = azimuth * Math.PI / 180, e = elevation * Math.PI / 180;
    return [dist * Math.cos(e) * Math.sin(a), dist * Math.sin(e), dist * Math.cos(e) * Math.cos(a)];
}
