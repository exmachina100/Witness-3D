// Our own material textures, generated in code (docs/materials-plan.md, step 3): no image files and
// nothing taken from any other app. A material slot holding `proc:<kind>` uses one of these.
//
// Each kind makes two square RGBA pictures of the same pattern, both tiling seamlessly:
// - colour: multiplies the material colour (kept light so the material colour still leads);
// - data: red is a height for the BUMP slot, green a roughness factor for the ROUGHNESS slot.
// Pure functions over Uint8Arrays, so they run in tests as well as in the browser.

/** Kinds, in the order the editor lists them, with a label. */
export const PROC_TEXTURES = [
    ['brushed', 'BRUSHED METAL'], ['wood', 'WOOD GRAIN'], ['carbon', 'CARBON TWILL'], ['knurl', 'KNURL'],
    ['diamond-plate', 'DIAMOND PLATE'], ['leather', 'LEATHER'], ['concrete', 'CONCRETE'], ['cast', 'CAST METAL'],
    ['stipple', 'RUBBER STIPPLE'], ['flake', 'METALLIC FLAKE'], ['suede', 'SUEDE'], ['grain', 'INTERIOR GRAIN'],
    ['hex-mesh', 'HEX GRILLE'], ['perforated', 'PERFORATED'], ['woven', 'WOVEN MESH'],
];

/**
 * Kinds whose colour picture has holes (alpha 0): grilles and meshes. The viewport cuts them out,
 * and exports mark the material as alpha-masked.
 */
export const PROC_HOLES = new Set(['hex-mesh', 'perforated', 'woven']);

/** A small seeded generator (mulberry32). */
function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Value noise with `px` x `py` lattice cells over the tile, wrapping at its edges, so the tile is
 * seamless. Unequal counts stretch it (brushed streaks).
 */
