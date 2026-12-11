// CONTINUITY overlay (beyond Plasticity; Seam Check brought out of LABS as a view toggle): every
// edge of the shown bodies coloured by how its two faces meet, measured with Seam Check
// (seamCheck.js) at a few samples. Rhino's ShowEdges only marks naked edges; this also tells a
// tangent join (G1) from a curvature-continuous one (G2, G3) and flags near-tangent kinks, the
// creases that are almost always modelling mistakes.
//
// Levels, as the overlay draws them:
//   crease  a sharp edge (G0, the faces at more than KINK_MAX degrees): intended, drawn quietly
//   kink    G0 but nearly tangent (under KINK_MAX degrees): a crease that should not be there
//   gap     the faces do not even touch within the G0 tolerance
//   G1, G2, G3   tangent, curvature and curvature-rate continuous
//   naked   an edge with one face only (an open sheet edge or a hole in a solid)

import { checkSeam, CLASS_A } from './seamCheck.js';

/** Below this angle (degrees) a G0 edge counts as a kink rather than an intended crease. */
export const KINK_MAX = 5;

export const CONTINUITY_LEVELS = ['kink', 'gap', 'naked', 'crease', 'G1', 'G2', 'G3'];

/** The overlay's colours: warm for problems, green and blue for smooth joins. */
export const CONTINUITY_COLOURS = {
    kink: '#d23f31', gap: '#d23f31', naked: '#b04fd6', crease: '#8a8a8a', G1: '#d98b1c', G2: '#2e9e5b', G3: '#2f7fd1',
};

export const CONTINUITY_NAMES = {
    kink: 'NEAR-TANGENT KINK', gap: 'GAP', naked: 'NAKED (ONE FACE)', crease: 'CREASE', G1: 'G1 TANGENT', G2: 'G2 CURVATURE', G3: 'G3',
};

/** The overlay level of a Seam Check result. */
export function overlayLevel(r, tol = CLASS_A) {
    if (r.level === 'none') return 'gap';
    if (r.level === 'G0') return r.worst.angle < KINK_MAX ? 'kink' : 'crease';
    return r.level;
}

/** A key for an edge that changes when its body does. */
export const edgeKey = (b, e) => `${b.id}:${b.revision ?? 0}:${b.edgeRefs?.[e] ?? e}:${b.positions?.length ?? 0}`;

/**
 * Measure every edge of `bodies` (each { id, edges, edgeRefs?, revision? }). Results are kept in
 * `cache` (a Map) between calls, so only edges of changed bodies are measured again. `alive()`
 * returning false stops the work early (the overlay was switched off or the model changed).
 * Returns [{ body, edge, level, angle }]; edges that cannot be measured come back as level null.
 */
export async function measureContinuity(backend, bodies, { n = 10, cache = new Map(), alive = () => true, max = 600, measure = checkSeam, tol = CLASS_A } = {}) {
    const out = [];
    let count = 0;
    for (const b of bodies) {
        for (let e = 0; e < (b.edges?.length ?? 0); e++) {
            if (!alive()) return out;
            const key = edgeKey(b, e);
            let hit = cache.get(key);
            if (!hit) {
                if (count++ >= max) { out.push({ body: b.id, edge: e, level: null }); continue; }
                try {
                    const r = await measure(backend, { body: b.id, edge: e }, { n, tol, g3: true });
                    hit = { level: overlayLevel(r, tol), angle: r.worst.angle };
                } catch (err) {
                    hit = { level: /one face only|no face/.test(err?.message ?? '') ? 'naked' : null, angle: null };
                }
                cache.set(key, hit);
            }
            out.push({ body: b.id, edge: e, ...hit });
        }
    }
    return out;
}

/** How many edges are at each level, for the legend. */
export function continuityTally(results) {
    const t = Object.fromEntries(CONTINUITY_LEVELS.map(l => [l, 0]));
    for (const r of results) if (r.level) t[r.level]++;
    return t;
}
