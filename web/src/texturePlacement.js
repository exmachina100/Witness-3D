/**
 * How a material's texture maps are laid on a body without hand-made UVs: projected from the
 * model's own coordinates (millimetres), turned by Rotate X/Y/Z, moved by Offset and repeated once
 * per Texture scale. The viewport shader (App.js) does the same on the GPU; exports (meshExport.js)
 * call placeUV for each corner. Projections, each along the turned frame:
 *   box          each face takes the axis it looks along most (blended near seams in the viewport)
 *   planar       straight down the turned Z axis, as a slide projector
 *   cylindrical  wrapped around the turned Z axis (labels on bottles, knurled grips)
 *   spherical    wrapped around the turned origin (knobs, domes)
 */
export const PROJECTIONS = [
    { id: 'box', name: 'Box', use: 'Each face from the side it faces most (tri-planar)' },
    { id: 'planar', name: 'Planar', use: 'Straight along the turned Z axis, like a slide projector' },
    { id: 'cylindrical', name: 'Cylindrical', use: 'Wrapped around the turned Z axis' },
    { id: 'spherical', name: 'Spherical', use: 'Wrapped around the turned origin' },
];
/** The shader's number for a projection id (unknown ids are box). */
export const projectionIndex = id => Math.max(0, PROJECTIONS.findIndex(p => p.id === id));

/** The rotation Rotate X/Y/Z give (three.js's XYZ Euler order), as rows. */
export function textureTurn(m) {
    const [a, b, c] = [m.textureRotX ?? 0, m.textureRotY ?? 0, m.textureRotZ ?? 0].map(d => d * Math.PI / 180);
    const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
    return [
        [cb * cc, -cb * sc, sb],
        [ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb],
        [sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb],
    ];
}

/** A point in texture repeats: turned, moved by Offset (mm along the turned axes), over the scale. */
export function texturePoint(p, m, R = textureTurn(m)) {
    const s = m.textureScale ?? 100, off = [m.textureOffsetX ?? 0, m.textureOffsetY ?? 0, m.textureOffsetZ ?? 0];
    return [0, 1, 2].map(i => (R[i][0] * p[0] + R[i][1] * p[1] + R[i][2] * p[2] + off[i]) / s);
}

/**
 * The UV (in repeats) of point p (mm) with normal n on material m. `R` may be passed in to save
 * work when placing many points.
 */
export function placeUV(p, n, m, R = textureTurn(m)) {
    const q = texturePoint(p, m, R);
    switch (m.textureProjection ?? 'box') {
        case 'planar': return [q[0], q[1]];
        case 'cylindrical': { const r = Math.hypot(q[0], q[1]); return [Math.atan2(q[1], q[0]) * r, q[2]]; }
        case 'spherical': { const r = Math.hypot(...q) || 1e-9; return [Math.atan2(q[1], q[0]) * r, Math.asin(Math.max(-1, Math.min(1, q[2] / r))) * r]; }
        default: {
            const nt = [0, 1, 2].map(i => Math.abs(R[i][0] * n[0] + R[i][1] * n[1] + R[i][2] * n[2]));
            const axis = nt[0] >= nt[1] && nt[0] >= nt[2] ? 0 : nt[1] >= nt[2] ? 1 : 2;
            return axis === 0 ? [q[2], q[1]] : axis === 1 ? [q[0], q[2]] : [q[0], q[1]];
        }
    }
}

/**
 * UVs for one triangle (corners p[3], face normal n). Wrapped projections can cross their seam
 * inside a triangle; its corners are then brought onto the same turn so the map doesn't smear.
 */
export function placeTriangle(p, n, m, R = textureTurn(m)) {
    const uv = p.map(c => placeUV(c, n, m, R));
    const proj = m.textureProjection ?? 'box';
    if (proj === 'cylindrical' || proj === 'spherical') {
        const turns = p.map(c => { const q = texturePoint(c, m, R); return proj === 'cylindrical' ? Math.hypot(q[0], q[1]) : Math.hypot(...q); });
        const ang = p.map(c => { const q = texturePoint(c, m, R); return Math.atan2(q[1], q[0]); });
        if (Math.max(...ang) - Math.min(...ang) > Math.PI) for (let k = 0; k < 3; k++) if (ang[k] < 0) uv[k][0] = (ang[k] + 2 * Math.PI) * turns[k];
    }
    return uv;
}