function tiledNoise(px, seed, py = px) {
    const r = rng(seed);
    const grid = Float32Array.from({ length: px * py }, () => r());
    const at = (i, j) => grid[((j % py + py) % py) * px + ((i % px + px) % px)];
    const s = t => t * t * (3 - 2 * t);
    return (x, y) => {
        // x, y in 0..1 over the tile
        const fx = x * px, fy = y * py, i = Math.floor(fx), j = Math.floor(fy);
        const u = s(fx - i), v = s(fy - j);
        const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
}

/** Fractal sum of tiled noise octaves, 0..1. */
function fbm(seed, base = 4, octaves = 4) {
    const layers = Array.from({ length: octaves }, (_, k) => tiledNoise(base << k, seed + k * 101));
    return (x, y) => {
        let sum = 0, amp = 0.5, norm = 0;
        for (const n of layers) { sum += n(x, y) * amp; norm += amp; amp *= 0.5; }
        return sum / norm;
    };
}

const clamp01 = v => Math.min(1, Math.max(0, v));
const frac = v => v - Math.floor(v);

/**
 * Each kind: (seed) => (x, y) => { c: [r,g,b] 0..1 colour factor, h: height 0..1, r: roughness factor 0..1 }.
 * Patterns use whole numbers of repeats across the tile so the edges meet.
 */
const KINDS = {
    brushed: seed => {
        // Fine streaks along x: noise stretched hard in x, sharp in y.
        const a = tiledNoise(4, seed, 384), b = tiledNoise(8, seed + 2, 160), wide = tiledNoise(8, seed + 7);
        return (x, y) => {
            const s = 0.6 * a(x, y) + 0.4 * b(x, y);
            const g = 0.88 + 0.12 * s + 0.04 * (wide(x, y) - 0.5);
            return { c: [g, g, g], h: s, r: 0.7 + 0.3 * s };
        };
    },
    wood: seed => {
        // Rings: distance along y warped by noise, so the grain waves along x.
        const warp = fbm(seed, 2, 4), fine = tiledNoise(128, seed + 3);
        return (x, y) => {
            const ring = frac(y * 9 + warp(x, y) * 2.5);
            const late = Math.pow(Math.sin(ring * Math.PI), 6);
            const f = 0.08 * (fine(x * 0.25, y) - 0.5);
            const k = clamp01(1 - 0.38 * late + f);
            return { c: [k, clamp01(k * 0.86), clamp01(k * 0.7)], h: 1 - late, r: 0.8 + 0.2 * late };
        };
    },
    carbon: () => {
        // 2x2 twill: tows over two, under two, stepping one each row; 16 tows across the tile.
        const n = 16;
        return (x, y) => {
            const i = Math.floor(x * n), j = Math.floor(y * n);
            const warpUp = ((i + j) % 4) < 2;
            const along = warpUp ? frac(y * n) : frac(x * n);
            const across = warpUp ? frac(x * n) : frac(y * n);
            const bulge = Math.sin(across * Math.PI);
            const sheen = 0.35 + 0.35 * Math.sin(along * Math.PI) * bulge;
            const k = clamp01((warpUp ? 0.3 : 0.18) + sheen * 0.5);
            return { c: [k, k, k * 1.05], h: 0.5 * bulge + (warpUp ? 0.5 : 0), r: 0.7 };
        };
    },
    knurl: () => {
        // Diamond knurl: two crossed sets of grooves at 45 degrees, 12 each across the tile.
        const n = 12;
        return (x, y) => {
            const a = Math.abs(frac((x + y) * n) - 0.5) * 2, b = Math.abs(frac((x - y) * n) - 0.5) * 2;
            const h = 1 - Math.max(a, b);
            return { c: [0.9 + 0.1 * h, 0.9 + 0.1 * h, 0.9 + 0.1 * h], h, r: 0.75 + 0.25 * (1 - h) };
        };
    },
    'diamond-plate': () => {
        // Raised lozenges on a flat plate, alternating direction row by row; 6 x 6 per tile.
        const n = 6;
        return (x, y) => {
            const i = Math.floor(x * n), j = Math.floor(y * n);
            let u = frac(x * n) - 0.5, v = frac(y * n) - 0.5;
            if ((i + j) % 2) [u, v] = [v, -u];
            const ru = (u + v) / Math.SQRT2, rv = (u - v) / Math.SQRT2;
            const d = (ru / 0.44) ** 2 + (rv / 0.12) ** 2;
            const h = d < 1 ? Math.sqrt(1 - d) : 0;
            return { c: [1, 1, 1], h, r: h > 0 ? 0.6 : 1 };
        };
    },
    leather: seed => {
        // Pebbled cells (a tiled Worley pattern) with fine pores.
        const n = 14, r = rng(seed), pts = Array.from({ length: n * n }, () => [r(), r()]), pore = tiledNoise(160, seed + 5);
        return (x, y) => {
            const fx = x * n, fy = y * n, i = Math.floor(fx), j = Math.floor(fy);
            let d1 = 9, d2 = 9;
            for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
                const ci = i + di, cj = j + dj, p = pts[((cj % n + n) % n) * n + ((ci % n + n) % n)];
                const d = Math.hypot(ci + p[0] - fx, cj + p[1] - fy);
                if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
            }
            const crease = clamp01((d2 - d1) * 3);
            const h = crease * 0.85 + 0.15 * pore(x, y);
            const k = 0.85 + 0.15 * crease;
            return { c: [k, k, k], h, r: 0.8 + 0.2 * (1 - crease) };
        };
    },
    concrete: seed => {
        const big = fbm(seed, 3, 5), grit = tiledNoise(200, seed + 9), pits = tiledNoise(64, seed + 13);
        return (x, y) => {
            const b = big(x, y), g = grit(x, y), p = pits(x, y) > 0.86 ? 1 : 0;
            const k = clamp01(0.72 + 0.28 * b + 0.1 * (g - 0.5) - 0.25 * p);
            return { c: [k, k * 0.99, k * 0.96], h: clamp01(0.5 * b + 0.3 * g - 0.4 * p), r: 0.85 + 0.15 * g };
        };
    },
    cast: seed => {
        // Sand-cast surface: dense fine pitting with a soft mottle.
        const grain = tiledNoise(220, seed), mottle = fbm(seed + 3, 4, 3);
        return (x, y) => {
            const g = grain(x, y), m = mottle(x, y);
            const k = clamp01(0.82 + 0.18 * m - 0.08 * g);
            return { c: [k, k, k], h: 0.7 * g + 0.3 * m, r: 0.8 + 0.2 * g };
        };
    },
    stipple: seed => {
        // Small domes on a grid, nudged by noise so it doesn't read as machined; 28 per tile.
        const n = 28, jitter = tiledNoise(n, seed);
        return (x, y) => {
            const u = frac(x * n) - 0.5, v = frac(y * n) - 0.5;
            const rad = 0.3 + 0.08 * (jitter(x, y) - 0.5);
            const d = Math.hypot(u, v) / rad;
            const h = d < 1 ? Math.sqrt(1 - d * d) : 0;
            return { c: [1, 1, 1], h, r: h > 0 ? 0.8 : 1 };
        };
    },
    flake: seed => {
        // Metal flakes in a paint: tiny cells, each turned a little, so some catch the light.
        const n = 180, r = rng(seed), cells = Float32Array.from({ length: n * n }, () => r());
        return (x, y) => {
            const f = cells[Math.floor(y * n) % n * n + Math.floor(x * n) % n];
            const k = 0.93 + 0.14 * f;
            return { c: [k, k, k], h: f, r: 0.8 + 0.3 * (1 - f) };
        };
    },
    suede: seed => {
        // A fine brushed nap: very fine noise, a little directional, with soft patches.
        const nap = tiledNoise(320, seed, 260), patch = fbm(seed + 4, 4, 3);
        return (x, y) => {
            const a = nap(x, y), p = patch(x, y);
            const k = clamp01(0.82 + 0.12 * a + 0.1 * (p - 0.5));
            return { c: [k, k, k], h: 0.3 * a + 0.2 * p, r: 1 };
        };
    },
    grain: seed => {
        // Moulded interior grain: small pebbles (a finer leather) with fine pits.
        const n = 40, r = rng(seed), pts = Array.from({ length: n * n }, () => [r(), r()]), pit = tiledNoise(220, seed + 2);
        return (x, y) => {
            const fx = x * n, fy = y * n, i = Math.floor(fx), j = Math.floor(fy);
            let d1 = 9, d2 = 9;
            for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
                const ci = i + di, cj = j + dj, p = pts[((cj % n + n) % n) * n + ((ci % n + n) % n)];
                const d = Math.hypot(ci + p[0] - fx, cj + p[1] - fy);
                if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
            }
            const top = clamp01((d2 - d1) * 4);
            return { c: [1, 1, 1], h: 0.8 * top + 0.2 * pit(x, y), r: 0.9 + 0.1 * (1 - top) };
        };
    },
    'hex-mesh': () => {
        // Hexagonal holes in staggered rows, thin walls between; 10 across, 12 rows (even, so rows tile).
        const n = 10, m = 12;
        return (x, y) => {
            const fy = y * m, j = Math.floor(fy);
            let best = 9;
            for (const jj of [j - 1, j, j + 1]) {
                const off = ((jj % 2) + 2) % 2 ? 0.5 : 0, fx = x * n - off, cx = Math.round(fx);
                for (const ii of [cx - 1, cx, cx + 1]) {
                    const dx = (fx - ii) * 1.0, dy = (fy - (jj + 0.5)) * 0.9;
                    const d = Math.max(Math.abs(dx), Math.abs(dx) * 0.5 + Math.abs(dy) * 0.866) / 0.5;
                    best = Math.min(best, d);
                }
            }
            const hole = best < 0.78;
            const wall = clamp01((best - 0.78) / 0.2);
            return { c: [1, 1, 1], h: hole ? 0 : 0.6 + 0.4 * wall, r: 0.8, a: hole ? 0 : 1 };
        };
    },
    perforated: () => {
        // Round holes in a staggered (60 degree) pattern, 12 across.
        const n = 12;
        return (x, y) => {
            let best = 9;
            for (const [ox, oy] of [[0, 0], [0.5, 0.5]]) {
                const u = frac(x * n + ox) - 0.5, v = frac(y * n + oy) - 0.5;
                best = Math.min(best, Math.hypot(u, v));
            }
            const hole = best < 0.22;
            return { c: [1, 1, 1], h: hole ? 0 : clamp01((best - 0.22) * 6), r: 0.85, a: hole ? 0 : 1 };
        };
    },
    woven: () => {
        // Plain-woven wire: 24 wires each way, over one and under one, open squares between.
        const n = 24, w = 0.32;
        return (x, y) => {
            const u = frac(x * n), v = frac(y * n), i = Math.floor(x * n), j = Math.floor(y * n);
            const onX = Math.abs(v - 0.5) < w / 2, onY = Math.abs(u - 0.5) < w / 2;
            if (!onX && !onY) return { c: [1, 1, 1], h: 0, r: 1, a: 0 };
            // Where they cross, the one on top alternates; along a wire, it rises over and dips under.
            const xTop = (i + j) % 2 === 0;
            const alongX = Math.cos((u - 0.5) * Math.PI) * (xTop ? 1 : -1), alongY = Math.cos((v - 0.5) * Math.PI) * (xTop ? -1 : 1);
            const onTopX = onX && (!onY || xTop);
            const round = onTopX ? Math.cos((v - 0.5) / w * Math.PI) : Math.cos((u - 0.5) / w * Math.PI);
            const h = clamp01(0.5 + 0.3 * (onTopX ? alongX : alongY) + 0.2 * round);
            const k = 0.75 + 0.25 * round;
            return { c: [k, k, k], h, r: 0.7, a: 1 };
        };
    },
};

