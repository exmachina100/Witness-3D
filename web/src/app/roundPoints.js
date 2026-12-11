// Round, anti-aliased points. WebGL draws a point as a square of `size` device pixels with hard
// edges; every PointsMaterial in the scene is patched here to draw a disc instead (or a square or a
// ring for handles that want one), its rim faded over one pixel and edged with a thin near-black
// outline so a point reads on light faces and dark ground alike. Sizes become CSS pixels: the
// shared `dotScale` uniform is the renderer's pixel ratio, so a point keeps its size on a high-DPI
// screen. Plasticity draws its control points the same way: a round point with a dark rim, tinted
// by state (its open-source 0.6 build: a 10 px disc with a 1 px black rim).
//
// Picking is untouched: the app picks points by their distance on screen, not by these sprites.

import * as THREE from 'three';

/** The renderer's pixel ratio, shared by every patched material. */
export const dotScale = { value: 1 };

// Patched materials (not a userData flag: a clone copies userData but not the patch).
const patched = new WeakSet();
const SHAPES = { disc: 0, square: 1, ring: 2, thin: 3 };
/** The 'thin' ring's line width, CSS px (the Focus layout's outlined marks). */
export const THIN_PX = 2.5;
const OUTLINE = new THREE.Color(0x0b0b0d);

/**
 * How much of a pixel `d` device pixels from the centre a shape of radius `R` covers: 1 well
 * inside, 0 well outside, and a one-pixel ramp centred on the rim. The shader does the same sum;
 * this copy is for the tests.
 */
export const cover = (R, d) => Math.min(1, Math.max(0, R - d + 0.5));

/**
 * A point's colour weights at an offset (x, y) device pixels from its centre: `alpha` its
 * coverage, `fill` the share of its own colour (the rest is the rim). `size` and `rim` in device
 * pixels.
 */
export function pointPixel(x, y, { size, rim = 1, shape = 'disc', scale = 1 }) {
    const d = shape === 'square' ? Math.max(Math.abs(x), Math.abs(y)) : Math.hypot(x, y);
    const R = size / 2, hole = shape === 'ring' ? 0.52 * R : shape === 'thin' ? R - THIN_PX * scale : -1;
    let alpha = cover(R, d), fill = cover(R - rim, d);
    if (hole >= 0) { alpha *= 1 - cover(hole, d); fill *= 1 - cover(hole + rim, d); }
    return { alpha, fill: rim > 0 ? fill : 1 };
}

/**
 * Patches `material` (a PointsMaterial) once. Options: `shape` disc | square | ring, `outline` the
 * rim colour (null for none), `rim` its width in CSS pixels. 'thin' is a fine outline ring.
 */
export function roundPoint(material, { shape, outline, rim } = {}) {
    const u = material.userData;
    if (patched.has(material)) return material;
    patched.add(material);
    const conf = { shape: shape ?? u.dotShape ?? 'disc', outline: outline === undefined ? (u.dotOutline ?? OUTLINE) : outline, rim: rim ?? u.dotRim ?? 1 };
    material.transparent = true;
    const prior = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
        prior?.call(material, shader, renderer);
        shader.uniforms.dotScale = dotScale;
        shader.uniforms.dotOutline = { value: new THREE.Color(conf.outline ?? 0) };
        shader.uniforms.dotRim = { value: conf.outline === null ? 0 : conf.rim };
        // The sprite is a pixel wider than the point so its rim can fade over that pixel.
        shader.vertexShader = shader.vertexShader
            .replace('uniform float size;', 'uniform float size;\nuniform float dotScale;\nvarying float vDotSize;')
            .replace('gl_PointSize = size;', 'gl_PointSize = size * dotScale;')
            .replace('#include <logdepthbuf_vertex>', 'vDotSize = gl_PointSize;\n\tgl_PointSize += 1.0;\n\t#include <logdepthbuf_vertex>');
        shader.fragmentShader = shader.fragmentShader
            .replace('uniform vec3 diffuse;', `uniform vec3 diffuse;\nuniform vec3 dotOutline;\nuniform float dotRim;\nuniform float dotScale;\nvarying float vDotSize;\n#define DOT_SHAPE ${SHAPES[conf.shape] ?? 0}`)
            .replace('outgoingLight = diffuseColor.rgb;', /* glsl */`outgoingLight = diffuseColor.rgb;
	{
		// Distances in device pixels from the point's centre (see pointPixel in roundPoints.js).
		vec2 q = ( gl_PointCoord - 0.5 ) * ( vDotSize + 1.0 );
		#if DOT_SHAPE == 1
			float d = max( abs( q.x ), abs( q.y ) );
		#else
			float d = length( q );
		#endif
		float R = 0.5 * vDotSize, rim = dotRim * dotScale;
		float alpha = clamp( R - d + 0.5, 0.0, 1.0 );
		float fill = clamp( R - rim - d + 0.5, 0.0, 1.0 );
		#if DOT_SHAPE >= 2
			float hole = DOT_SHAPE == 2 ? 0.52 * R : R - ${THIN_PX.toFixed(1)} * dotScale;
			alpha *= 1.0 - clamp( hole - d + 0.5, 0.0, 1.0 );
			fill *= 1.0 - clamp( hole + rim - d + 0.5, 0.0, 1.0 );
		#endif
		outgoingLight = mix( dotOutline, outgoingLight, rim > 0.0 ? fill : 1.0 );
		diffuseColor.a *= alpha;
		if ( diffuseColor.a < 0.004 ) discard;
	}`);
    };
    const key = material.customProgramCacheKey?.bind(material);
    material.customProgramCacheKey = () => `${key ? key() : ''}|round:${conf.shape}`;
    material.needsUpdate = true;
    return material;
}

/** Before a render: patches any PointsMaterial not yet round and sets the shared pixel ratio. */
export function updateRoundPoints(scene, pixelRatio) {
    dotScale.value = pixelRatio;
    scene.traverse(o => {
        if (!o.isPoints) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m?.isPointsMaterial && !patched.has(m)) roundPoint(m);
    });
}
