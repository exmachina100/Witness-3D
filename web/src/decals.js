/**
 * Logo and label decals (texturecraft's decal layers, rebuilt): an image laid on a body where it
 * was clicked, projected along the face normal, with its width in mm and a turn about the normal.
 * The image (PNG keeps its transparency) is stored in the file as a data URL, like texture maps.
 * Seen in Material preview, Rendered and Path traced; App.js draws them with three.js's
 * DecalGeometry and keeps them in the app state with the body they sit on.
 */

/** Width and turn limits. */
export const DECAL_LIMITS = { size: [0.1, 100000], angle: [-360, 360], depth: [0.01, 100000] };

/** Checks a stored decal; returns its problems, empty when it is fine. */
export function checkDecal(d) {
    const out = [];
    if (!d || typeof d !== 'object') return ['a decal must be an object'];
    if (!Number.isInteger(d.id) || d.id < 1) out.push('id must be a whole number from 1');
    if (!Number.isInteger(d.body)) out.push('body must be a body id');
    if (typeof d.image !== 'string' || !/^data:image\//.test(d.image)) out.push('image must be an image data URL');
    for (const k of ['point', 'normal']) if (!Array.isArray(d[k]) || d[k].length !== 3 || !d[k].every(Number.isFinite)) out.push(`${k} must be three numbers`);
    if (Array.isArray(d.normal) && d.normal.every(Number.isFinite) && Math.hypot(...d.normal) < 1e-9) out.push('normal must not be zero');
    for (const [k, [lo, hi]] of Object.entries(DECAL_LIMITS)) if (d[k] !== undefined && !(d[k] >= lo && d[k] <= hi)) out.push(`${k} must be ${lo} to ${hi}`);
    if (!(d.size >= DECAL_LIMITS.size[0])) out.push('size is needed');
    if (!(d.aspect > 0)) out.push('aspect must be above 0');
    return out;
}

/**
 * The projector box: width `size`, height from the image's aspect (height / width), and a depth
 * that reaches over gently curved faces without passing through thin walls.
 */
export function decalBox(d) {
    const w = d.size, h = d.size * d.aspect;
    return [w, h, d.depth ?? Math.max(0.5, Math.min(w, h) * 0.5)];
}

/** A new decal's default width: a third of the body's size, rounded to a tidy number of mm. */
export function decalSize(bodySize) {
    const s = Math.max(1, bodySize / 3);
    const step = 10 ** Math.floor(Math.log10(s));
    return Math.round(s / step) * step;
}

/**
 * Keeps only the triangles of a projected decal that face the way it was laid (dot with `normal`
 * above `minDot`), so the image doesn't show through on the back of a thin part.
 * positions/normals/uvs are non-indexed (three corners per triangle); returns new arrays.
 */
export function facingTriangles({ positions, normals, uvs }, normal, minDot = 0.15) {
    const n = Math.hypot(...normal), nx = normal[0] / n, ny = normal[1] / n, nz = normal[2] / n;
    const P = [], N = [], U = [];
    for (let t = 0; t < positions.length / 9; t++) {
        let d = 0;
        for (let j = 0; j < 3; j++) { const o = 9 * t + 3 * j; d += normals[o] * nx + normals[o + 1] * ny + normals[o + 2] * nz; }
        if (d / 3 < minDot) continue;
        for (let k = 0; k < 9; k++) { P.push(positions[9 * t + k]); N.push(normals[9 * t + k]); }
        for (let k = 0; k < 6; k++) U.push(uvs[6 * t + k]);
    }
    return { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U) };
}