/** Parses `proc:<kind>` (with an optional `:seed`), or null. */
export function procKind(url) {
    const m = /^proc:([a-z-]+)(?::(\d+))?$/.exec(url ?? '');
    return m && KINDS[m[1]] ? { kind: m[1], seed: Number(m[2] ?? 1) } : null;
}

const made = new Map();

/**
 * The `size` x `size` RGBA pixels of a kind: `role` 'color' or 'data'. Rows run top to bottom.
 * Made once per kind, seed, size and role, and shared.
 */
export function procPixels(kind, { size = 512, seed = 1, role = 'color' } = {}) {
    const key = `${kind}|${seed}|${size}|${role}`;
    if (made.has(key)) return made.get(key);
    const f = KINDS[kind]?.(seed);
    if (!f) throw new Error(`no texture ${kind}`);
    const px = new Uint8Array(size * size * 4);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const s = f(i / size, j / size), o = (j * size + i) * 4;
        if (role === 'color') { px[o] = s.c[0] * 255; px[o + 1] = s.c[1] * 255; px[o + 2] = s.c[2] * 255; }
        else { px[o] = clamp01(s.h) * 255; px[o + 1] = clamp01(s.r) * 255; px[o + 2] = 0; }
        px[o + 3] = role === 'color' ? clamp01(s.a ?? 1) * 255 : 255;
    }
    made.set(key, px);
    return px;
}
