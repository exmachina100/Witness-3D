// Plasticity's Outbox, received: the objects the Blender add-on's Outbox collection uploads on
// Refresh (tools/blender/witness3d_bridge.py, protocol in apps/desktop/src-tauri/src/bridge.rs).
// An object with a Subdivision modifier comes as its SubD cage and is turned into NURBS by
// PolySplines (Merge Patches and Interpolate Boundary from the add-on's options); any other object
// comes as a plain mesh and is made of flat faces. Blender is z-up; this app's model is y-up.
import { polySplines, weld } from '../meshPatches.js';
import { splineSheetData } from '../constrainedSurface.js';

/** Blender's z-up point as the model's y-up one (the inverse of the bridge's [x, -z, y]). */
export const fromBlender = ([x, y, z]) => [x, z, -y];

/** An uploaded object's mesh: { vertices, faces } in model space, faces as corner index lists. */
export function meshOf({ positions = [], sizes = [], indices = [] }) {
    const vertices = [];
    for (let i = 0; i + 2 < positions.length; i += 3) vertices.push(fromBlender([positions[i], positions[i + 1], positions[i + 2]]));
    const faces = [];
    let at = 0;
    for (const n of sizes) {
        faces.push(indices.slice(at, at + n));
        at += n;
    }
    if (at !== indices.length) throw new Error('the mesh sizes and indices do not add up');
    if (faces.some(f => f.some(i => !(i >= 0 && i < vertices.length)))) throw new Error('a face has a missing vertex');
    return { vertices, faces };
}

/** A mesh as the flat numbers Kernel::polyhedron (and the browser's polyhedron.js) read. */
export function polyhedronData({ vertices, faces }) {
    const out = [vertices.length];
    for (const v of vertices) out.push(...v);
    for (const f of faces) out.push(f.length, ...f);
    return out;
}

/**
 * The commit request for one upload: per item what the app makes (B-spline patches, or a plain mesh)
 * and the body it replaces, with the items that could not be read reported by Blender id.
 * `existing` says whether a body id is still in the model.
 */
export function outboxRequest(put, existing = () => false) {
    const items = [], made = [], failed = [], cages = [];
    for (const item of put?.items ?? []) {
        try {
            if (!item.sizes?.length) throw new Error('the object has no faces');
            const mesh = meshOf(item);
            const replace = item.existing_id && existing(item.existing_id) ? item.existing_id : null;
            let cage = null;
            if (item.kind === 'subd') {
                const welded = weld(mesh), exact = !!item.interpolate_boundary, merge = item.merge_patches !== false;
                const patches = polySplines(welded, { exact, merge });
                const [data, ...more] = patches.map(splineSheetData);
                items.push({ data, more, replace });
                cage = { mesh: welded, exact, merge };
            } else {
                items.push({ mesh: polyhedronData(weld(mesh)), replace });
            }
            made.push(item);
            cages.push(cage);
        } catch (e) {
            failed.push({ blender_id: item.blender_id, error: e.message ?? String(e) });
        }
    }
    return { items, made, failed, cages };
}

/**
 * The Outbox's collections as outliner groups, parents first: each { key, name, parent key,
 * existing group id }. Collections whose parent is not in the upload sit at the top.
 */
export function groupOrder(groups = []) {
    const byKey = new Map(groups.map(g => [g.blender_collection_id, g]));
    const out = [], done = new Set();
    const visit = (g, seen = new Set()) => {
        if (done.has(g.blender_collection_id) || seen.has(g.blender_collection_id)) return;
        seen.add(g.blender_collection_id);
        const parent = byKey.get(g.parent);
        if (parent) visit(parent, seen);
        done.add(g.blender_collection_id);
        out.push({ key: g.blender_collection_id, name: g.name, parent: parent ? g.parent : null, existing: g.existing_group || null });
    };
    for (const g of groups) visit(g);
    return out;
}
